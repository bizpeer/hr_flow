import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocateDeposit,deposits,outstanding} from '../src/utils/erpReceivables.ts';
const debt={partnerId:'buyer',partnerName:'buyer',currency:'KRW',balance:150};
test('only positive net balances are collectible, independently by currency',()=>{
  assert.deepEqual(outstanding({summaries:[debt,{...debt,balance:0},{...debt,currency:'USD',balance:-5}]}),[debt]);
});
test('history retains settled accounts, uses actual deposit day and excludes cancellations and immediate payments',()=>{
  const r={partnerName:'buyer',date:'2026-12-03',receivedDate:'2026-11-30'};
  assert.deepEqual(deposits({receipts:[r,{...r,cancelled:true},{...r,immediatePayment:true}]}),[{...r,day:r.receivedDate}]);
});
test('automatic allocation respects partner, currency, due order and overpayment guard',()=>{
  const d={...debt,date:'2026-12-01',balance:100};
  const report={documents:[{...d,id:'later',dueDate:'2026-12-03'},{...d,id:'first'},{...d,id:'a',partnerId:'other'},{...d,id:'b',currency:'USD'}]};
  assert.deepEqual(allocateDeposit(report,debt,'130'),[{documentId:'first',amount:'100'},{documentId:'later',amount:'30'}]);
  assert.throws(()=>allocateDeposit(report,debt,'151'));
  assert.throws(()=>allocateDeposit(report,debt,'1.1'));
  assert.deepEqual(allocateDeposit({documents:[{...d,id:'usd',currency:'USD'}]},{...debt,currency:'USD'},'0.25'),[{documentId:'usd',amount:'0.25'}]);
});
