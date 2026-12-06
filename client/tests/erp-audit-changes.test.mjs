import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditChanges} from '../src/utils/erpAuditChanges.ts';
import {groupDecimal} from '../src/utils/erpTradeChanges.ts';

test('approval only shows the changed price with signed grouped delta',()=>{
  const item={name:'A',purchasePrice:1500000,revision:1,updatedBy:'a'};
  assert.deepEqual(auditChanges([{before:item,after:{...item,purchasePrice:1000000,revision:2,updatedBy:'b'}}]),
    [{label:'A · 매입단가',before:'1,500,000원',after:'1,000,000원',delta:'-500,000원'}]);
  assert.equal(groupDecimal('-1234567.80'),'-1,234,567.80');
});
test('legacy history combines intermediate stock changes without inventing prior sales',()=>{
  const row={name:'A',warehouseName:'본사',beforeQuantity:1,afterQuantity:2,beforeValue:1000000,afterValue:2500000};
  const rows=auditChanges([{before:null,after:row},{before:null,after:{...row,beforeQuantity:2,afterQuantity:1,beforeValue:2500000,afterValue:1500000,effect:{salesKRW:-1200}}}]);
  assert.deepEqual(rows.map(r=>[r.before,r.after,r.delta]),[['1,000,000원','1,500,000원','+500,000원'],['—','—','-1,200원']]);
});
