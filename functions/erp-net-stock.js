const {fail}=require('./security-context');
const M=require('./erp-ledger-model');
const {isErpAdmin}=require('./erp-governance');

// Read stock and outstanding obligations at one revision. Never expose owners to viewers.
module.exports=async function stockSnapshot({db,request,companyRef,context,verifyTenant}){
  M.exactObject(request.data,['companyId','action']);
  return db.runTransaction(async tx=>{
    const user=await context(request,tx),prices=isErpAdmin(user);
    const rows=new Map();
    for(const loans of [false,true]){
      const collection=companyRef.collection(loans?'erpBorrowings':'erpInventory');
      const query=loans?collection.where('outstandingQuantityScaled','>',0):collection;
      const docs=await tx.get(query.select('companyId','itemId','warehouseId',...(loans?
        ['outstandingQuantityScaled','outstandingValue']:['quantity','value'])).limit(20001));
      if(docs.size>20000)fail('resource-exhausted','재고 현황 조회 한도를 초과했습니다.');
      for(const doc of docs.docs){
        const v=doc.data();verifyTenant(v,companyRef.id);
        const key=JSON.stringify([v.itemId,v.warehouseId]);
        const row=rows.get(key)||{itemId:v.itemId,warehouseId:v.warehouseId,scaled:0,value:0};
        row.scaled=M.signed(row.scaled+(loans?-v.outstandingQuantityScaled:Math.round(v.quantity*10000)));
        row.value=M.signed(row.value+(loans?-v.outstandingValue:v.value));
        rows.set(key,row);
      }
    }
    return {rows:[...rows.values()].map(({itemId,warehouseId,scaled,value})=>({
      itemId,warehouseId,quantity:scaled/10000,...(prices?{value}:{})
    }))};
  });
};
