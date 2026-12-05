const { fail } = require('./security-context');
const { erpMaster: master } = require('./erp-service');
const M = require('./erp-ledger-model');
const { digits } = require('./erp-finance-model');
const { purchaseEvents } = require('./erp-dashboard-service');

const {supplierPayments,names} = require('./erp-supplier-payments');
const labels = { PURCHASE:'매입', SALE:'매출', PURCHASE_RETURN:'매입반품', SALES_RETURN:'판매반품',
  RECEIPT:'수금', REFUND:'환불', OPENING_RECEIVABLE:'기초미수 이관' };
const values = ['opening','imported','purchases','sales','receipts','outstanding','refund','openingPayable','paid','payable','supplierCredit'];
const headings = ['미수 이월','기초미수 이관','매입','매출','순수금','미수잔액','반환 예정','매입 이월·기초','순지급','미지급잔액','환급 예정'];
const money = (value, currency) => value / 10 ** digits(currency);

// Keep signed minor units until rendering. Allocations redistribute receipts, never add cash.
function aggregate(data, from, asOf) {
  const partners = new Map();
  function add(event, purchase) {
    if (event.date > asOf) return;
    const id = event.partnerId || '';
    if (!partners.has(id)) partners.set(id, new Map());
    const currencies = partners.get(id);
    const { currency, gross, receipt = 0 } = event;
    if (!currencies.has(currency)) currencies.set(currency, {
      currency, openingPayable:0, importedPayable:0, paid:0, supplierEntries:[], opening:0, imported:0, purchases:0, sales:0, receipts:0, entries:[]
    });
    const row = currencies.get(currency);
    if (purchase) {
      const paid=event.paidMinor || 0, opening=event.openingMinor || 0;
      if (event.date<from) row.openingPayable=M.signed(row.openingPayable+opening+gross-paid);
      else {
        row.importedPayable=M.signed(row.importedPayable+opening);
        row.purchases=M.signed(row.purchases+gross);
        row.paid=M.signed(row.paid+paid);
        row.supplierEntries.push({id:event.id,date:event.date,kind:opening?(opening>0?'기초 미지급 이관':'기초 이관 취소'):paid?names[event.type]:event.kind==='CANCEL'?'매입 취소':labels[event.kind],
          document:event.documentNo || '',supply:event.supply || 0,tax:event.tax || 0,gross,paid,opening});
      }
      return;
    }
    if (event.date < from) {
      row.opening = M.signed(row.opening + gross - receipt);
      return;
    }
    const imported = event.kind === 'OPENING_RECEIVABLE';
    const key = imported ? 'imported' : 'sales';
    row[key] = M.signed(row[key] + gross);
    row.receipts = M.signed(row.receipts + receipt);
    const kind = event.kind === 'CANCEL' ? (event.documentId ? '매출 취소' : '수금·환불 취소') : labels[event.kind];
    // Payment references and notes can contain private bank details.
    row.entries.push({ id:event.id, date:event.date, kind, document:(event.documentId && !imported) ? event.documentNo || '' : '',
      supply:event.supply, tax:event.tax, sales:imported ? 0 : gross,
      imported:imported ? gross : 0, receipts:receipt });
  }
  for (const event of data.events) add(event,false);
  for (const event of purchaseEvents(data.movements)) add(event,true);
  for (const event of data.supplierPayments || []) add({...event,gross:0},true);
  const result = new Map();
  for (const [id, currencies] of partners) {
    const rows = [...currencies.values()].filter(r=>r.opening || r.entries.length || r.openingPayable || r.supplierEntries.length).sort((a,b)=>a.currency.localeCompare(b.currency));
    if (!rows.length) continue;
    for (const row of rows) {
      row.supplierEntries.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
      const payable=M.signed(row.openingPayable+row.importedPayable+row.purchases-row.paid);
      row.payable=Math.max(0,payable);
      row.supplierCredit=Math.max(0,-payable);
      row.entries.sort((a,b)=>a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      const balance = M.signed(row.opening + row.imported + row.sales - row.receipts);
      row.outstanding = Math.max(0,balance);
      row.refund = Math.max(0,-balance);
    }
    result.set(id,rows);
  }
  return result;
}

async function partnerMonth({db,now,context,load},request,input,parent,printing) {
  M.exactObject(input,['action','companyId','month',...(printing ? ['partnerId','snapshot','format'] : [])]);
  const month = input.month;
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(now());
  if (typeof month !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0,7))
    fail('invalid-argument','오늘까지의 정산 월을 선택해 주세요.');
  const asOf = month === today.slice(0,7) ? today : new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10);
  const from = month+'-01', selected = printing ? master.identifier(input.partnerId) : '';
  return db.runTransaction(async tx=>{
    await context(request,tx);
    const company = (await tx.get(parent)).data() || {};
    const base = {companyId:parent.id,companyName:M.text(company.nameKo || company.name || parent.id,'회사명',240),month,from,asOf};
    const data=await load(tx,parent);
    const groups = aggregate({...data,supplierPayments:await supplierPayments(tx,parent)},from,asOf);
    const ref = parent.collection('erpPartners');
    const docs = printing ? [await tx.get(ref.doc(selected))] : (await tx.get(ref.select('companyId','code','name'))).docs;
    const partners = new Map();
    for (const doc of docs) if (doc.exists) {
      master.verifyTenant(doc.data(),parent.id);
      partners.set(doc.id,doc.data());
    }
    if (printing && !partners.has(selected)) fail('not-found','현재 회사의 거래처를 선택해 주세요.');
    const rows = [];
    for (const [partnerId,items] of groups) {
      if (printing && partnerId !== selected) continue;
      const partner = partners.get(partnerId);
      const info = {...base,partnerId,partnerName:partner?.name || '거래처 미연결',code:partner?.code || ''};
      const snapshot = M.hash({info,items});
      if (printing) {
        if (snapshot !== input.snapshot) break;
        return statement(info,items,snapshot,now().toISOString());
      }
      for (const {entries,supplierEntries,...amounts} of items) rows.push({partnerId,partnerName:info.partnerName,code:info.code,
        snapshot:partner ? snapshot : '',...amounts,count:entries.length+supplierEntries.length});
    }
    if (printing) fail('failed-precondition','정산 자료가 변경되었습니다. 해당 월을 다시 조회해 주세요.');
    rows.sort((a,b)=>a.partnerName.localeCompare(b.partnerName,'ko') || a.code.localeCompare(b.code) || a.currency.localeCompare(b.currency));
    if (Buffer.byteLength(JSON.stringify(rows)) > 5e6) fail('resource-exhausted','거래처 정산 조회 한도를 초과했습니다.');
    return {...base,rows};
  });
}

