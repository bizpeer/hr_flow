import type {SupplierRow} from '../services/erpAccountService';

export const unpaidSuppliers=(rows:SupplierRow[])=>rows.filter(r=>r.balance>0);

// A settled supplier remains searchable. Cancellation is resolved across all
// dates on the server, including reversals outside the selected period.
export function supplierHistory(rows:SupplierRow[],from:string,to:string,partnerId:string){
  return rows.filter(r=>!partnerId||r.partnerId===partnerId)
    .flatMap(r=>r.history.filter(h=>h.type==='PAY'&&!h.cancelled&&h.date>=from&&(!to||h.date<=to))
      .map(h=>({id:h.id,date:h.date,partnerName:r.partnerName,currency:r.currency,paidMinor:h.paidMinor})))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.partnerName.localeCompare(b.partnerName,'ko')||a.id.localeCompare(b.id));
}
