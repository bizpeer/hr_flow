const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPayrollWorkflow } = require('../payroll-workflow');
const { parsePayrollSourceFile } = require('../payroll-import-files');
const { LEDGER_HEADER_FIELDS } = require('../payroll-import-schema.mjs');

function cloneValue(value) {
  if (!value || typeof value !== 'object') return value;
  if (typeof value.toMillis === 'function') return value;
  if (Array.isArray(value)) return value.map(cloneValue);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cloneValue(v)]));
}

function mockDb(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, cloneValue(v)]));
  const docSnap = (path, data) => ({
    id: path.split('/').at(-1),
    exists: data !== undefined,
    data: () => (data === undefined ? undefined : cloneValue(data)),
    ref: makeDocRef(path),
  });
  function makeDocRef(path) {
    return {
      id: path.split('/').at(-1),
      path,
      async get() { return docSnap(path, store.get(path)); },
      async set(val) { store.set(path, cloneValue(val)); },
      async create(val) { if (store.has(path)) throw new Error('exists'); store.set(path, cloneValue(val)); },
      async update(patch) { store.set(path, { ...store.get(path), ...cloneValue(patch) }); },
      collection(sub) { return makeCollectionRef(`${path}/${sub}`); },
    };
  }
  function makeCollectionRef(prefix, filters = [], lim = Infinity) {
    return {
      doc(id) { return makeDocRef(`${prefix}/${id}`); },
      where(field, op, val) { return makeCollectionRef(prefix, [...filters, [field, op, val]], lim); },
      limit(n) { return makeCollectionRef(prefix, filters, n); },
      async get() {
        const docs = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(prefix + '/')) continue;
          const rest = k.slice(prefix.length + 1);
          if (rest.includes('/')) continue;
          if (filters.every(([f, op, val]) => op === '==' && v[f] === val)) {
            docs.push(docSnap(k, v));
            if (docs.length >= lim) break;
          }
        }
        return { docs, size: docs.length };
      },
    };
  }
  return {
    store,
    collection: name => makeCollectionRef(name),
    doc: path => makeDocRef(path),
    async runTransaction(fn) {
      const tx = {
        get: ref => ref.get(),
        create: (ref, data) => { store.set(ref.path, cloneValue(data)); },
        set: (ref, data) => { store.set(ref.path, cloneValue(data)); },
        delete: ref => { store.delete(ref.path); },
        update: (ref, patch) => { store.set(ref.path, { ...store.get(ref.path), ...cloneValue(patch) }); },
      };
      return fn(tx);
    },
  };
}

function mockBucket() {
  const objects = new Map();
  let gen = 0;
  return {
    objects,
    file(path) {
      return {
        async save(bytes, config) {
          objects.set(path, { bytes: Buffer.from(bytes), metadata: { ...config.metadata, generation: String(++gen), size: String(bytes.length) } });
        },
        async getMetadata() { return [objects.get(path).metadata]; },
        async delete() { objects.delete(path); },
      };
    },
  };
}

