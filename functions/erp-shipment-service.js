const {fail}=require('./security-context');
const {erpMaster:master}=require('./erp-service');
const M=require('./erp-ledger-model');
const {minor}=require('./erp-finance-model');
const {settlementReport}=require('./erp-settlement-model');
const {recoveryState,recoveryBalances}=require('./erp-recovery-service');

// Count original sale lines, never kit components or monetary amounts.
// A free item still has to come back before a shipment is fully returned.
function shipmentStates(movements,asOf){
  const rows=movements.filter(r=>r.date<=asOf);
  const cancelled=new Set(rows.filter(r=>r.operationType==='CANCEL').map(r=>r.sourceId));
  const replaced=new Set(rows.map(r=>r.replacesMovementId).filter(Boolean));
  const returned=new Map();
  for(const r of rows){
    if(r.operationType!=='SALES_RETURN'||cancelled.has(r.id))continue;
    returned.set(r.sourceId,M.signed((returned.get(r.sourceId)||0)+r.returnQuantityScaled));
  }
  const groups=new Map();
  for(const r of rows){
    if(r.type!=='MOVEMENTS'||r.direction!=='출고'||r.bundleParentId)continue;
    const id=M.hash(master.normalize(r.documentNo));
    const group=groups.get(id)||{active:0,returned:0,complete:0};
    if(!cancelled.has(r.id)&&!replaced.has(r.id)){
      const qty=returned.get(r.id)||0;
      if(qty<0||qty>r.quantityScaled)fail('failed-precondition','출고 문서의 누적 반품 수량을 확인해 주세요.');
      group.active++;
      if(qty>0||r.hadPartialReturn)group.returned++;
      if(qty===r.quantityScaled)group.complete++;
    }
    groups.set(id,group);
  }
  return new Map([...groups].map(([id,g])=>[id,!g.active?'CANCELLED':!g.returned?'NORMAL':g.complete===g.active?'FULL':'PARTIAL']));
}
function shipmentStatus(state,recovery){
  const refundComplete=(state==='PARTIAL'||state==='FULL')&&recovery.refunded>0&&recovery.credit===0&&recovery.excess===0;
  return {shipmentStatus:state,refundComplete};
}

