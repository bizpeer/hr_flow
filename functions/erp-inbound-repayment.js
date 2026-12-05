const M=require('./erp-ledger-model');
const {fail}=require('./security-context');
const {erpMaster:master}=require('./erp-service');

// The manual and automatic paths use identical cost allocation and ownership transfers.
function repay(custody,loan,lot,stock,qty,date){
  custody.validate(lot);
  if(loan.itemId!==lot.itemId||loan.warehouseId!==lot.warehouseId||lot.cancelled||
     date<(loan.lastDate||loan.date)||date<(lot.lastDate||lot.date)||qty<=0||
     qty>loan.outstandingQuantityScaled||qty>lot.borrowedQuantityScaled||qty>stock.quantityScaled)
    fail('failed-precondition','차용·보관 원장과 반환일, 보유 수량을 확인해 주세요.');
  const actual=M.averageCost(stock.value,stock.quantityScaled,qty);
  const evaluation=M.allocation(loan.outstandingValue,0,qty,loan.outstandingQuantityScaled);
  loan.outstandingQuantityScaled-=qty;loan.outstandingValue-=evaluation;loan.repaidQuantityScaled+=qty;
  lot.borrowedQuantityScaled-=qty;lot.availableQuantityScaled+=qty;custody.validate(lot);
  const effect=M.zeroEffect();effect.outQuantityScaled=qty;effect.outValue=actual;effect.cogsKRW=actual-evaluation;
  return {actual,evaluation,effect};
}

function inboundRepayments(tx,parent,job,custody,writes){
  let loans,state,lastDate;
  const stateRef=parent.collection('erpState').doc('custody'),operations=[];
  const save=(ref,data)=>writes.set(ref.path,{ref,data});
  async function apply(row,item,warehouse,stock,movementId,preview){
    if(!loans){
      loans=new Map();
      const docs=await tx.get(parent.collection('erpBorrowings').where('outstandingQuantityScaled','>',0).limit(5001));
      if(docs.size>5000)fail('resource-exhausted','미반환 차용 건수를 확인해 주세요.');
      for(const doc of docs.docs){const v=doc.data();master.verifyTenant(v,parent.id);loans.set(doc.id,v);}
    }
    // Also include loans created by earlier outbound rows of this workbook.
    for(const change of custody.snapshot())if(change.path.includes('/erpBorrowings/')&&change.after)
      loans.set(change.path.split('/').pop(),change.after);
    const matches=[...loans].filter(([,v])=>v.itemId===item.id&&v.warehouseId===warehouse.id&&v.outstandingQuantityScaled>0)
      .sort(([a,x],[b,y])=>x.date.localeCompare(y.date)||a.localeCompare(b));
    if(!matches.length)return [];
    if(!state){const snap=await tx.get(stateRef);state=snap.data()||{};if(snap.exists)master.verifyTenant(state,parent.id);}
    if(state.lastDate&&row.date<state.lastDate)fail('failed-precondition','마지막 보관 처리일 이후로 입고해 주세요.');
    let left=row.quantityScaled,remaining=matches.reduce((s,[,v])=>M.signed(s+v.outstandingQuantityScaled),0);
    const ids=[];
    for(const [borrowingId] of matches){
      if(!left)break;
      if(operations.length>=100)fail('resource-exhausted','자동 반환이 100건을 넘습니다. 입고를 나누어 주세요.');
      const loan=await custody.read('erpBorrowings',borrowingId),lot=await custody.read('erpCustodyLots',loan.lotId);
      const before=[{...loan},{...lot}],qty=Math.min(left,loan.outstandingQuantityScaled);
      const {actual,evaluation,effect}=repay(custody,loan,lot,stock,qty,row.date);
      custody.put('erpBorrowings',borrowingId,loan,row.date);custody.put('erpCustodyLots',loan.lotId,lot,row.date);
      const changes=[['erpBorrowings',borrowingId],['erpCustodyLots',loan.lotId]].map(([name,key],i)=>{
        const path=parent.collection(name).doc(key).path;
        return {path,before:before[i],after:{...custody.snapshot().find(c=>c.path===path).after}};
      });
      const id='auto_'+M.hash([job.id,movementId,borrowingId]).slice(0,40);
      const reason='입고 자동 차용 반환 · '+row.documentNo;
      const common={companyId:parent.id,createdAt:job.createdAt,createdBy:job.createdBy};
      const movement={...common,type:'CORRECTION',operationType:'CUSTODY_REPAY',operationId:id,sourceId:null,
        inboundId:movementId,date:row.date,order:row.order,rowNo:row.rowNo+(ids.length+1)/1000,
        documentNo:'CUST-'+id,direction:'차용현물반환',itemId:item.id,code:item.code,name:item.name,unit:item.unit,
        warehouseId:warehouse.id,warehouseName:warehouse.name,warehouseCode:warehouse.code,
        partnerId:lot.ownerPartnerId,partnerName:lot.ownerName,currency:'KRW',effect,
        beforeQuantity:stock.quantityScaled/10000,beforeValue:stock.value,reason};
      stock.quantityScaled-=qty;stock.value-=actual;left-=qty;remaining-=qty;
      movement.afterQuantity=stock.quantityScaled/10000;movement.afterValue=stock.value;
      const input={type:'REPAY',borrowingId,date:row.date,quantityScaled:qty,notes:reason};
      const summary={type:'REPAY',quantity:qty/10000,name:item.name,ownerName:lot.ownerName,warehouseName:warehouse.name,
        actualCost:actual,evaluationCost:evaluation,costDifference:actual-evaluation,remaining:loan.outstandingQuantityScaled/10000};
      const ref=parent.collection('erpCustodyJobs').doc(id);
      if((await tx.get(ref)).exists)fail('failed-precondition','이미 처리한 차용 반환입니다.');
      save(parent.collection('erpMovements').doc(M.hash(['custody',id])),movement);
      operations.push({ref,data:{...common,id,input,summary,changes,row:movement,importId:job.id,status:'COMMITTED'}});
      ids.push(id);lastDate=row.date;
    }
    Object.assign(preview,{repaidQuantity:(row.quantityScaled-left)/10000,remainingBorrowed:remaining/10000,
      netQuantity:(stock.quantityScaled-remaining)/10000,afterQuantity:stock.quantityScaled/10000,afterValue:stock.value});
    return ids;
  }
  function commit(at,uid,revision){
    if(!operations.length)return;
    tx.set(stateRef,{companyId:parent.id,revision:(state.revision||0)+operations.length,lastDate,updatedAt:at});
    for(const {ref,data} of operations){
      tx.create(ref,{...data,committedAt:at,committedLedgerRevision:revision});
      tx.create(parent.collection('erpAudit').doc(),{companyId:parent.id,actorId:uid,action:'CUSTODY_REPAY',operationId:data.id,importId:job.id,at});
    }
  }
  return {apply,commit};
}
module.exports={repay,inboundRepayments};