function csvSource(rows, name = '2026년_11월_급여대장.csv') {
  const headers = LEDGER_HEADER_FIELDS.map(f => f.header);
  const text = '\uFEFF' + [headers, ...rows].map(r => r.map(v => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n') + '\r\n';
  return { name, mimeType: 'text/csv', base64: Buffer.from(text, 'utf8').toString('base64') };
}

test('17-column ledger import matches company profiles, disambiguates homonyms by division/team/joinDate, and isolates tenants', async () => {
  const now = () => new Date('2026-12-01T08:00:00.000Z');
  const future = { toMillis: () => Date.parse('2027-12-01T00:00:00.000Z') };
  const db = mockDb({
    'companies/sgn': { nameKo: '에스지앤플래닛', status: 'ACTIVE', accessUntil: future },
    'companies/other': { nameKo: '타사', status: 'ACTIVE', accessUntil: future },
    'divisions/d-board': { companyId: 'sgn', name: '이사회' },
    'divisions/d-logi': { companyId: 'sgn', name: '물류팀' },
    'teams/t-strat': { companyId: 'sgn', name: '전략' },
    'teams/t-buy': { companyId: 'sgn', name: '구매' },
    'UserProfile/admin-1': { companyId: 'sgn', role: 'ADMIN', status: 'ACTIVE', name: '박종석', divisionId: 'd-board', teamId: 't-strat', joinDate: '2026-11-12', position: '대표이사' },
    'UserProfile/emp-2': { companyId: 'sgn', role: 'MEMBER', status: 'ACTIVE', name: '박종석', divisionId: 'd-logi', teamId: 't-buy', joinDate: '', position: '매니저' },
    'UserProfile/emp-3': { companyId: 'sgn', role: 'MEMBER', status: 'ACTIVE', name: '성재원', divisionId: 'd-board', teamId: 't-strat', joinDate: '2026-11-12', position: '이사' },
    'UserProfile/foreign-1': { companyId: 'other', role: 'MEMBER', status: 'ACTIVE', name: '외부직원', divisionId: '', teamId: '', joinDate: '2026-01-01' },
  });
  const bucket = mockBucket();
  const user = { uid: 'admin-1', companyId: 'sgn', role: 'ADMIN', name: '박종석', company: { nameKo: '에스지앤플래닛' } };
  const workflow = createPayrollWorkflow({ db, bucket, now, parseSourceFile: parsePayrollSourceFile }, {
    current: async () => user,
    verifySession: async () => {},
    recordSummary: rec => ({ id: rec.id, companyId: rec.companyId, year: rec.year, month: rec.month, revision: rec.revision, totalGross: rec.totalGross, totalNet: rec.totalNet }),
    payrollRecordId: (c, y, m) => `payroll-${c}-${y}-${m}`,
    identifier: v => v,
    inputShape: () => {},
    yearInput: v => v,
    monthInput: v => v,
  });
  const req = data => ({ auth: { uid: 'admin-1', token: { auth_time: Math.floor(now().getTime() / 1000) } }, data });

  // 1. Homonyms (박종석 x2) + regular employee + trailing 합계 row match accurately
  const { draft } = await workflow(req({
    action: 'importSource', year: 2026, month: 11, reason: '11월 급여대장 엑셀 정정 업로드',
    source: csvSource([
      ['박종석', '이사회', '전략', '2026-11-12', '정규직 (근로소득)', '3000000', '500000', '200000', '3700000', '142500', '107850', '0', '14170', '131000', '13100', '408620', '3291380'],
      ['박종석', '물류팀', '구매', '', '정규직 (근로소득)', '2000000', '0', '200000', '2200000', '95000', '71900', '18000', '9440', '19520', '1950', '215810', '1984190'],
      ['성재원', '이사회', '전략', '2026-11-12', '비정규 (사업소득 3.3%)', '3300000', '', '', '', '', '', '', '', '99000', '9900', '', ''],
      ['합계 (3명)', '', '', '', '', '8300000', '500000', '400000', '9200000', '237500', '179750', '18000', '23610', '249520', '24950', '733330', '8466670'],
    ]),
  }), user);

  assert.equal(draft.rows.length, 3);
  const p1 = draft.rows.find(r => r.userId === 'admin-1');
  const p2 = draft.rows.find(r => r.userId === 'emp-2');
  const s3 = draft.rows.find(r => r.userId === 'emp-3');
  assert.ok(p1 && p2 && s3);
  assert.equal(p1.amounts.monthlyGross, 3700000);
  assert.equal(p1.position, '대표이사');
  assert.equal(p2.amounts.monthlyGross, 2200000);
  assert.equal(p2.position, '매니저');
  assert.equal(s3.amounts.monthlyGross, 3300000);
  assert.equal(s3.amounts.netPay, 3191100);

  // Approve draft cleanly
  const approved = await workflow(req({ action: 'approveDraft', id: draft.id, expectedDraftVersion: 1 }), user);
  assert.equal(approved.revision, 1);

  // 2. Foreign company employee cannot be matched
  await assert.rejects(workflow(req({
    action: 'importSource', year: 2026, month: 10, reason: '타사 직원 차단 확인',
    source: csvSource([['외부직원', '', '', '2026-01-01', '정규직', '2000000', '0', '0', '2000000', '0', '0', '0', '0', '0', '0', '0', '2000000']]),
  }), user), error => error.code === 'invalid-argument' && error.message.includes('외부직원'));

  // 3. Ambiguous homonym without division/team/joinDate fails closed
  await assert.rejects(workflow(req({
    action: 'importSource', year: 2026, month: 10, reason: '동명이인 모호성 차단',
    source: csvSource([['박종석', '', '', '', '정규직', '2000000', '0', '0', '2000000', '0', '0', '0', '0', '0', '0', '0', '2000000']]),
  }), user), error => error.code === 'invalid-argument' && error.message.includes('동명이인'));
});
