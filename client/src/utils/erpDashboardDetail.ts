import type {ErpDashboard} from '../services/erpAccountService';
import type {FinanceExportReport} from '../services/erpFinanceExportService';

export const detailTitles={assets:'재고자산',sales:'당월 순매출',purchases:'당월 순매입'};
export type DetailKind=keyof typeof detailTitles;
export const isDetail=(value:string|null):value is DetailKind=>
  value==='assets'||value==='sales'||value==='purchases';
export const detailCount=(d:ErpDashboard,k:DetailKind)=>({assets:d.assetCount,sales:d.saleCount,purchases:d.purchaseCount})[k];
export const detailTotal=(d:ErpDashboard,k:DetailKind)=>({assets:d.inventoryValue,sales:d.salesKRW,purchases:d.purchasesKRW})[k];
const sheets={assets:'재고자산 내역',sales:'매출내역',purchases:'매입내역'};
const tradeTypes:Record<string,string>={SALE:'출고',PURCHASE:'입고',SALES_RETURN:'판매반품',PURCHASE_RETURN:'매입반품',CANCEL:'취소'};
const assetColumns=['품목코드','품목명','창고','단위','기말수량','재고금액 (KRW)','평균단가 (KRW)'];
const tradeColumns=['거래일','문서번호','거래회사','유형','통화','공급가액','부가세','합계','원화 공급가액'];
const amount=(minor:number,c:string)=>minor/(['KRW','JPY'].includes(c)?1:100);

export function detailRows(d:ErpDashboard,k:DetailKind,full?:FinanceExportReport){
  const mismatch=new Error('상세 내역과 대시보드가 일치하지 않습니다. 같은 월을 다시 조회해 주세요.');
  const columns=k==='assets'?assetColumns:tradeColumns;
  let rows:(string|number|null)[][];
  if(full){
    if(full.kind!=='DASHBOARD'||full.companyId!==d.companyId||full.month!==d.month||
      full.from!==d.from||full.asOf!==d.asOf||full.sourceSnapshot!==d.snapshot)throw mismatch;
    const sheet=full.sections.find(s=>s.name===sheets[k]);
    if(!sheet)throw mismatch;
    const indices=columns.map(label=>sheet.columns.findIndex(c=>c.label===label));
    if(indices.includes(-1))throw mismatch;
    rows=sheet.rows.map(row=>indices.map(i=>row[i]));
  }else if(k==='assets'){
    rows=d.assets.map(r=>[r.code,r.name,r.warehouseName,r.unit,r.closingQuantity,r.closingValue,
      r.closingQuantity?Math.round(r.closingValue/r.closingQuantity*10000)/10000:null]);
  }else{
    rows=d[k].map(r=>[r.date,r.documentNo,r.partnerName,tradeTypes[r.kind]||r.kind,r.currency,
      amount(r.supply,r.currency),amount(r.tax,r.currency),amount(r.gross,r.currency),r.amountKRW]);
  }
  const valueIndex=k==='assets'?5:8;
  let sum=0;
  for(const row of rows){
    const value=row[valueIndex];
    if(typeof value!=='number'||!Number.isSafeInteger(value)||!Number.isSafeInteger(sum+value))throw mismatch;
    sum+=value;
  }
  if(rows.length!==detailCount(d,k)||sum!==detailTotal(d,k))throw mismatch;
  // Keep the identifying fields and the amount contributing to the card visible first.
  const order=k==='assets'?[1,5,0,2,4,3,6]:[0,8,2,1,3,4,5,6,7];
  return {
    columns:order.map(i=>columns[i].replace('(KRW)','(원)').replace('원화 공급가액','공급가액 (원)')),
    rows:rows.map(row=>order.map(i=>row[i])),
  };
}
