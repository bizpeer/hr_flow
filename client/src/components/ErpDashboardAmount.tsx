import type {CSSProperties} from 'react';

export const dashboardUnit=(currency:string)=>currency==='KRW'?'원':currency;

// Keep the exact digits. Size large totals against the available card width.
export function DashboardAmount({value,currency='KRW'}:{value:string;currency?:string}) {
  const unit=dashboardUnit(currency);
  const width=value.replace(/[, .]/g,'').length*0.68+(value.match(/[, .]/g)?.length??0)*0.35+(unit==='원'?1:2);
  return <span className="erp-dashboard-amount" style={{'--amount-fit':(98/width)+'cqi'} as CSSProperties}>
    {value}<span className="erp-dashboard-unit">{unit==='원'?'':' '}{unit}</span>
  </span>;
}
