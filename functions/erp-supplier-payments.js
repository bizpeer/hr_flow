const { fail } = require('./security-context');
const { erpMaster: master } = require('./erp-service');
const M = require('./erp-ledger-model');
const { currencies, minor } = require('./erp-finance-model');
const { purchaseEvents } = require('./erp-dashboard-service');

const collection = 'erpSupplierPayments';
const methods = ['BANK','CASH','CARD','OTHER'];
const names = { OPENING:'기초 미지급금', PAY:'매입대금 지급', RETURN:'매입 환급 수령', CANCEL:'지급·환급 취소' };

async function read(tx,parent,name) {
  const snap = await tx.get(parent.collection(name).limit(20001));
  if (snap.size>20000) fail('resource-exhausted','원장 20,000행을 초과했습니다. 일부만 집계할 수 없습니다.');
  return snap.docs.map(doc=>{
    master.verifyTenant(doc.data(),parent.id);
    return {...doc.data(),id:doc.id};
  });
}
const supplierPayments = (tx,parent)=>read(tx,parent,collection);

function summarize(purchases,payments,asOf) {
  const rows = new Map();
  function group(e) {
    const key = JSON.stringify([e.partnerId || '',e.currency]);
    if (!rows.has(key)) rows.set(key,{partnerId:e.partnerId || '',currency:e.currency,opening:0,purchases:0,paid:0,history:[],daily:new Map()});
    return rows.get(key);
  }
  for (const e of purchases) if (e.date<=asOf) {
    const r=group(e);
    r.purchases=M.signed(r.purchases+e.gross);
    r.daily.set(e.date,M.signed((r.daily.get(e.date)||0)+e.gross));
  }
  for (const e of payments) if (e.date<=asOf) {
    const r=group(e);
    r.opening=M.signed(r.opening+(e.openingMinor||0));
    r.paid=M.signed(r.paid+e.paidMinor);
    r.daily.set(e.date,M.signed((r.daily.get(e.date)||0)+(e.openingMinor||0)-e.paidMinor));
    r.history.push({id:e.id,type:e.type,date:e.date,paidMinor:e.paidMinor,openingMinor:e.openingMinor||0,documentNo:e.documentNo||'',method:e.method,notes:e.notes,sourceId:e.sourceId||''});
  }
  for (const r of rows.values()) {
    r.balance=M.signed(r.opening+r.purchases-r.paid);
    r.history.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
    r.daily=[...r.daily].sort(([a],[b])=>a.localeCompare(b));
  }
  return [...rows.values()];
}

function normalize(raw,today) {
  const v=M.exactObject(raw,['partnerId','currency','date','type','amount','method','notes','sourceId','confirmed']);
  const input={partnerId:master.identifier(v.partnerId),currency:v.currency,date:M.date(v.date),type:v.type,
    notes:M.text(v.notes,'지급 메모',300,v.type==='CANCEL')};
  if (input.date>today || !currencies.includes(v.currency) || !['PAY','RETURN','CANCEL','OPENING'].includes(v.type))
    fail('invalid-argument','처리일은 오늘까지입니다. 통화와 처리 구분도 확인해 주세요.');
  if (v.type==='OPENING') {
    if(v.confirmed!==true || !['number','string'].includes(typeof v.amount))fail('invalid-argument','기존 장부에 없는 기초 미지급금인지 확인해 주세요.');
    const amount=minor(v.amount,v.currency);
    if(!amount)fail('invalid-argument','기초 미지급금은 0보다 커야 합니다.');
    return {...input,amount};
  }
  if (v.type==='CANCEL') return {...input,sourceId:master.identifier(v.sourceId)};
  if (!methods.includes(v.method) || !['number','string'].includes(typeof v.amount)) fail('invalid-argument','지급 방법과 금액을 확인해 주세요.');
  const amount=minor(v.amount,v.currency);
  if (amount<=0) fail('invalid-argument','0보다 큰 금액을 입력해 주세요.');
  return {...input,amount,method:v.method};
}

function effect(row,input) {
  if(input.type==='OPENING'){
    const openings=row.history.filter(e=>e.openingMinor);
    if(row.opening!==0 || openings.some(e=>e.date>input.date))
      fail('failed-precondition','이 거래처와 통화에 이미 기초 미지급금이 있습니다. 잘못 이관했다면 취소 후 같은 날 또는 이후 날짜로 다시 등록하세요.');
    return {openingMinor:input.amount,paidMinor:0,method:'OTHER',sourceId:''};
  }
  if (input.type==='CANCEL') {
    const src=row.history.find(e=>e.id===input.sourceId);
    if (!src || src.type==='CANCEL' || src.date>input.date || row.history.some(e=>e.sourceId===src.id))
      fail('failed-precondition','취소 가능한 원거래와 취소일을 확인해 주세요.');
    return {openingMinor:-src.openingMinor,paidMinor:-src.paidMinor,method:src.method,sourceId:src.id};
  }
  // A backdated payment must fit the balance on its date and leave later payments covered.
  // A later purchase return may legitimately create supplier credit.
  const direction=input.type==='PAY'?1:-1;
  const reversed=new Set(row.history.filter(e=>e.sourceId && e.date<=input.date).map(e=>e.sourceId));
  const protectedDates=new Set(row.history.filter(e=>direction*e.paidMinor>0 && e.type!=='CANCEL' && !reversed.has(e.id)).map(e=>e.date));
  let balance=0;
  const dates=new Map(row.daily);
  if (!dates.has(input.date)) dates.set(input.date,0);
  for (const [date,delta] of [...dates].sort(([a],[b])=>a.localeCompare(b))) {
    balance=M.signed(balance+delta);
    if ((date===input.date || (date>input.date && protectedDates.has(date))) && direction*balance<input.amount)
      fail('failed-precondition',date+' 기준 '+(direction===1?'미지급':'매입 환급 예정')+' 잔액을 초과합니다. 처리일과 금액을 확인해 주세요.');
  }
  return {paidMinor:direction*input.amount,method:input.method,sourceId:''};
}

