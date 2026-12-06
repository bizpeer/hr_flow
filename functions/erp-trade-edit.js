const {fail}=require('./security-context');
const M=require('./erp-ledger-model');
const {amounts}=require('./erp-import-schema');
const {erpMaster:master}=require('./erp-service');

function targetInput(value){
  M.exactObject(value,['quantity','price','expected','repaymentId']);
  return {...(value.repaymentId?{repaymentId:master.identifier(value.repaymentId)}:{}),quantity:M.decimal(value.quantity,4,'변경 후 수량',1e12),
    price:M.decimal(value.price,4,'단가',9e12),expected:M.decimal(value.expected,4,'현재 수량',1e12)};
}

// Close the remaining portion and post the revised line in the same transaction.
// Keep the original trade identity for allocations and previously issued statements.
async function replacement({job,rows,sources,balance,link,order}){
  const target=job.input.target,original=sources[0],out=original.direction==='출고';
  const id=n=>M.hash(['correction',job.id,n]);
  const newParent=id(sources.length+1);
  const group=[];
  for(const [i,source] of sources.entries()){
    const old=out?rows[i]:null,stock=await balance(source.itemId,source.warehouseId);
    const product=BigInt(source.quantityScaled)*BigInt(target.quantity);
    if(product%BigInt(original.quantityScaled))fail('invalid-argument','구성품 수량은 소수점 4자리까지 가능합니다.');
    const qty=M.signed(Number(product/BigInt(original.quantityScaled)));
    const row={...source,order,date:job.input.date,originalTradeDate:source.originalTradeDate||source.date,
      replacesMovementId:source.id,hadPartialReturn:!!source.hadPartialReturn||target.quantity<target.expected||target.expected<original.quantityScaled,
      quantityScaled:qty,priceScaled:i?0:target.price,amountMode:'UNIT',rowNo:out?sources.length+i+1:rows.length+1,
      createdAt:job.createdAt,createdBy:job.createdBy,reason:job.input.reason};
    for(const k of ['id','requestedReturnQuantityScaled','inputAmountMinor','effect','committedAt','committedBy','repaymentIds'])delete row[k];
    Object.assign(row,amounts(row));
    const effect=M.zeroEffect();
    if(out){
      const retained=-old.effect.outQuantityScaled,restored=-old.effect.outValue;
      if(source.stockMode!=='BUNDLE'){
        // A price-only edit must never change the historical cost of units already sold.
        const extra=qty-retained;
        const cost=extra===0?restored:extra>0?restored+M.averageCost(stock.value-restored,stock.quantityScaled-retained,extra):M.allocation(restored,0,qty,retained);
        row.cost=cost;effect.outQuantityScaled=qty;effect.outValue=cost;
      }
      if(i){row.bundleParentId=newParent;}
      else {effect.salesKRW=row.value;effect.cogsKRW=row.cost;}
    }else{
      effect.inQuantityScaled=qty;effect.inValue=row.value;
    }
    row.effect=effect;row.beforeQuantity=stock.quantityScaled/10000;row.beforeValue=stock.value;
    const after=M.applyEffect(stock,effect);
    Object.assign(stock,after);row.afterQuantity=after.quantityScaled/10000;row.afterValue=after.value;
    const nextId=id(row.rowNo);
    if(old)old.replacedBy=nextId;
    (await link(source.id)).replacedBy=nextId;
    group.push(row);
  }
  if(original.stockMode==='BUNDLE'){
    const parent=group[0];
    parent.bundle=original.bundle.map((part,i)=>({...part,movementId:id(group[i+1].rowNo),quantityScaled:group[i+1].quantityScaled,cost:group[i+1].cost}));
    parent.cost=parent.effect.cogsKRW=M.signed(parent.bundle.reduce((sum,p)=>sum+p.cost,0));
  }
  rows.push(...group);
}

