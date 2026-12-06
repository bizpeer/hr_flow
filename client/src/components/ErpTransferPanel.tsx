import { useEffect, useRef, useState } from 'react';
import {erpChoices} from '../services/erpAccountService';
import {Link} from 'react-router-dom';
import {erpPath} from '../utils/erpNavigation';
import {ErpHeldTransfer} from './ErpHeldTransfer';
import type { ErpRecord } from '../services/erpService';
import { erpLedgerService } from '../services/erpLedgerService';
import type { Correction, ReportMeta, TransferInput, TransferStock } from '../services/erpLedgerService';
import { getErrorMessage } from '../utils/errors';

const number = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const nextDay = (value: string) => { const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + 1); return date.toISOString().slice(0, 10); };
function scaled(value: string): number | null {
  if (!value.trim()) return 0;
  if (!/^\d+(\.\d{1,4})?$/.test(value.trim())) return null;
  const result = Math.round(Number(value) * 10000);
  return Number.isSafeInteger(result) && result <= 1e12 ? result : null;
}

export function ErpTransferPanel({ companyId,canManage }: { companyId: string;canManage:boolean }) {
  const [held,setHeld]=useState(false);
  const [warehouses, setWarehouses] = useState<ErpRecord[]>([]), [inactive,setInactive]=useState<string[]>([]);
  const [meta, setMeta] = useState<ReportMeta | null>(null), [warehouseId, setWarehouseId] = useState(''), [destinations, setDestinations] = useState<string[]>([]);
  const [date, setDate] = useState(today), [reason, setReason] = useState('');
  const [stocks, setStocks] = useState<TransferStock[]>([]), [refresh, setRefresh] = useState(0), [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState(''), [selected, setSelected] = useState<string[]>([]);
  const [stockError, setStockError] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Correction | null>(null), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const live = useRef(true), lock = useRef(false), attempt = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => {
    live.current = true;
    let cancelled = false;
    void erpChoices(companyId,'warehouses').then(rows=>{
      if(cancelled)return;
      setWarehouses(rows.filter(r=>r.active));setInactive(rows.filter(r=>!r.active).map(r=>r.name));
    }).catch(e=>{if(!cancelled)setError(getErrorMessage(e));});
    void erpLedgerService.meta(companyId).then(state=>{
      if (cancelled) return;
      setMeta(state);
      const earliest = state.basisDate ? nextDay(state.basisDate) : today();
      setDate([today(), earliest, state.lastDate || ''].sort().at(-1)!);
    }).catch(failure => { if (!cancelled) setError(getErrorMessage(failure)); });
    return () => { cancelled = true; live.current = false; };
  }, [companyId]);
  function changed() { setPreview(null); setConfirmed(false); setNotice(''); attempt.current = null; }
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (failure) { if (live.current) setError(getErrorMessage(failure)); }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }
  function resetStock() {
    setStocks([]); setLoaded(false); setStockError(''); setError('');
    setQuery(''); setSelected([]); setQuantities({}); changed();
    setRefresh(n => n + 1);
  }
  useEffect(() => {
    if (!warehouseId || held || !meta?.basisDate) return;
    let cancelled = false;
    async function fetchStock() {
      let cursor: string | undefined;
      do {
        const page = await erpLedgerService.transferStock(companyId, warehouseId, cursor);
        if (cancelled) return;
        setStocks(current => [...current, ...page.records]);
        cursor = page.nextCursor || undefined;
      } while (cursor);
      setLoaded(true);
    }
    void fetchStock().catch(e => { if (!cancelled) setStockError(getErrorMessage(e)); });
    return () => { cancelled = true; };
  }, [companyId, warehouseId, held, meta?.basisDate, refresh]);

  const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s/g, '');
  const term = normalize(query);
  const available = stocks.filter(row => row.active && row.quantity > 0);
  const matches = available.filter(row => normalize(row.code).includes(term) || normalize(row.name).includes(term));
  const picked = available.filter(row => selected.includes(row.itemId));
  function removeItem(id: string) {
    setSelected(ids => ids.filter(value => value !== id));
    setQuantities(values => Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith(id + ':'))));
    changed();
  }
  const targets = destinations.map(id => warehouses.find(row => row.id === id)!).filter(Boolean);
  const allocations: TransferInput['allocations'] = [];
  const rowStates = new Map<string, { total: number; invalid: boolean; exceeds: boolean }>();
  for (const stock of picked) {
    let total = 0, invalid = false;
    for (const target of targets) {
      const value = quantities[`${stock.itemId}:${target.id}`] || '', quantity = scaled(value);
      if (quantity === null) invalid = true;
      else if (quantity > 0) { total += quantity; allocations.push({ itemId: stock.itemId, warehouseId: target.id, quantity: value.trim() }); }
    }
    rowStates.set(stock.id, { total, invalid, exceeds: total > Math.round(stock.quantity * 10000) });
  }
  const invalid = [...rowStates.values()].some(row => row.invalid || row.exceeds);
  const committed = preview?.status === 'COMMITTED';
  const minimumDate = meta?.basisDate ? [nextDay(meta.basisDate), meta.lastDate || ''].sort().at(-1)! : '2000-01-01';
  async function validate() {
    const input: TransferInput = { type: 'TRANSFER', date, reason, warehouseId, allocations };
    const key = JSON.stringify(input);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    const result = await erpLedgerService.preview(companyId, attempt.current.id, input);
    if (!live.current) return;
    setPreview(result.correction); setConfirmed(false);
    // A successful preview can be refreshed after a stale-state failure; transport retries retain the ID.
    attempt.current = null; setNotice('출발·도착 창고의 수량과 금액을 확인한 뒤 확정해 주세요.');
  }
  return <section className="wf-panel erp-transfer" aria-label="창고 간 재고 이동">
    <h2 className="wf-section-title">창고 간 재고 이동</h2>
    <div className="erp-actions"><Link className="wf-btn wf-btn-primary" to={erpPath('warehouses')}>창고 등록·관리</Link>
      {canManage&&<Link className="wf-btn" to={erpPath('custody')}>보관·차용 내역</Link>}</div>
    <p>등록 창고 {warehouses.length+inactive.length}곳 · 사용 중 {warehouses.length}곳{inactive.length?' · 사용 중지 '+inactive.join(', '):''}</p>
    {canManage&&<label className="wf-field">이동 구분<select className="wf-input" disabled={busy||committed} value={held?'held':'stock'} onChange={e=>{setHeld(e.target.value==='held');resetStock();}}>
      <option value="stock">회사 재고 창고 이동</option><option value="held">보관·차용창고로 이동 (판매 출고 선택)</option></select></label>}
    {!held&&<p className="wf-muted">출발 창고의 재고를 여러 창고로 나눕니다. 회사 전체 수량·재고금액은 유지되며 매출은 발생하지 않습니다.</p>}
    {!meta?.basisDate && <p className="erp-notice">기초재고가 확정되면 창고 이동을 시작할 수 있습니다.</p>}
    <fieldset className="erp-form-fields" disabled={busy || committed}>
      <label className="wf-field"><span>출발 창고</span><select className="wf-input" value={warehouseId} onChange={e => { setWarehouseId(e.target.value); setDestinations([]); resetStock(); }}><option value="">창고 선택</option>{warehouses.map(row => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</select></label>
      <label className="wf-field"><span>이동일</span><input className="wf-input" type="date" min={minimumDate} max="2099-12-31" value={date} onChange={e => { setDate(e.target.value); changed(); }} /></label>
      {!held&&<><div className="wf-field erp-form-wide"><span id="erp-transfer-destinations">도착 창고 (최대 5곳)</span><div className="erp-transfer-destinations" role="group" aria-labelledby="erp-transfer-destinations">{warehouses.filter(row => row.id !== warehouseId).map(row => <label key={row.id} className="erp-active-field"><input type="checkbox" checked={destinations.includes(row.id)} disabled={!warehouseId || !destinations.includes(row.id) && destinations.length >= 5} onChange={e => { setDestinations(current => e.target.checked ? [...current, row.id] : current.filter(id => id !== row.id)); setQuantities(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.endsWith(`:${row.id}`)))); changed(); }} />{row.name}</label>)}</div></div>
      {warehouses.length < 2 && <p className="erp-notice erp-form-wide">이동하려면 사용 중인 창고가 두 곳 이상 필요합니다. 창고 등록·관리에서 창고를 추가하거나 활성화해 주세요.</p>}</>}
    </fieldset>
    {error && <p role="alert" className="erp-error">{error}</p>}{notice && <p role="status" className="erp-success">{notice}</p>}
    {held&&warehouseId&&<ErpHeldTransfer key={warehouseId+date} companyId={companyId} warehouseId={warehouseId} date={date} busy={busy} setBusy={setBusy}/>}
    {!held && !committed && <div className="erp-transfer-picker">
      <div className="erp-actions">
        <h3 className="wf-section-title">이동 품목 선택</h3>
        <button className="wf-btn" disabled={busy || !warehouseId || !meta?.basisDate} onClick={resetStock}>재고 새로고침 (입력 초기화)</button>
      </div>
      <label className="wf-field">이동 품목 검색
        <input type="search" className="wf-input" placeholder="품목명 또는 품목 코드 일부 입력" disabled={busy || !warehouseId} value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      {stockError && <p role="alert" className="erp-error">{stockError} 재고를 새로고침해 주세요.</p>}
      <div role="status" className="wf-muted">
        {!warehouseId ? '출발 창고를 선택하면 이동 가능한 품목이 표시됩니다.' :
          !loaded ? (stockError || !meta?.basisDate ? '' : '출발 창고 재고를 불러오는 중입니다…') :
          !available.length ? '출발 창고에 이동 가능한 재고가 없습니다. 수량이 있는 사용 중 품목만 표시됩니다.' :
          !matches.length ? '일치하는 품목이 없습니다.' : '검색 결과 ' + matches.length + '개 · 이동할 품목을 추가하세요.'}
      </div>
      {!!matches.length && <div className="erp-transfer-results" role="group" aria-label="이동 가능한 품목">
        {matches.map(row => <button key={row.id} className="wf-btn" disabled={busy || selected.includes(row.itemId)}
          onClick={() => { setSelected(ids => [...ids, row.itemId]); changed(); }}>
          <span>{row.code} · {row.name}</span><span>현재고 {number(row.quantity)} {row.unit} · {selected.includes(row.itemId) ? '선택됨' : '+ 추가'}</span>
        </button>)}
      </div>}
      <h3 className="wf-section-title">이동 수량 입력 · 선택 {picked.length}개</h3>
      {!targets.length && <p className="erp-notice">도착 창고를 선택해 주세요. 여러 곳을 선택하면 창고별로 수량을 나눌 수 있습니다.</p>}
      {!picked.length && <label className="wf-field">이동 수량<input className="wf-input" disabled placeholder="위 목록에서 이동할 품목을 선택해 주세요" /></label>}
      {picked.map(stock => {
        const state = rowStates.get(stock.id)!;
        return <div className="erp-transfer-line" key={stock.id}>
          <strong>{stock.code} · {stock.name}<small className="erp-cell-note">현재고 {number(stock.quantity)} {stock.unit}</small></strong>
          {!targets.length && <input className="wf-input" aria-label="이동 수량" disabled placeholder="도착 창고 선택 후 입력" />}
          {targets.map(target => {
            const key = stock.itemId + ':' + target.id;
            return <label key={target.id} className="wf-field">{target.name} 이동수량
              <input className="wf-input erp-transfer-quantity" aria-label={stock.code + ' ' + target.name + ' 이동수량'}
                aria-invalid={state.invalid || state.exceeds} inputMode="decimal" placeholder="0" value={quantities[key] || ''} disabled={busy}
                onChange={e => { const value = e.target.value; setQuantities(current => ({ ...current, [key]: value })); changed(); }} />
            </label>;
          })}
          <span className={state.invalid || state.exceeds ? 'erp-error' : ''}>
            {state.invalid ? '수량 형식 확인' : '이동 ' + number(state.total / 10000) + ' · 출발 잔여 ' + number((Math.round(stock.quantity * 10000) - state.total) / 10000) + ' ' + stock.unit}
            {state.exceeds && <small className="erp-cell-note">현재고 초과</small>}
          </span>
          <button className="wf-btn" aria-label={stock.code + ' 선택 취소'} disabled={busy} onClick={() => removeItem(stock.itemId)}>선택 취소</button>
        </div>;
      })}
      <small className="wf-muted">수량은 소수점 네 자리까지 입력할 수 있습니다. 빈칸과 0은 이동하지 않습니다.</small>
      <label className="wf-field"><span>이동 사유</span><input className="wf-input" required minLength={3} maxLength={500} disabled={busy} value={reason} onChange={e => { setReason(e.target.value); changed(); }} placeholder="3자 이상 입력하세요. 예) 연구소 재고 보충" /></label>
      <div className="erp-actions">
        <button className="wf-btn wf-btn-primary" disabled={busy || !loaded || invalid || !allocations.length || allocations.length > 75 || reason.trim().length < 3 || !date} onClick={() => void run(validate)}>{busy ? '처리 중…' : '창고 이동 미리보기'}</button>
        <span className={invalid || allocations.length > 75 ? 'erp-error' : 'wf-muted'} role="status">{invalid ? '수량 형식과 현재고 초과 항목을 확인해 주세요.' : '이동할 품목·창고 조합 ' + allocations.length + '개 / 최대 75개'}</span>
      </div>
    </div>}
    {preview && <div className="erp-correction-preview"><h3 className="wf-section-title">이동 전후 재고 · {preview.rows.length / 2}개 배분</h3>
      <div className="erp-table-scroll" tabIndex={0} role="region" aria-label="창고 이동 미리보기"><table className="erp-table"><thead><tr><th>품목·창고</th><th>처리·상대 창고</th><th>수량 전 → 후</th><th>재고금액 전 → 후 (원)</th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.rowNo}><td>{row.name}<small className="erp-cell-note">{row.code} · {row.warehouseName}</small></td><td>{row.direction}<small className="erp-cell-note">{row.transferWarehouseName}</small></td><td>{number(row.beforeQuantity)} → {number(row.afterQuantity)} {row.unit}</td><td>{number(row.beforeValue)} → {number(row.afterValue)}</td></tr>)}</tbody></table></div>
      {committed ? <><p role="status" className="erp-success">창고 이동 완료. 입출고 총괄·원장에서 이동 내역을 조회하거나 문서 전체를 취소할 수 있습니다. 후속 거래가 있으면 취소가 제한됩니다.</p><button className="wf-btn" disabled={busy} onClick={resetStock}>새 창고 이동</button></> : <><label className="erp-active-field"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />출발·도착 창고와 전체 이동 수량·금액을 확인했습니다.</label><button className="wf-btn wf-btn-primary" disabled={busy || !confirmed} onClick={() => void run(async () => { const result = await erpLedgerService.commit(companyId, preview); if (live.current) { setPreview(result.correction); setConfirmed(false); setNotice('모든 배분이 함께 반영되었습니다.'); } })}>창고 이동 확정</button></>}
    </div>}
  </section>;
}