async function handle({db,now,context},request,input,parent) {
  const write=input.action==='supplierPost';
  M.exactObject(input,write?['action','companyId','id','input','snapshot']:['action','companyId']);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(now());
  const companyId=parent.id;
  return db.runTransaction(async tx=>{
    const user=await context(request,tx);
    let ref,entry,hash;
    if (write) {
      ref=parent.collection(collection).doc(master.identifier(input.id));
      entry=normalize(input.input,today);
      hash=M.hash([user.uid,entry,input.snapshot]);
      const saved=await tx.get(ref);
      if (saved.exists) {
        master.verifyTenant(saved.data(),companyId);
        if (saved.data().hash!==hash) fail('already-exists','이미 처리된 요청입니다. 다시 조회해 주세요.');
        return {companyId,id:ref.id,idempotent:true};
      }
    }
    const [movements,payments,partners]=await Promise.all([
      read(tx,parent,'erpMovements'),supplierPayments(tx,parent),
      tx.get(parent.collection('erpPartners').select('companyId','name','code','active'))
    ]);
    const byId=new Map(partners.docs.map(doc=>{master.verifyTenant(doc.data(),companyId);return [doc.id,doc.data()];}));
    const rows=[];
    const openingKey=(id,p)=>M.hash([companyId,id,p,'OPENING']);
    const groups=summarize(purchaseEvents(movements),payments,today);
    if(write && entry.type==='OPENING' && !groups.some(r=>r.partnerId===entry.partnerId && r.currency===entry.currency))
      groups.push({partnerId:entry.partnerId,currency:entry.currency,opening:0,history:[]});
    for (const row of groups) {
      const partner=byId.get(row.partnerId);
      const snapshot=partner ? M.hash([companyId,today,partner,row]) : '';
      if (write) {
        if (entry.partnerId!==row.partnerId || entry.currency!==row.currency) continue;
        if (!partner) break;
        if(entry.type==='OPENING'){
          if(!partner.active || openingKey(row.partnerId,partner)!==input.snapshot)break;
        }else if(snapshot!==input.snapshot)break;
        if (payments.length>=20000) fail('resource-exhausted','지급 원장 한도에 도달했습니다.');
        const delta=effect(row,entry),at=now().toISOString();
        tx.create(ref,{companyId,partnerId:entry.partnerId,partnerName:partner.name,currency:entry.currency,
          type:entry.type,date:entry.date,notes:entry.notes,...delta,hash,createdBy:user.uid,committedAt:at});
        tx.create(parent.collection('erpAudit').doc(),{companyId,actorId:user.uid,action:'SUPPLIER_'+entry.type,paymentId:ref.id,at});
        return {companyId,id:ref.id,idempotent:false};
      }
      const {daily,...summary}=row;
      // Resolve reversals across the entire ledger before filtering by payment date.
      // Keep this display flag out of the transaction snapshot.
      const cancelled=new Set(row.history.filter(h=>h.type==='CANCEL').map(h=>h.sourceId));
      summary.history=row.history.map(h=>({...h,cancelled:cancelled.has(h.id)}));
      rows.push({...summary,partnerName:partner?.name || '거래처 미연결',code:partner?.code || '',snapshot});
    }
    if (write) fail('failed-precondition','매입·지급 내역이나 거래처가 변경되었습니다. 다시 조회해 주세요.');
    rows.sort((a,b)=>a.currency.localeCompare(b.currency)||Math.max(0,b.balance)-Math.max(0,a.balance)||a.partnerName.localeCompare(b.partnerName,'ko'));

    const partnersForOpening=[...byId].filter(([,p])=>p.active).map(([id,p])=>({id,name:p.name,code:p.code,snapshot:openingKey(id,p)}))
      .sort((a,b)=>a.name.localeCompare(b.name,'ko'));
    if(Buffer.byteLength(JSON.stringify({rows,partnersForOpening}))>5e6)fail('resource-exhausted','지급 조회 한도를 초과했습니다.');
    return {companyId,asOf:today,rows,partnersForOpening};
  });
}
// Use the same signed, VAT-inclusive balance as the supplier payment screen.
async function balanceAt(tx,parent,partnerId,currency,date){
  const [moves,payments]=await Promise.all([read(tx,parent,'erpMovements'),supplierPayments(tx,parent)]);
  return summarize(purchaseEvents(moves),payments,date).find(r=>r.partnerId===partnerId&&r.currency===currency)?.balance||0;
}
module.exports={handle,supplierPayments,names,balanceAt};