async function purchases(tx,parent,filters){
  M.exactObject(filters,['from','to','partner','partnerId','item','offset']);
  const from=M.date(filters.from),to=M.date(filters.to),offset=filters.offset||0;
  if(from>to||!Number.isSafeInteger(offset)||offset<0)fail('invalid-argument','조회 기간을 확인해 주세요.');
  const norm=s=>master.normalize(s||'').replace(/\s/g,'');
  const partnerId=filters.partnerId?master.identifier(filters.partnerId):'';
  const partner=norm(M.text(filters.partner||'','거래처',80)),item=norm(M.text(filters.item||'','품목',80));
  const snap=await tx.get(parent.collection('erpMovements').where('date','>=',from).orderBy('date','desc').limit(20001));
  if(snap.size>20000)fail('resource-exhausted','조회 시작일을 더 최근으로 선택하세요.');
  const candidates=snap.docs.map(d=>({...d.data(),id:d.id})).filter(r=>{
    master.verifyTenant(r,parent.id);
    const date=r.originalTradeDate||r.date;
    return r.type==='MOVEMENTS'&&r.direction==='입고'&&date>=from&&date<=to&&(!partnerId||r.partnerId===partnerId)&&norm(r.partnerName).includes(partner)&&norm([r.code,r.name,r.specification].join(' ')).includes(item);
  }).sort((a,b)=>(b.originalTradeDate||b.date).localeCompare(a.originalTradeDate||a.date)||b.order-a.order||a.rowNo-b.rowNo);
  const rows=[];
  for(let i=0;i<candidates.length&&rows.length<=offset+30;i+=100){
    const batch=candidates.slice(i,i+100);
    const links=await tx.getAll(...batch.map(r=>parent.collection('erpMovementLinks').doc(r.id)));
    batch.forEach((r,j)=>{
      const link=links[j].data()||{};if(links[j].exists)master.verifyTenant(link,parent.id);
      if(link.replacedBy)return;
      const used=link.cancelledBy?r.quantityScaled:link.returnedQuantityScaled||0;
      const unit=['KRW','JPY'].includes(r.currency)?1:100;
      const remaining=v=>Math.round(v*unit)-(used?M.allocation(Math.round(v*unit),0,used,r.quantityScaled):0);
      rows.push({id:r.id,itemId:r.itemId,warehouseId:r.warehouseId,date:r.originalTradeDate||r.date,partnerName:r.partnerName,code:r.code,name:r.name,warehouseName:r.warehouseName,
        unit:r.unit,currency:r.currency,price:r.priceScaled/10000,priceBasis:r.priceBasis,taxType:r.taxType,
        remaining:(r.quantityScaled-used)/10000,total:(remaining(r.supply)+remaining(r.tax))/unit});
    });
  }
  return {rows:rows.slice(offset,offset+30),more:rows.length>offset+30};
}
// Compare the remaining portion of the original line to the final posting. Keep
// the same cumulative rounding as returns, including total-entry and foreign sales.
async function comparison(tx,parent,job,source,rows,settlement){
  const {target,date}=job.input;
  if(!target)return null;
  const currency=source.currency,scale=['KRW','JPY'].includes(currency)?1:100;
  const remaining=value=>M.allocation(Math.round(value*scale),source.quantityScaled-target.expected,target.expected,source.quantityScaled);
  const net=remaining(source.supply),tax=remaining(source.tax);
  const posted=rows.filter(row=>!row.bundleParentId);
  const delta=(field,refund)=>posted.reduce((sum,r)=>M.signed(sum+Math.round((r[field]||0)*scale)-Math.round((r[refund]||0)*scale)),0);
  const nextNet=M.signed(net+delta('supply','refundSupply')),nextTax=M.signed(tax+delta('tax','refundTax'));
  const gross=M.signed(net+tax),nextGross=M.signed(nextNet+nextTax);
  const sale=source.direction==='출고';
  const before=sale?settlement.partnerBalanceBefore:await require('./erp-supplier-payments').balanceAt(tx,parent,source.partnerId,currency,date);
  const after=sale?settlement.partnerBalanceAfter:M.signed(before+nextGross-gross);
  const repaid=kind=>rows.filter(r=>r.operationType===kind).reduce((sum,r)=>sum+Math.abs(r.effect.outQuantityScaled),0);
  const returnedBefore=repaid('CUSTODY_CANCEL');
  return {...(returnedBefore?{repayment:[returnedBefore,repaid('CUSTODY_REPAY')]}:{}),sale,currency,scale,unit:source.unit,partnerName:source.partnerName||'',date,
    quantity:[target.expected,target.quantity],price:[source.priceScaled,target.quantity?target.price:source.priceScaled],
    net:[net,nextNet],tax:[tax,nextTax],gross:[gross,nextGross],balance:[before,after]};
}
module.exports={targetInput,replacement,purchases,comparison};
