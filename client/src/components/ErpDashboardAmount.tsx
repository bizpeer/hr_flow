import type {CSSProperties} from 'react';

export function DashboardUnit({currency}:{currency:string}) {
  return currency==='KRW'?'원':currency;
}

// Keep the exact digits. Size large totals against the available card width.
export function DashboardAmount({value,currency='KRW'}:{value:string;currency?:string}) {
  const won=currency==='KRW';
  const width=value.replace(/[, .]/g,'').length*0.68+(value.match(/[, .]/g)?.length??0)*0.35+(won?1:2);
  return <span className="erp-dashboard-amount" style={{'--amount-fit':(98/width)+'cqi'} as CSSProperties}>
    {value}<span className="erp-dashboard-unit">{won?'':' '}<DashboardUnit currency={currency}/></span>
  </span>;
}
