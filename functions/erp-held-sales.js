const {fail}=require('./security-context');
const {erpMaster:master}=require('./erp-service');
const M=require('./erp-ledger-model');

function eligible(r,link){
  if(r.type!=='MOVEMENTS'||r.direction!=='출고'||!r.partnerId||r.bundleParentId||
    ['BORROW','HOLD','BUNDLE'].includes(r.stockMode)||link.cancelledBy||link.replacedBy||
    !Number.isSafeInteger(r.cost)||r.cost<0)return 0;
  return r.quantityScaled-(link.returnedQuantityScaled||0)-(link.heldQuantityScaled||0);
}
async function sales(tx,parent,warehouseId){
  const movements=parent.collection('erpMovements');
  const query=warehouseId?movements.where('warehouseId','==',warehouseId):movements.where('direction','==','출고');
  const docs=await tx.get(query.limit(20001));
  if(docs.size>20000)fail('resource-exhausted','조회 대상 거래가 20,000건을 초과했습니다. 기간 분할 조회가 필요합니다.');
  const candidates=docs.docs.filter(d=>{master.verifyTenant(d.data(),parent.id);return eligible(d.data(),{})>0;});
  const rows=[];
  for(let i=0;i<candidates.length;i+=100){
    const batch=candidates.slice(i,i+100);
    const links=await tx.getAll(...batch.map(d=>parent.collection('erpMovementLinks').doc(d.id)));
    batch.forEach((d,j)=>{
      const r=d.data(),link=links[j].data()||{};
      if(links[j].exists)master.verifyTenant(link,parent.id);
      const remaining=eligible(r,link);
      if(remaining>0)rows.push({id:d.id,itemId:r.itemId,partnerId:r.partnerId,warehouseId:r.warehouseId,order:r.order||0,rowNo:r.rowNo||0,date:r.originalTradeDate||r.date,documentNo:r.documentNo,partnerName:r.partnerName,code:r.code,name:r.name,unit:r.unit||'',remaining:remaining/10000});
    });
  }
  return rows.sort((a,b)=>b.date.localeCompare(a.date)||b.order-a.order||a.rowNo-b.rowNo||a.id.localeCompare(b.id));
}
async function reservation(tx,parent,id,qty,date){
  const ref=parent.collection('erpMovementLinks').doc(id);
  const [sale,snapshot]=await tx.getAll(parent.collection('erpMovements').doc(id),ref);
  if(!sale.exists)fail('not-found','원출고를 찾을 수 없습니다.');
  const r=sale.data(),link=snapshot.data()||{companyId:parent.id,returnedQuantityScaled:0,cancelledBy:null};
  master.verifyTenant(r,parent.id);master.verifyTenant(link,parent.id);
  const remaining=eligible(r,link),held=(link.heldQuantityScaled||0)+qty;
  if(date<r.date||held<0||remaining<qty||!Number.isSafeInteger(held))fail('failed-precondition','판매일과 보관 전환 가능 수량을 다시 확인하세요.');
  const previousCost=link.heldCost||0;
  const returned=link.returnedQuantityScaled||0;
  const availableCost=r.cost-M.allocation(r.cost,0,returned,r.quantityScaled)-previousCost;
  const cost=qty>0?M.allocation(availableCost,0,qty,remaining):0;
  return {ref,sale:r,cost,data:{...link,heldQuantityScaled:held,heldCost:previousCost+cost}};
}
module.exports={sales,reservation};
