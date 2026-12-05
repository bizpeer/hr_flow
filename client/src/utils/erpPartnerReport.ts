import type { Cell } from './erpWorkbook';

export type PartnerFilters = { from: string; to: string; partnerId: string; direction: string };
export type PartnerTrade = {
  id: string; date: string; order: number; rowNo: number; documentNo: string; original: string;
  partnerId: string; partnerCode: string; partnerName: string; direction: string; kind: string;
  code: string; name: string; warehouse: string; unit: string; quantity: number; price: number | null;
  currency: string; supply: number; tax: number; total: number; notes: string;
};
export type PartnerPage = { snapshot: string; rows: PartnerTrade[]; next: { date: string; id: string } | null };
export type PartnerResult = Pick<PartnerPage, 'snapshot' | 'rows'> & { filters: PartnerFilters };

export function groupTrades(rows: PartnerTrade[]) {
  const groups = new Map<string, { partnerCode:string; partnerName:string; direction:string; currency:string; unit:string;
    count:number; quantity:number; supply:number; tax:number; total:number; scale:number }>();
  for (const row of rows) {
    const key = JSON.stringify([row.partnerId, row.direction, row.currency, row.unit]);
    const { partnerCode, partnerName, direction, currency, unit } = row;
    const scale = ['KRW','JPY'].includes(currency) ? 1 : 100;
    const group = groups.get(key) ?? { partnerCode, partnerName, direction, currency, unit, scale,
      count:0, quantity:0, supply:0, tax:0, total:0 };
    group.count++;
    group.quantity += row.quantity;
    for (const field of ['supply','tax','total'] as const) group[field] += Math.round(row[field] * scale);
    if (![group.quantity, group.supply, group.tax, group.total].every(Number.isSafeInteger)) {
      throw new Error('합계가 계산 범위를 초과했습니다. 기간을 좁혀 주세요.');
    }
    groups.set(key, group);
  }
  return [...groups.values()].sort((a,b)=>a.partnerCode.localeCompare(b.partnerCode) || a.direction.localeCompare(b.direction))
    .map(g=>({...g, quantity:g.quantity/10000, supply:g.supply/g.scale, tax:g.tax/g.scale, total:g.total/g.scale}));
}

export function partnerSheets(result: PartnerResult, partnerLabel: string) {
  const {filters, rows} = result;
  const summary: Cell[][] = [['거래처코드','거래처명','구분','통화','단위','행 수','순수량','공급가액','부가세','합계']];
  for (const g of groupTrades(rows)) summary.push([g.partnerCode,g.partnerName,g.direction,g.currency,g.unit,g.count,g.quantity,g.supply,g.tax,g.total]);
  const detail: Cell[][] = [['거래일','거래처코드','거래처명','구분','처리','거래번호','원거래번호','창고','품목코드','품목명','단위','수량','통화','단가','공급가액','부가세','합계','비고']];
  for (const r of rows) detail.push([r.date,r.partnerCode,r.partnerName,r.direction,r.kind,r.documentNo,r.original,r.warehouse,
    r.code,r.name,r.unit,r.quantity/10000,r.currency,r.price,r.supply,r.tax,r.total,r.notes]);
  return [
    {name:'거래처별 합계',rows:summary},
    {name:'입출고 상세',rows:detail},
    {name:'조회 기준',rows:[['항목','내용'],['조회 기간',filters.from+' ~ '+filters.to],['거래처',partnerLabel],
      ['구분',filters.direction || '전체'],['상세 행 수',rows.length],['집계','거래일 기준 순액입니다. 반품·취소는 해당 처리일에 부호를 반대로 반영합니다.'],
      ['범위','기초재고·창고 이동·재고 조정은 제외합니다. 세트는 판매 품목만 표시합니다. 거래처명과 코드는 현재 등록 기준입니다.']]}
  ];
}
