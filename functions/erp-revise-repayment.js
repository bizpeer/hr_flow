const {fail}=require('./security-context');
const M=require('./erp-ledger-model');
const {repay}=require('./erp-inbound-repayment');
const {erpMaster:master}=require('./erp-service');
// Undo only linked repayments (or one explicitly selected legacy manual repayment).
// Restore the same owners in original order after applying the revised purchase.
async function revise({parent,job,source,read,custody,balance,link,add,rows}){
  const {date,target}=job.input,usage=await link(source.id);
  const manual=target.repaymentId;
  const ids=[...(usage.repaymentIds??source.repaymentIds??[]),...(manual?[manual]:[])];
  if(!ids.length)return;
  const stateRef=parent.collection('erpState').doc('custody'),state=(await read(stateRef)).data()||{};
  if(date<state.lastDate)fail('failed-precondition','마지막 보관 처리일 이후로 수정하세요.');
  const stock=await balance(source.itemId,source.warehouseId),undo=[],fresh=[];
  const ref=id=>parent.collection('erpCustodyJobs').doc(master.identifier(id));
  const movement=(lot,kind)=>({operationType:'CUSTODY_'+kind,direction:kind==='REPAY'?'차용현물반환':'차용반환취소',
    partnerId:lot.ownerPartnerId,partnerName:lot.ownerName,sourceId:null,currency:'KRW',priceScaled:null});
  for(const id of ids.reverse()){
    const old=(await read(ref(id))).data();
    if(old?.cancelledBy&&id!==manual)continue;
    if(old?.status!=='COMMITTED'||old.cancelledBy||old.input.type!=='REPAY'||old.row?.itemId!==source.itemId||
      old.row.warehouseId!==source.warehouseId||old.input.date<source.date||
      (id===manual?!!old.row.inboundId:old.row.inboundId!==source.id))
      fail('failed-precondition','같은 품목·창고의 유효한 입고 후 반환만 연결할 수 있습니다.');
    const loanId=old.input.borrowingId,loan=await custody.read('erpBorrowings',loanId);
    const lot=await custody.read('erpCustodyLots',loan.lotId);
    // Reverse this repayment's delta only. A later repayment must remain posted.
    const qty=old.input.quantityScaled,evaluation=old.summary.evaluationCost;
    const change=old.changes.find(c=>c.path===parent.collection('erpBorrowings').doc(loanId).path);
    if(!change?.before||!change.after||change.before.outstandingQuantityScaled-change.after.outstandingQuantityScaled!==qty||
       change.before.outstandingValue-change.after.outstandingValue!==evaluation||
       old.row.effect.outQuantityScaled!==qty||old.row.effect.outValue-old.row.effect.cogsKRW!==evaluation||
       !Number.isSafeInteger(qty)||qty<=0||!Number.isSafeInteger(evaluation)||evaluation<0||
       loan.itemId!==source.itemId||loan.warehouseId!==source.warehouseId||lot.itemId!==source.itemId||
       lot.warehouseId!==source.warehouseId||lot.cancelled||loan.ownerPartnerId!==lot.ownerPartnerId||
       date<loan.lastDate||date<lot.lastDate||loan.repaidQuantityScaled<qty||lot.availableQuantityScaled<qty)
      fail('failed-precondition','반환 이력 또는 현재 보관 수량을 확인하세요. 이미 인도하거나 다시 차용한 수량은 먼저 정리해야 합니다.');
    loan.repaidQuantityScaled-=qty;
    loan.outstandingQuantityScaled=M.signed(loan.outstandingQuantityScaled+qty);
    loan.outstandingValue=M.signed(loan.outstandingValue+evaluation);
    if(loan.outstandingQuantityScaled+loan.repaidQuantityScaled+loan.returnedQuantityScaled!==loan.quantityScaled)
      fail('failed-precondition','차용 수량이 일치하지 않습니다.');
    lot.availableQuantityScaled-=qty;lot.borrowedQuantityScaled+=qty;custody.validate(lot);
    custody.put('erpBorrowings',loanId,loan,date);custody.put('erpCustodyLots',loan.lotId,lot,date);
    await add(source,stock,M.reverse(old.row.effect),movement(lot,'CANCEL'));
    undo.unshift({id,loanId,qty:old.input.quantityScaled});
  }
  if(!undo.length)return;
  if(undo.reduce((n,r)=>n+r.qty,0)>target.expected)fail('failed-precondition','연결된 반환 수량이 입고 잔량보다 큽니다.');
  return {
    async finish(){
      const replacement=rows.find(r=>r.replacesMovementId===source.id);
      const inboundId=replacement?M.hash(['correction',job.id,replacement.rowNo]):source.id;
      let left=target.quantity;
      for(const old of undo){
        const qty=Math.min(left,old.qty);if(!qty)break;
        const loan=await custody.read('erpBorrowings',old.loanId),lot=await custody.read('erpCustodyLots',loan.lotId);
        const before=[{...loan},{...lot}];
        const {actual,evaluation,effect}=repay(custody,loan,lot,stock,qty,date);
        const changes=[['erpBorrowings',old.loanId,loan],['erpCustodyLots',loan.lotId,lot]].map(([name,key,value],i)=>{
          custody.put(name,key,value,date);
          const path=parent.collection(name).doc(key).path;
          return {path,before:before[i],after:{...custody.snapshot().find(c=>c.path===path).after}};
        });
        const id='re_'+M.hash([job.id,old.id]).slice(0,40);
        await add(source,stock,effect,{...movement(lot,'REPAY'),inboundId});
        fresh.push({id,companyId:parent.id,status:'COMMITTED',createdAt:job.createdAt,createdBy:job.createdBy,
          input:{type:'REPAY',date,borrowingId:old.loanId,quantityScaled:qty,notes:job.input.reason},changes,row:rows.at(-1),
          summary:{type:'REPAY',quantity:qty/10000,name:lot.name,ownerName:lot.ownerName,warehouseName:lot.warehouseName,actualCost:actual,evaluationCost:evaluation,costDifference:actual-evaluation,remaining:loan.outstandingQuantityScaled/10000}});
        left-=qty;
      }
      const next=fresh.map(r=>r.id);
      (await link(inboundId)).repaymentIds=next;
      if(replacement)replacement.repaymentIds=next;
    },
    commit(tx,at,uid,revision){
      for(const {id} of undo)tx.update(ref(id),{cancelledBy:job.id,cancelledAt:at});
      for(const r of fresh)tx.create(ref(r.id),{...r,committedAt:at,committedBy:uid,committedLedgerRevision:revision});
      tx.set(stateRef,{companyId:parent.id,lastDate:date,revision:(state.revision||0)+1,updatedAt:at});
    }
  };
}
module.exports={revise};
