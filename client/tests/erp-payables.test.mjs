import {test} from 'node:test';
import assert from 'node:assert/strict';
import {supplierHistory,unpaidSuppliers} from '../src/utils/erpPayables.ts';

const pay={id:'p',type:'PAY',date:'2026-11-12',paidMinor:700,cancelled:false};
const due={partnerId:'a',partnerName:'동일 상호',currency:'KRW',balance:1500,history:[pay,
  {...pay,id:'opening',type:'OPENING'}, {...pay,id:'refund',type:'RETURN'},
  {...pay,id:'void',cancelled:true}, {...pay,id:'cancel',type:'CANCEL',date:'2026-12-01'}]};
const settled={...due,partnerId:'b',balance:0,currency:'USD',history:[{...pay,id:'b1',date:'2026-11-13'}]};
const rows=[due,settled,{...due,partnerId:'c',balance:-10,history:[]}];

test('unpaid list excludes settled suppliers and refund credits',()=>{
  assert.deepEqual(unpaidSuppliers(rows),[due]);
});
test('history includes settled suppliers, keeps currencies separate and excludes reversals across date boundaries',()=>{
  assert.deepEqual(supplierHistory(rows,'','','').map(r=>[r.id,r.currency]),[['b1','USD'],['p','KRW']]);
  assert.deepEqual(supplierHistory(rows,'2026-11-12','2026-11-12','').map(r=>r.id),['p']);
  assert.deepEqual(supplierHistory(rows,'','','b').map(r=>r.id),['b1']);
  assert.deepEqual(supplierHistory(rows,'2026-11-13','','a'),[]);
});