function createShipmentHandler({db,now,context,load}) {
  return async(request,input,parent)=>{
    const listing=input.action==='shipmentList';
    M.exactObject(input,['action','companyId',...(listing?['from','to','partnerId','search','status','shipmentStatus','item','recent','offset','snapshot']:['documentId'])]);
    const asOf=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(now());
    let filters,offset;
    if(listing){
      filters={partnerId:input.partnerId?master.identifier(input.partnerId):"",item:M.text(input.item||'','품목',80),recent:input.recent===true,from:M.date(input.from),to:M.date(input.to),search:M.text(input.search||'','검색어',80),status:input.status||'ALL',shipmentStatus:input.shipmentStatus??'ALL'};
      offset=input.offset||0;
      if(!['ALL','NORMAL','PARTIAL','FULL','REFUNDED','CANCELLED'].includes(filters.shipmentStatus)||filters.from>filters.to||!['ALL','OPEN','PAID','REFUND'].includes(filters.status)||!Number.isSafeInteger(offset)||offset<0||offset>20000)fail('invalid-argument','조회 조건을 확인해 주세요.');
    }else master.identifier(input.documentId);
    return db.runTransaction(async tx=>{
      await context(request,tx);
      const data=await load(tx,parent),report=settlementReport(data,asOf);
      const states=shipmentStates(data.movements,asOf);
      if(listing){
        const snapshot=M.hash({data,filters,asOf});
        if(offset&&input.snapshot!==snapshot)fail('failed-precondition','출고·수금 내역이 변경되었습니다. 처음부터 다시 조회해 주세요.');
        const search=master.normalize(filters.search),recoveries=recoveryBalances(data,report,asOf);
        const norm=s=>master.normalize(s).replace(/\s/g,'');
        const term=norm(filters.item),matches=new Set(),orders=new Map();
        for(const row of data.movements){
          if(row.type!=='MOVEMENTS'||row.direction!=='출고'||row.date>asOf)continue;
          if(!row.replacesMovementId)orders.set(row.documentNo,Math.max(orders.get(row.documentNo)||0,row.order||0));
          if(term&&norm([row.code,row.name,row.specification].join(' ')).includes(term))matches.add(row.documentNo);
        }
        const rows=report.documents.filter(d=>!d.openingReceivable).map(d=>({...d,...shipmentStatus(states.get(d.id),recoveries.get(d.id)),recoveryCredit:recoveries.get(d.id)?.refundable||0}))
          .filter(d=>filters.shipmentStatus==='ALL'||filters.shipmentStatus===d.shipmentStatus||filters.shipmentStatus==='REFUNDED'&&d.refundComplete)
          .filter(d=>(!filters.partnerId||d.partnerId===filters.partnerId)&&(!term||matches.has(d.documentNo))&&d.date>=filters.from&&d.date<=filters.to&&(!search||master.normalize(`${d.documentNo} ${d.partnerName}`).includes(search))&&
          (filters.status==='ALL'||filters.status==='OPEN'&&d.balance>0||filters.status==='PAID'&&d.balance===0&&!d.recoveryCredit||filters.status==='REFUND'&&(d.balance<0||d.recoveryCredit>0)));
        rows.sort((a,b)=>b.date.localeCompare(a.date)||(orders.get(b.documentNo)||0)-(orders.get(a.documentNo)||0)||b.documentNo.localeCompare(a.documentNo));
        if(filters.recent)return {companyId:parent.id,asOf,snapshot,rows:rows.slice(0,3),total:Math.min(3,rows.length),nextOffset:null};
        return {companyId:parent.id,asOf,snapshot,rows:rows.slice(offset,offset+30),total:rows.length,nextOffset:rows.length>offset+30?offset+30:null};
      }
      const doc=report.documents.find(d=>d.id===input.documentId);
      if(!doc)fail('not-found','현재 회사의 확정 출고 문서를 찾을 수 없습니다.');
      if(doc.openingReceivable)fail('failed-precondition','기초 미수금 이관 문서입니다. 미수금·수금 화면에서 확인해 주세요.');
      const registry=await tx.get(parent.collection('erpDocuments').doc(doc.id));
      if(!registry.exists)fail('failed-precondition','출고 문서 연결을 확인해 주세요.');master.verifyTenant(registry.data(),parent.id);
      if(registry.data().direction!=='출고'||registry.data().partnerId!==doc.partnerId||registry.data().currency!==doc.currency)fail('failed-precondition','출고 문서 연결을 확인해 주세요.');
      const originals=data.movements.filter(r=>r.type==='MOVEMENTS'&&r.direction==='출고'&&!r.bundleParentId&&r.documentNo===doc.documentNo);
      if(!originals.length||originals.length>200)fail('failed-precondition','출고 품목 수를 확인해 주세요.');
      const links=await tx.getAll(...originals.map(row=>parent.collection('erpMovementLinks').doc(row.id)));
      const rows=originals.map((row,index)=>{
        const link=links[index].data()||{};if(links[index].exists)master.verifyTenant(link,parent.id);
        if(row.partnerId!==doc.partnerId||row.currency!==doc.currency)fail('failed-precondition','출고 품목 연결을 확인해 주세요.');
        const returned=link.returnedQuantityScaled||0;
        if(!Number.isSafeInteger(returned)||returned<0||returned>row.quantityScaled)fail('failed-precondition','반품 연결을 확인해 주세요.');
        return {replaced:!!link.replacedBy,id:row.id,itemId:row.itemId,warehouseId:row.warehouseId,warehouseCode:row.warehouseCode||'',warehouseName:row.warehouseName,code:row.code,name:row.name,specification:row.specification,unit:row.unit,
          rowNo:row.rowNo,date:row.date,type:row.type,direction:row.direction,documentNo:row.documentNo,stockMode:row.stockMode||'DIRECT',currency:row.currency,
          quantity:row.quantityScaled/10000,returnedQuantity:returned/10000,returnableQuantity:link.cancelledBy?0:(row.quantityScaled-returned)/10000,cancelledBy:link.cancelledBy||null,
          price:row.priceScaled/10000,priceBasis:row.priceBasis,taxType:row.taxType,supplyMinor:minor(row.supply,row.currency),taxMinor:minor(row.tax,row.currency),grossMinor:minor(row.total,row.currency),cost:row.cost,
          components:data.movements.filter(part=>part.bundleParentId===row.id).map(part=>({id:part.id,code:part.code,name:part.name,warehouseName:part.warehouseName,quantity:part.quantityScaled/10000,unit:part.unit,cost:part.cost}))};
      }).filter(row=>!row.replaced).sort((a,b)=>a.rowNo-b.rowNo);
      const events=data.events.filter(r=>r.documentId===doc.id&&r.date<=asOf);
      const sum=key=>M.signed(events.reduce((total,row)=>total+row[key],0));
      const group=report.summaries.find(r=>r.partnerId===doc.partnerId&&r.currency===doc.currency);
      const originalAmounts=originals.filter(r=>!r.replacesMovementId).reduce((a,row)=>{const effect=M.effectOf(row);return {salesKRW:M.signed(a.salesKRW+effect.salesKRW),costKRW:M.signed(a.costKRW+effect.cogsKRW)};},{salesKRW:0,costKRW:0});
      const eventIds=new Set(events.map(e=>e.id));
      const netAmounts=data.movements.filter(row=>eventIds.has(row.id)).reduce((totals,row)=>{
        const effect=M.effectOf(row);
        return {salesKRW:M.signed(totals.salesKRW+effect.salesKRW),costKRW:M.signed(totals.costKRW+effect.cogsKRW)};
      },{salesKRW:0,costKRW:0});
      const receiptIds=new Set(report.allocations.filter(a=>a.lines.some(l=>l.documentId===doc.id)).map(a=>a.receiptId));
      const recovery=recoveryState(data,doc,asOf,report);
      return {companyId:parent.id,asOf,document:{...doc,...shipmentStatus(states.get(doc.id),recovery),supplyMinor:sum('supply'),taxMinor:sum('tax')},rows,events,originalAmounts,netAmounts,receipts:report.receipts.filter(r=>receiptIds.has(r.id)),
        allocations:report.allocations.filter(a=>a.lines.some(l=>l.documentId===doc.id)),unallocated:group?.unallocated||0,partnerBalance:group?.balance||0,recovery,
        suggestedDate:[asOf,data.ledger.lastDate,data.state.lastDate,data.settlementState.lastDate].filter(Boolean).sort().at(-1)};
    });
  };
}
module.exports={createShipmentHandler};
