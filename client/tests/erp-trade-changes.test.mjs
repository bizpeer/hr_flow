import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupDecimal,tradeChanges} from '../src/utils/erpTradeChanges.ts';

test('group digits while preserving decimal input and trailing zeros',()=>{
  for(const [raw,shown] of [['',''],['1000.','1,000.'],['1500000.0020','1,500,000.0020'],['12','12']])assert.equal(groupDecimal(raw),shown);
});
const example={sale:false,currency:'KRW',scale:1,unit:'EA',quantity:[10000,10000],price:[10000000000,15000000000],net:[1000000,1500000],tax:[100000,150000],gross:[1100000,1650000],balance:[300000,850000]};
test('price edit hides temporary stock and groups matching changes',()=>{
  const rows=[{beforeQuantity:1,afterQuantity:2,beforeValue:1000000,afterValue:2500000},{beforeQuantity:2,afterQuantity:1,beforeValue:2500000,afterValue:1500000}];
  const result=tradeChanges(example,rows);
  assert.deepEqual(result[0],{labels:['단가','공급가액','재고금액'],before:'1,000,000원',after:'1,500,000원',delta:'+500,000원',direction:1});
  assert.equal(result.length,4);
  assert.equal(result[2].delta,'+550,000원');
  assert.equal(result[3].after,'850,000원');
  assert.doesNotMatch(JSON.stringify(result),/수량|2,500,000/);
});
test('a return separates remaining debt and refund and keeps component stocks distinct',()=>{
  const result=tradeChanges({...example,sale:true,balance:[200,-150],quantity:[20000,10000]},[
    {itemId:'a',name:'A',unit:'EA',warehouseName:'본사',beforeQuantity:1,afterQuantity:3,beforeValue:0,afterValue:0},
    {itemId:'b',name:'B',unit:'EA',warehouseName:'본사',beforeQuantity:3,afterQuantity:4,beforeValue:0,afterValue:0}
  ]);
  assert.deepEqual(result.slice(-4).map(r=>r.delta),['+2 EA','+1 EA','−200원','+150원']);
});