function statement(info,items,sourceSnapshot,generatedAt) {
  const col = (label,width=1,numeric=false)=>({label,width,numeric});
  const nums = names=>names.map(n=>col(n,1.3,true));
  const detail = [],supplierDetail=[];
  for (const row of items) {
    let payable=row.openingPayable;
    for (const e of row.supplierEntries) {
      payable=M.signed(payable+e.opening+e.gross-e.paid);
      supplierDetail.push([e.date,e.kind,e.document,row.currency,...[e.supply,e.tax,e.opening,e.gross,e.paid,payable].map(v=>money(v,row.currency))]);
    }
    let balance = row.opening;
    const trades=[...row.entries,...row.supplierEntries.filter(e=>!e.paid && !e.opening).map(e=>({...e,purchases:e.gross,sales:0,imported:0,receipts:0}))];
    trades.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    for (const e of trades) {
      balance = M.signed(balance + e.imported + e.sales - e.receipts);
      detail.push([e.date,e.kind,e.document,row.currency,...[e.supply,e.tax,e.purchases||0,e.sales,e.imported,e.receipts,balance].map(v=>money(v,row.currency))]);
    }
  }
  return {...info,kind:'PARTNER_MONTH',sourceSnapshot,generatedAt,title:'거래처 월간 정산서',
    name:'ERP_월정산_'+info.month+'_'+info.partnerName.replace(/[^가-힣a-zA-Z0-9_-]/gu,'_').slice(0,40)+'_'+M.hash(info.partnerId).slice(0,8),
    notes:['거래처 코드 '+info.code,'매입·매출은 부가세 포함이며 반품·취소는 처리일에 반영합니다. 순수금은 환불과 수금 취소를 반영한 금액입니다.',
      '전월 이월 + 기초미수 이관 + 매출 − 순수금 = 순잔액입니다. 매입은 상계하지 않습니다. 음수 잔액은 반환 예정으로 표시합니다.',
      '전월 매입 이월 + 기초 미지급 이관 + 매입 − 순지급 = 매입 잔액입니다. 음수는 거래처에서 받을 환급 예정액입니다. 등록한 지급·환급만 반영합니다.'],
    sections:[
      {name:'월간 정산',columns:[col('통화'),...nums(headings)],note:'통화별로 구분합니다.',
        rows:items.map(r=>[r.currency,...values.map(k=>money(k==='openingPayable'?M.signed(r.openingPayable+r.importedPayable):r[k],r.currency))])},
      {name:'거래 상세',columns:[col('거래일',1.45),col('구분',1.35),col('거래번호',2),col('통화',.85),
        ...nums(['공급가액','부가세','매입','매출','기초이관','순수금','미수 순잔액'])],rows:detail,
        note:'매입은 참고용이며 지급 내역은 매입 지급 상세에서 확인합니다. 통화별 거래일 순입니다. 같은 날의 중간 잔액은 표시 순서 기준입니다. 수금 참조와 내부 메모는 제외합니다.'},
      {name:'매입 지급 상세',columns:[col('거래일',1.45),col('구분',1.6),col('거래번호',2),col('통화',.85),
        ...nums(['공급가액','부가세','기초 미지급','매입','순지급','매입 잔액'])],rows:supplierDetail,
        note:'지급은 양수, 환급 수령은 음수입니다. 취소는 원거래의 반대 금액입니다. 내부 메모는 제외합니다.'}
    ]};
}
module.exports = {partnerMonth,aggregate};
