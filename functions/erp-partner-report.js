const { FieldPath } = require('firebase-admin/firestore');
const { fail } = require('./security-context');
const { erpMaster: master } = require('./erp-service');
const M = require('./erp-ledger-model');

const PAGE = 400;
const trade = row => row.type === 'MOVEMENTS' && ['입고', '출고'].includes(row.direction);
const correction = row => row.type === 'CORRECTION' && ['CANCEL', 'SALES_RETURN', 'PURCHASE_RETURN'].includes(row.operationType);

// Commercial quantities include sold sets and borrowed goods. Inventory deltas
// would count components instead and can be zero for the actual sales line.
function amounts(row, sources, depth = 0) {
  if (trade(row)) return { direction: row.direction, quantity: row.quantityScaled, supply: row.supply, tax: row.tax, total: row.total };
  if (!correction(row)) return null;
  const source = sources.get(row.sourceId);
  if (!source || depth >= 4 || source.partnerId !== row.partnerId || source.itemId !== row.itemId) {
    fail('failed-precondition', '취소·반품 원거래 연결을 확인해 주세요.');
  }
  const original = amounts(source, sources, depth + 1);
  if (!original) return null;
  const { direction } = original;
  if (row.operationType === 'CANCEL') return { direction, quantity: -original.quantity,
    supply: -original.supply, tax: -original.tax, total: -original.total };
  return { direction, quantity: -row.returnQuantityScaled, supply: -row.refundSupply, tax: -row.refundTax, total: -row.refundTotal };
}

async function partnerReport(tx, parent, input, meta) {
  const f = M.exactObject(input.filters, ['from', 'to', 'partnerId', 'direction']);
  const filters = { from: M.date(f.from), to: M.date(f.to), partnerId: f.partnerId ? master.identifier(f.partnerId) : '', direction: f.direction ?? '' };
  if (filters.from > filters.to || !['', '입고', '출고'].includes(filters.direction)) fail('invalid-argument', '조회 기간과 입출고 구분을 확인해 주세요.');
  const collection = parent.collection('erpMovements');
  const snapshot = M.hash([collection.path, meta, filters]);
  if ((input.action === 'export' || input.cursor || input.snapshot !== undefined) && input.snapshot !== snapshot) {
    fail('failed-precondition', '조회 조건이나 원장이 변경되었습니다. 다시 조회해 주세요.');
  }
  let query = collection.where('date', '>=', filters.from).where('date', '<=', filters.to)
    .orderBy('date').orderBy(FieldPath.documentId());
  if (input.cursor) {
    M.exactObject(input.cursor, ['date', 'id']);
    query = query.startAfter(M.date(input.cursor.date), master.identifier(input.cursor.id));
  }
  function checked(doc) {
    if (!doc.exists) fail('failed-precondition', '거래처 또는 원거래를 찾을 수 없습니다. 조회 조건을 확인해 주세요.');
    const row = doc.data();
    master.verifyTenant(row, meta.companyId);
    return { ...row, id: doc.id };
  }
  const docs = await tx.get(query.limit(PAGE + 1));
  const page = docs.docs.slice(0, PAGE).map(checked);
  const selected = page.filter(row => row.partnerId && !row.bundleParentId && (trade(row) || correction(row))
    && (!filters.partnerId || row.partnerId === filters.partnerId));
  const sources = new Map(page.map(row => [row.id, row]));
  let pending = selected;
  for (let depth = 0; depth < 4; depth++) {
    const ids = [...new Set(pending.filter(correction).map(row => master.identifier(row.sourceId)).filter(id => !sources.has(id)))];
    if (!ids.length) break;
    pending = (await tx.getAll(...ids.map(id => collection.doc(id)))).map(checked);
    for (const row of pending) sources.set(row.id, row);
  }
  const ids = [...new Set(selected.map(row => master.identifier(row.partnerId)).concat(filters.partnerId || []))];
  const partners = new Map();
  if (ids.length) {
    for (const doc of await tx.getAll(...ids.map(id => parent.collection('erpPartners').doc(id)))) {
      partners.set(doc.id, checked(doc));
    }
  }
  const rows = [];
  for (const row of selected) {
    const values = amounts(row, sources);
    if (!values || (filters.direction && filters.direction !== values.direction)) continue;
    if (![values.quantity, values.supply, values.tax, values.total].every(Number.isFinite)) fail('failed-precondition', '거래 수량과 금액을 확인해 주세요.');
    const partner = partners.get(row.partnerId);
    rows.push({ id: row.id, date: row.date, order: row.order, rowNo: row.rowNo, documentNo: row.documentNo,
      original: row.sourceDocumentNo || '', partnerId: row.partnerId, partnerCode: partner.code, partnerName: partner.name,
      kind: row.direction, ...values, code: row.code, name: row.name, unit: row.unit, warehouse: row.warehouseName || '',
      price: row.priceScaled == null ? null : row.priceScaled / 10000, currency: row.currency || 'KRW',
      notes: row.reason || row.notes || '' });
  }
  const last = page.at(-1);
  return { snapshot, rows, next: docs.size > PAGE ? { date: last.date, id: last.id } : null };
}
module.exports = { partnerReport };
