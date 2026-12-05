import type { SettlementReport } from '../services/erpAccountService';
import { collectionMinor } from './erpCollectionDraft.ts';

export type Debt = SettlementReport['summaries'][number];
export const outstanding = (report: SettlementReport) =>
  report.summaries.filter(row => row.balance > 0).sort((a,b) =>
    a.currency.localeCompare(b.currency) || b.balance-a.balance || a.partnerName.localeCompare(b.partnerName,'ko'));

export function deposits(report: SettlementReport) {
  return report.receipts.filter(r => !r.cancelled && !r.immediatePayment)
    .map(r => ({ ...r, day: r.receivedDate || r.date }))
    .sort((a,b) => b.day.localeCompare(a.day) || a.partnerName.localeCompare(b.partnerName,'ko'));
}

export function allocateDeposit(report: SettlementReport, debt: Debt, amount: string) {
  let remaining = collectionMinor(amount, debt.currency);
  if (remaining > debt.balance) throw new Error('입금액이 미수잔액을 초과합니다.');
  const scale = ['KRW','JPY'].includes(debt.currency) ? 1 : 100;
  const lines = report.documents.filter(d => d.partnerId === debt.partnerId && d.currency === debt.currency && d.balance > 0)
    .sort((a,b) => (a.dueDate || a.date).localeCompare(b.dueDate || b.date) || a.id.localeCompare(b.id))
    .flatMap(d => {
      const value = Math.min(remaining,d.balance);
      remaining -= value;
      return value ? [{documentId:d.id,amount:String(value/scale)}] : [];
    });
  if (remaining || lines.length > 50) throw new Error('미수금·수금 → 입금 정정·명세서 출력에서 문서별 배분을 확인해 주세요.');
  return lines;
}
