import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickLineAmounts } from '../src/utils/erpQuickMovement.ts';

test('quick shipment totals match KRW line rounding, including fractional quantities and grouped prices', () => {
  assert.deepEqual(quickLineAmounts('2', '30,000', true, false),
    { qty: 2, supply: 60000, tax: 6000, total: 66000, valid: true });
  assert.equal(quickLineAmounts('2', '33,000', true, true).supply, 60000);
  assert.equal(quickLineAmounts('0.5', '9', true, false).total, 6);
  assert.equal(quickLineAmounts('1', '4.9500', true, true).supply, 5);
  assert.equal(quickLineAmounts('1', '1000', false, true).tax, 0);
  assert.equal(quickLineAmounts('1', '0', true, false).valid, true);
});

test('quick movement rejects missing, malformed and out-of-range numbers before posting', () => {
  for (const price of ['', '-1', '1,00', '1e3', '0.00001', '999999999999999']) {
    assert.equal(quickLineAmounts('1', price, true, false).valid, false);
  }
  assert.equal(quickLineAmounts('0', '1', true, false).valid, false);
});
