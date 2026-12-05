// The KRW ledger rounds each line before adding VAT. Keep four decimal places
// for both inputs until the supply amount has been calculated.
function scaled(raw: string) {
  const value = raw.trim();
  if (value.length > 40 || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,4}0*)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.replaceAll(',', '').split('.');
  return BigInt(whole + fraction.padEnd(4, '0').slice(0, 4));
}

export function quickLineAmounts(quantity: string, price: string, taxable: boolean, inclusive: boolean) {
  const q = scaled(quantity), p = scaled(price);
  const qty = q === null ? 0 : Number(q) / 10000;
  if (!q || p === null) return { qty, supply: 0, tax: 0, total: 0, valid: false };
  const product = q * p;
  const base = (product + 50000000n) / 100000000n;
  const supply = taxable && inclusive ? (product + 55000000n) / 110000000n : base;
  const tax = !taxable ? 0n : inclusive ? base - supply : (supply + 5n) / 10n;
  const valid = q <= 1000000000000n && p <= 10000000000000n && supply + tax <= 9000000000000n;
  return { qty, supply: Number(supply), tax: Number(tax), total: Number(supply + tax), valid };
}
