import {ErpDecimalInput} from './ErpDecimalInput';
import {ErpPartnerPicker} from './ErpPartnerPicker';
import {erpMoney as purchaseMoney} from '../services/erpAccountService';
import { quickLineAmounts } from '../utils/erpQuickMovement';
import { erpAccessOf, erpCanAdmin } from '../utils/erpAccess';
import { ErpBundleEstimate } from './ErpBundleEstimate';
import { ErpItemPicker } from './ErpItemPicker';
import { useAuthStore } from '../store/authStore';
import { ErpPaymentOptions, ErpPaymentSummary } from './ErpPaymentControls';
import type { PaymentOptions } from '../services/erpAccountService';
import { useEffect, useRef, useState } from 'react';
import { erpService } from '../services/erpService';
import type { ErpCursor, ErpRecord, InventoryResult, PurchaseHistory } from '../services/erpService';
import { erpImportService as api } from '../services/erpImportService';
import type { ErpImport, ManualLine, ManualMovement } from '../services/erpImportService';
import { erpScope } from '../services/erpLedgerService';
import { getErrorMessage } from '../utils/errors';
import { erpInputLocation } from '../utils/erpInputErrors';
import type { ErpInputLocation } from '../utils/erpInputErrors';
import { erpCustody } from '../services/erpAccountService';
import type { CustodyLot } from '../services/erpAccountService';
import { Sparkles, Layers, Plus, Trash2, CheckCircle2 } from 'lucide-react';

const number = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const emptyPayment: PaymentOptions = { receiptMode: 'REUSE_FIRST', confirmNew: false, notes: '' };
type Line = ManualLine & { key: string; itemId: string };

function lineFor(item?: ErpRecord | null, direction?: '입고' | '출고'): Line {
  const defaultPrice = item ? (direction === '입고' ? (item.purchasePrice ? String(item.purchasePrice) : '') : (item.salePrice ? String(item.salePrice) : '')) : '';
  return {
    key: crypto.randomUUID(),
    itemId: item?.id || '',
    code: item?.code || '',
    name: item?.name || '',
    specification: item?.specification || '',
    unit: item?.unit || 'EA',
    taxType: item?.taxType || '과세',
    quantity: '',
    price: defaultPrice,
    notes: '',
    amountMode: 'UNIT',
    vatMode: item?.taxType === '면세' ? 'EXEMPT' : item?.taxType === '영세' ? 'ZERO' : 'EXCLUDED'
  };
}

function PriceHistory({ companyId, itemId, price, currency, priceBasis }: { companyId: string; itemId: string; price: string; currency: string; priceBasis: string }) {
  const [stock, setStock] = useState<InventoryResult | null>(null), [history, setHistory] = useState<PurchaseHistory | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(true), [reload, setReload] = useState(0);
  const epoch = useRef(0);
  useEffect(() => {
    const current = ++epoch.current;
    void Promise.all([erpService.inventory(companyId, itemId), erpService.purchaseHistory(companyId, itemId)]).then(([s, h]) => {
      if (epoch.current === current) { setStock(s); setHistory(h); setError(''); }
    }).catch(failure => { if (epoch.current === current) setError(getErrorMessage(failure)); }).finally(() => { if (epoch.current === current) setBusy(false); });
    return () => { epoch.current = current + 1; };
  }, [companyId, itemId, reload]);
  async function more() {
    if (!history?.nextCursor || busy) return; const current = epoch.current; setBusy(true);
    try { const result = await erpService.purchaseHistory(companyId, itemId, history.nextCursor); if (epoch.current === current) { setHistory({ rows: [...history.rows, ...result.rows], nextCursor: result.nextCursor }); setError(''); } }
    catch (failure) { if (epoch.current === current) setError(getErrorMessage(failure)); }
    finally { if (epoch.current === current) setBusy(false); }
  }
  return <section className="wf-panel" aria-label="기존 입고단가 비교" aria-busy={busy}>
    <h3 className="wf-section-title">기존 입고단가 · 신규단가 비교</h3>
    <p><strong>{stock?.item.code} {stock?.item.name}</strong></p>
    <dl className="erp-stock-totals"><div><dt>전체 창고 재고수량</dt><dd>{number(stock?.quantity)}</dd></div><div><dt>전체 재고금액</dt><dd>{number(stock?.value)}<small>원</small></dd></div>
      <div><dt>평균 재고단가</dt><dd>{number(stock?.averagePrice)}<small>원</small></dd></div><div><dt>이번 신규단가</dt><dd>{price || '미입력'}<small>{currency} · {priceBasis}</small></dd></div></dl>
    <p className="wf-muted">평균 재고단가는 현재 남아 있는 모든 창고의 장부금액 ÷ 수량입니다. 기존 입고단가는 거래 당시 값을 보존하며 취소·반품을 표시합니다.</p>
    {error && <p role="alert" className="erp-error">{error} <button type="button" className="wf-btn" disabled={busy} onClick={() => setReload(value => value + 1)}>다시 조회</button></p>}
    <div className="erp-table-scroll"><table className="erp-table"><caption className="erp-sr-only">이전 입고 단가 이력</caption><thead><tr><th>입고일·창고</th><th>수량</th><th>기존 입고단가</th><th>원화 원가단가</th><th>상태</th></tr></thead><tbody>
      {history?.rows.map(row => <tr key={row.id}><td>{row.date}<small className="erp-cell-note">{row.warehouseName} · {row.documentNo}</small></td><td>{number(row.quantity)}</td>
        <td>{number(row.price)} {row.currency}<small className="erp-cell-note">{row.priceBasis}{row.price === null ? ' · 금액으로 이관' : ''}</small></td><td>{number(row.costPerUnit)} 원</td><td>{row.cancelled ? '취소' : row.returnedQuantity ? `반품 ${number(row.returnedQuantity)}` : '확정'}</td></tr>)}
    </tbody></table></div>
    {!busy && !history?.rows.length && !error && <p className="wf-muted">조회한 구간에 입고 이력이 없습니다.</p>}
    {history?.nextCursor && <button className="wf-btn" type="button" disabled={busy} onClick={() => void more()}>이전 입고 이력 더 보기</button>}
    {busy && <p role="status">기존 재고와 입고 이력을 조회하고 있습니다.</p>}
  </section>;
}

export function ErpMovementPanel({ companyId, direction, initialItem, onInventory, onStatement, onShipment }: {
  companyId: string; direction: '입고' | '출고'; initialItem?: ErpRecord | null; onInventory: () => void; onStatement: (documentNo: string) => void; onShipment?: (documentNo:string)=>void;
}) {
  const isAdmin = useAuthStore(s => erpCanAdmin(erpAccessOf(s.userData)));
  const [entryMode, setEntryMode] = useState<'quick' | 'standard'>('quick');
  const [date, setDate] = useState(today), [warehouseId, setWarehouseId] = useState(''), [partnerId, setPartnerId] = useState('');
  const [newPartner, setNewPartner] = useState({ code: '', name: '', country: 'KR', registrationNumber: '' });
  const [currency, setCurrency] = useState('KRW'), [exchangeRate, setExchangeRate] = useState('1'), [priceBasis, setPriceBasis] = useState('세금별도');
  const [lines, setLines] = useState<Line[]>(() => [lineFor(initialItem, direction)]), [active, setActive] = useState(0);
  const [items, setItems] = useState<ErpRecord[]>(initialItem ? [initialItem] : []), [warehouses, setWarehouses] = useState<ErpRecord[]>([]), [partners, setPartners] = useState<ErpRecord[]>([]);
  const [cursors, setCursors] = useState<Partial<Record<'items' | 'warehouses' | 'partners', ErpCursor | null>>>({});
  const [allowNewItems, setAllowNewItems] = useState(false), [allowNewPartners, setAllowNewPartners] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'' | 'CREDIT' | 'PAID'>(direction === '출고' ? 'CREDIT' : '');
  const [purchaseStatus,setPurchaseStatus]=useState<'CREDIT'|'PAID'>('CREDIT');
  const [purchaseMethod,setPurchaseMethod]=useState('BANK');
  const [paidConfirmed,setPaidConfirmed]=useState(false);
  const [paymentOptions, setPaymentOptions] = useState<PaymentOptions>(emptyPayment);
  const [lots, setLots] = useState<CustodyLot[]>([]);
  const [job, setJob] = useState<ErpImport | null>(null), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(true), [error, setError] = useState('');
  const live = useRef(true), lock = useRef(false), attempt = useRef(crypto.randomUUID()), title = useRef<HTMLHeadingElement>(null);
  const previewTitle = useRef<HTMLHeadingElement>(null), errorSummary = useRef<HTMLDivElement>(null), controls = useRef<Record<string, HTMLElement | null>>({});
  const [errorLocation, setErrorLocation] = useState<ErpInputLocation>();

  useEffect(() => { if (!busy) { if (error) errorSummary.current?.focus(); else if (job) previewTitle.current?.focus(); } }, [busy, error, job]);
  function focusInput(location: ErpInputLocation) {
    const key = location.field === 'movementLine' && location.row ? `line-${lines[location.row - 1]?.key}` : location.field;
    if (location.field === 'movementLine' && location.row) setActive(location.row - 1);
    controls.current[key]?.focus(); controls.current[key]?.scrollIntoView({ block: 'center' });
  }

  useEffect(() => {
    live.current = true; title.current?.focus();
    void Promise.all([
      Promise.all((['items','warehouses','partners'] as const).map(async kind=>{
        const page=await erpService.list(companyId,kind,'','name');
        // Include recently registered partners beyond the first alphabetical page.
        // Keep manual pagination available for very large directories.
        while((kind==='warehouses'||kind==='partners'&&page.records.length<500)&&page.nextCursor){
          const next=await erpService.list(companyId,kind,'','name',page.nextCursor);
          page.records.push(...next.records);
          page.nextCursor=next.nextCursor;
        }
        return page;
      })),
      direction === '출고' && isAdmin ? erpCustody.list(companyId) : Promise.resolve(null)
    ]).then(([[i, w, p], c]) => {
      if (!live.current) return;
      setItems(initialItem && !i.records.some(row => row.id === initialItem.id) ? [initialItem, ...i.records] : i.records);
      setWarehouses(w.records);
      const activeStores = w.records.filter(r => r.active);
      if (activeStores.length === 1) {
        setWarehouseId(cur => cur || activeStores[0].id);
      }
      setPartners(p.records);
      setCursors({ items: i.nextCursor, warehouses: w.nextCursor, partners: p.nextCursor });
      setLots(c?.lots || []);
    }).catch(failure => { if (live.current) setError(getErrorMessage(failure)); }).finally(() => { if (live.current) setBusy(false); });
    return () => { live.current = false; };
  }, [companyId, initialItem, direction, isAdmin]);

  const [searchPartners,setSearchPartners]=useState(false);
  useEffect(()=>{
    const cursor=cursors.partners;
    if(!searchPartners||!cursor)return;
    let active=true;
    void erpService.list(companyId,'partners','','name',cursor).then(page=>{
      if(!active)return;
      setPartners(previous=>{
        const ids=new Set(previous.map(row=>row.id));
        return [...previous,...page.records.filter(row=>!ids.has(row.id))];
      });
      setCursors(previous=>({...previous,partners:page.nextCursor}));
    }).catch(failure=>{
      if(active){setSearchPartners(false);setError(getErrorMessage(failure));}
    });
    return ()=>{active=false;};
  },[companyId,cursors.partners,searchPartners]);

  function changed() { setPaidConfirmed(false); setJob(null); setConfirmed(false); setError(''); setErrorLocation(undefined); attempt.current = crypto.randomUUID(); }
  function edit(index: number, patch: Partial<Line>) { changed(); setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line)); setActive(index); }
  async function run(action: () => Promise<void>) {
    if (busy || lock.current) return; lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (failure) { if (live.current) { setError(getErrorMessage(failure)); setErrorLocation(erpInputLocation(failure)); } }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }

  async function more(kind: 'items' | 'warehouses' | 'partners') {
    const cursor = cursors[kind]; if (!cursor) return;
    const result = await erpService.list(companyId, kind, '', 'name', cursor); if (!live.current) return;
    const setter = kind === 'items' ? setItems : kind === 'warehouses' ? setWarehouses : setPartners;
    setter(current => [...current, ...result.records.filter(row => !current.some(old => old.id === row.id))]); setCursors(current => ({ ...current, [kind]: result.nextCursor }));
  }

  const resolveVatMode = (line: Pick<Line, 'taxType' | 'vatMode'>): ManualLine['vatMode'] => {
    if (entryMode === 'standard' && line.vatMode) return line.vatMode;
    if (line.taxType === '면세') return 'EXEMPT';
    if (line.taxType === '영세') return 'ZERO';
    return priceBasis === '세금포함' ? 'INCLUDED' : 'EXCLUDED';
  };

  const [autoBorrow,setAutoBorrow]=useState(false);
  const available=(line:Line)=>lots.filter(l=>!l.cancelled&&l.itemId===line.itemId&&l.warehouseId===warehouseId&&l.ownerPartnerId!==partnerId&&l.availableQuantityScaled>0);
  function chosenLot(line:Line){
    const choices=available(line);
    return choices.length===1?choices[0]:choices.find(l=>l.id===line.custodyLotId);
  }
  const warehousePicker=<><label className="wf-field"><span>{direction} 창고 *</span><select ref={node=>{controls.current.warehouseId=node;}} className="wf-input" required value={autoBorrow?'held:'+warehouseId:warehouseId} onChange={e=>{
      changed();const held=e.target.value.startsWith('held:');setAutoBorrow(held);setWarehouseId(held?e.target.value.slice(5):e.target.value);
      setLines(old=>old.map(l=>({...l,fulfillment:held||autoBorrow?'DIRECT':l.fulfillment,custodyLotId:'',borrowValue:''})));
    }}><option value="">창고 선택</option>{warehouses.filter(r=>r.active).map(r=><option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
      {direction==='출고'&&isAdmin&&warehouses.filter(r=>r.active).map(r=><option key={'held:'+r.id} value={'held:'+r.id}>보관·차용창고 · {r.name}</option>)}
    </select></label>
    {autoBorrow&&<div className="erp-form-wide erp-notice"><strong>고객 보관품 차용 출고</strong><p>연결된 원출고 원가로 차용합니다. 보관 거래가 여러 건이면 소유 거래처와 출고번호를 확인해 선택하세요.</p>
      {lines.map((line,i)=>{
        const choices=available(line),chosen=chosenLot(line);
        return line.itemId?<div key={line.key}><label className="wf-field">{i+1}번 {line.name} · 차용할 판매 거래
          <select required className="wf-input" value={chosen?.id||''} onChange={e=>edit(i,{custodyLotId:e.target.value,borrowValue:''})}>
            <option value="">{choices.length?'보관 거래 선택':'다른 거래처의 차용 가능 재고가 없습니다'}</option>
            {choices.map(l=><option key={l.id} value={l.id}>{l.ownerName} · {l.reference} · {l.date} · 가능 {number(l.availableQuantityScaled/10000)}</option>)}
          </select></label>{chosen&&!chosen.sourceMovementId&&<span>원출고 연결이 없는 과거 보관품입니다. 이번 차용 전체 평가금액 (원) *<ErpDecimalInput className="wf-input" aria-label={(i+1)+'번 차용 평가금액'} required min={0} step={1} value={line.borrowValue||''} onValue={borrowValue=>edit(i,{borrowValue})}/></span>}</div>:null;
      })}</div>}</>;
  function buildMovement(): ManualMovement {
    if (lines.some(line => !line.itemId)) throw new Error(`${direction}할 품목을 목록에서 선택${direction === '입고' ? '하거나 신규 품목 등록을 선택' : ''}해 주세요.`);
    if (direction === '출고' && !paymentStatus) throw new Error('외상출고 또는 입금완료 후 출고를 선택해 주세요.');
    if (entryMode === 'quick') {
      const invalid = quickRows.findIndex(row => !row.valid);
      if (invalid >= 0) throw new Error(`${invalid + 1}번 품목의 수량과 단가를 확인해 주세요. 수량은 0보다 크게, 단가는 0 이상으로 소수점 네 자리까지 입력할 수 있습니다.`);
    }
    if(direction==='입고' && purchaseStatus==='PAID' && !paidConfirmed) throw new Error('입고일에 전액 지급했는지 확인해 주세요.');
    const postingLines=autoBorrow?lines.map((line,i)=>{
      const lot=chosenLot(line);
      if(!lot)throw new Error((i+1)+'번 품목의 차용할 판매 거래를 선택하세요.');
      if(!lot.sourceMovementId&&!line.borrowValue?.trim())throw new Error('원출고 연결이 없는 보관품의 차용 평가금액을 입력하세요.');
      return {...line,fulfillment:'BORROW' as const,custodyLotId:lot.id,borrowValue:lot.sourceMovementId?'SOURCE':line.borrowValue};
    }):lines;
    const movement: ManualMovement = {
      ...(direction==='입고'?{purchasePayment:purchaseStatus==='PAID'?{status:'PAID' as const,method:purchaseMethod,confirmed:paidConfirmed}:{status:'CREDIT' as const}}:{}),
      direction, date, warehouseId, ...(partnerId === 'NEW' ? { partner: newPartner } : { partnerId }), currency, exchangeRate, priceBasis,
      ...(direction === '출고' ? { payment: paymentStatus === 'PAID' ? { status: 'PAID', ...paymentOptions } : { status: 'CREDIT' } } : {}),
      lines: postingLines.map(({ code, name, specification, unit, taxType, quantity, price, notes, fulfillment, custodyLotId, borrowValue, amountMode, totalAmount, vatMode }) => ({
        code, name, specification, unit, taxType, quantity, price: amountMode === 'TOTAL' ? '' : price, ...(amountMode === 'TOTAL' ? { amountMode, totalAmount } : {}),
        notes, ...(direction === '출고' ? { vatMode: resolveVatMode({ taxType, vatMode }) } : {}), fulfillment: fulfillment || 'DIRECT', ...(fulfillment === 'BORROW' ? { custodyLotId, borrowValue } : {})
      })),
      allowNewItems, allowNewPartners
    };
    return movement;
  }

  async function preview() {
    const result = await api.manualPreview(companyId, attempt.current, buildMovement());
    if (live.current) { setJob(result.import); setConfirmed(false); }
  }

  async function quickCommit() {
    const expected = erpScope(companyId, 'operator');
    const previewResult = await api.manualPreview(companyId, attempt.current, buildMovement());
    if (!live.current || erpScope(companyId, 'operator') !== expected) return;
    if (!previewResult.import.preview.canCommit) {
      setJob(previewResult.import);
      setConfirmed(false);
      throw new Error('수정할 항목이 있습니다. 아래 미리보기 오류 내용을 확인해 주세요.');
    }

    if (previewResult.import.status === 'COMMITTED') {
      setJob(previewResult.import);
      return;
    }
    const { rows, payment } = previewResult.import.preview;
    if(autoBorrow){
      setJob(previewResult.import);setConfirmed(false);
      setError('차용 출고 원가와 수량을 미리보기에서 확인하고 확정해 주세요.');return;
    }
    if(rows.some(row=>row.repaidQuantity)){
      setJob(previewResult.import);setConfirmed(false);
      setError('입고와 함께 차용이 자동 반환됩니다. 아래에서 반환 수량을 확인하고 확정해 주세요.');
      return;
    }
    const differs = (['supply', 'tax', 'total'] as const).some(key =>
      rows.reduce((sum, row) => sum + (row[key] || 0), 0) !== quickTotals[key]);
    if (differs || (payment?.status === 'PAID' && payment.reused > 0)) {
      setJob(previewResult.import);
      setConfirmed(false);
      setError(differs
        ? '입력 화면과 원장 계산 금액이 다릅니다. 아래 미리보기에서 확정 금액을 확인해 주세요.'
        : '기등록 수금을 사용합니다. 아래 미리보기에서 배분 금액을 확인한 뒤 확정해 주세요.');
      return;
    }
    const commitResult = await api.commit(companyId, previewResult.import);
    if (live.current && erpScope(companyId, 'operator') === expected) {
      setJob(commitResult.import);
      setConfirmed(true);
    }
  }

  const done = job?.status === 'COMMITTED', selected = lines[active], total = (field: 'supply' | 'tax' | 'total' | 'cost' | 'value') => job?.preview.rows.reduce((sum, row) => sum + (row[field] || 0), 0) || 0;
  const quickRows = lines.map(line => quickLineAmounts(line.quantity, line.price, line.taxType === '과세', priceBasis === '세금포함'));
  const quickTotals = quickRows.reduce((sum, row) => ({
    qty: sum.qty + row.qty,
    supply: sum.supply + (row.valid ? row.supply : 0),
    tax: sum.tax + (row.valid ? row.tax : 0),
    total: sum.total + (row.valid ? row.total : 0)
  }), { qty: 0, supply: 0, tax: 0, total: 0 });

  const purchaseFields=direction==='입고' && <>
    <label className="wf-field"><span>입고 결제방식 *</span>
      <select className="wf-input" value={purchaseStatus} onChange={e=>{changed();setPurchaseStatus(e.target.value as typeof purchaseStatus);}}>
        <option value="CREDIT">외상매입</option><option value="PAID">지급완료 (전액 자동 등록)</option>
      </select>
    </label>
    {purchaseStatus==='PAID'?<>
      <label className="wf-field"><span>매입 지급 방법 *</span><select className="wf-input" value={purchaseMethod} onChange={e=>{changed();setPurchaseMethod(e.target.value);}}>
        <option value="BANK">계좌이체</option><option value="CARD">카드</option><option value="CASH">현금</option><option value="OTHER">기타</option>
      </select></label>
      <label className="erp-active-field"><input type="checkbox" required checked={paidConfirmed} onChange={e=>{changed();setPaidConfirmed(e.target.checked);}}/>입고일에 부가세 포함 전액을 지급했습니다. 입고 확정 시 지급 기록을 함께 저장합니다.</label>
    </>:<p className="wf-muted">미지급으로 등록합니다. 부분 지급이나 다른 날짜의 지급은 입고 → 미지급 대금에서 등록하세요.</p>}
  </>;
  const paidFields = direction === '출고' && paymentStatus === 'PAID' && <>
    <p className="wf-muted">출고일을 기준으로 입금완료를 기록하고 해당 출고 문서에 배분합니다.</p>
    <ErpPaymentOptions value={paymentOptions} onChange={patch => { changed(); setPaymentOptions(v => ({ ...v, ...patch })); }} />
  </>;
  const partnerConsent = partnerId === 'NEW' && <label className="erp-active-field">
    <input type="checkbox" required checked={allowNewPartners} onChange={e => { changed(); setAllowNewPartners(e.target.checked); }} />
    입력한 거래처를 이 회사에 저장하고 재사용합니다.
  </label>;
  const moreMasters = <div className="erp-actions">{(['warehouses'] as const).filter(kind => cursors[kind]).map((kind, i) => <button key={kind} type="button" className="wf-btn" disabled={busy || done} onClick={() => void run(() => more(kind))}>{({ warehouses: '창고', partners: '거래처' })[kind]} 선택목록 더 보기<span className="erp-sr-only"> {i}</span></button>)}</div>;

  function selectPartner(id: string) {
    changed();
    setPartnerId(id);
    setAllowNewPartners(false);
    setPaymentOptions(emptyPayment);
  }

  function selectPayment(status: typeof paymentStatus) {
    changed();
    setPaymentStatus(status);
    setPaymentOptions(emptyPayment);
  }

  function switchMode(next: 'quick' | 'standard') {
    if (next === entryMode) return;
    if (next === 'quick') {
      const taxable = lines.filter(l => l.itemId && l.taxType === '과세');
      const needsDetails = lines.some(line => line.itemId === 'NEW' || line.amountMode === 'TOTAL' ||
        (line.fulfillment && line.fulfillment !== 'DIRECT'));
      const customTax = direction === '출고' && lines.some(line => {
        if (!line.itemId) return false;
        if (line.taxType === '면세') return line.vatMode !== 'EXEMPT';
        if (line.taxType === '영세') return line.vatMode !== 'ZERO';
        return !['INCLUDED', 'EXCLUDED'].includes(line.vatMode || '') || line.vatMode !== taxable[0]?.vatMode;
      });
      if (currency !== 'KRW' || needsDetails || customTax) {
        setError('외화, 신규 품목, 총액, 보관·차용 또는 개별 과세 설정은 상세 회계에서 계속 입력해 주세요.');
        return;
      }
      if (direction === '출고' && taxable.length) setPriceBasis(taxable[0].vatMode === 'INCLUDED' ? '세금포함' : '세금별도');
    } else if (direction === '출고') {
      setLines(current => current.map(line => ({ ...line, vatMode: resolveVatMode(line) })));
    }
    changed();
    setEntryMode(next);
  }

  return <div className="erp-movement" aria-busy={busy}>
    <section className="wf-panel">
      <div className="erp-list-head">
        <div>
          <h2 ref={title} tabIndex={-1} className="wf-section-title">{direction}등록</h2>
          <p className="wf-muted">
            {entryMode === 'quick' ? '품목과 수량·단가를 표에 연속 입력하고 원클릭으로 신속하게 확정하세요.' : '품목과 거래처를 입력하고 미리보기 확인 후 확정하세요. 거래번호와 처리순서는 자동으로 부여됩니다.'}
          </p>
        </div>
        <button className="wf-btn" disabled={busy} onClick={onInventory}>재고현황으로</button>
      </div>

      {/* 모드 전환 토글 바 */}
      <div className="erp-view-mode-bar" style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
        <button
          type="button"
          className={`wf-btn ${entryMode === 'quick' ? 'wf-btn-primary' : ''}`}
          disabled={busy || done}
          onClick={() => switchMode('quick')}
        >
          <Sparkles size={16} /> 간편 연속 {direction} (Quick)
        </button>
        <button
          type="button"
          className={`wf-btn ${entryMode === 'standard' ? 'wf-btn-primary' : ''}`}
          disabled={busy || done}
          onClick={() => switchMode('standard')}
        >
          <Layers size={16} /> 상세 회계 {direction} (Standard)
        </button>
      </div>

      <form onSubmit={event => { event.preventDefault(); void run(preview); }}>
        {entryMode === 'quick' ? (
          /* 간편 연속 입력 모드 */
          <fieldset disabled={busy || done} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="erp-form-fields" style={{ marginBottom: '14px' }}>
              <label className="wf-field"><span>거래일 *</span><input ref={node => { controls.current.date = node; }} className="wf-input" type="date" required value={date} onChange={e => { changed(); setDate(e.target.value); }} /></label>
              {warehousePicker}
              <ErpPartnerPicker allowNew rows={partners.filter(row=>row.active&&(direction!=='출고'||row.type!=='SUPPLIER'))}
                value={partnerId} onSelect={selectPartner} input={node=>{controls.current.partnerId=node;}}
                more={!!cursors.partners} loading={searchPartners} loadMore={()=>setSearchPartners(true)}/>
              {direction === '출고' && (
                <label className="wf-field">
                  <span>출고 결제방식 *</span>
                  <select className="wf-input" required value={paymentStatus} onChange={e => selectPayment(e.target.value as typeof paymentStatus)}>
                    <option value="" disabled>결제방식 선택</option>
                    <option value="CREDIT">외상출고 (월말정산/외상매출)</option>
                    <option value="PAID">입금완료 후 출고 (즉시수금)</option>
                  </select>
                </label>
              )}
              {purchaseFields}
              {paidFields}
              <label className="wf-field">
                <span>단가 기준 (부가세) *</span>
                <select aria-label="단가 기준" className="wf-input" value={priceBasis} onChange={e => { changed(); setPriceBasis(e.target.value); }}>
                  <option>세금별도</option>
                  <option>세금포함</option>
                </select>
              </label>
            </div>

            {moreMasters}
            {partnerId === 'NEW' && (
              <div className="erp-form-fields" style={{ background: 'var(--wf-subtle, #f8fafc)', padding: '12px', borderRadius: '8px', marginBottom: '14px' }}>
                {(['code', 'name', 'country', 'registrationNumber'] as const).map((key, i) => (
                  <label className="wf-field" key={key}>
                    <span>{['신규 거래처 코드', '신규 거래처명 *', '국가코드 *', '사업자 등록번호'][i]}</span>
                    <input className="wf-input" placeholder={key === 'code' ? '비워 두면 자동 배정' : undefined} required={key === 'name' || key === 'country'} maxLength={[60, 120, 2, 80][i]} value={newPartner[key]} onChange={e => { changed(); setNewPartner(current => ({ ...current, [key]: e.target.value })); }} />
                  </label>
                ))}
                {partnerConsent}
              </div>
            )}

            {/* 연속 입력 품목 그리드 테이블 */}
            <div className="erp-quick-movement-table-scroll" tabIndex={0} role="region" aria-label="간편 품목 연속 입력 목록">
              <table className="erp-quick-movement-table">
                <thead>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                    <th style={{ minWidth: '220px' }}>품목 선택 *</th>
                    <th>규격 / 단위</th>
                    <th style={{ width: '100px', textAlign: 'right' }}>수량 *</th>
                    <th style={{ width: '130px', textAlign: 'right' }}>
                      {direction === '입고'
                        ? (priceBasis === '세금포함' ? '입고단가 (세금포함) *' : '입고단가 (세금별도) *')
                        : (priceBasis === '세금포함' ? '판매단가 (세금포함) *' : '판매단가 (세금별도) *')}
                    </th>
                    <th style={{ width: '130px', textAlign: 'right' }}>공급가액 / 세액</th>
                    <th>비고</th>
                    <th style={{ width: '50px', textAlign: 'center' }}>삭제</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => {
                    const { valid, supply, tax } = quickRows[index];
                    const isTaxable = line.taxType === '과세';
                    const free = valid && Number(line.price.replaceAll(',', '')) === 0;
                    return (
                      <tr key={line.key}>
                        <td style={{ textAlign: 'center' }}>{index + 1}</td>
                        <td>
                          <ErpItemPicker
                            companyId={companyId}
                            item={items.find(item => item.id === line.itemId) || null}
                            disabled={busy || done}
                            creating={line.itemId === 'NEW'}
                            excludeBundles={direction === '입고'}
                            onCreate={direction === '입고' ? () => { edit(index, { ...lineFor(null, direction), key: line.key, itemId: 'NEW' }); setEntryMode('standard'); } : undefined}
                            onClear={() => edit(index, { ...lineFor(null, direction), key: line.key })}
                            onSelect={item => {
                              setItems(current => [...current.filter(old => old.id !== item.id), item]);
                              edit(index, { ...lineFor(item, direction), key: line.key });
                            }}
                          />
                        </td>
                        <td>
                          <span>{line.specification || '—'}</span>
                          <small className="erp-cell-note">{line.unit}</small>
                        </td>
                        <td>
                          <ErpDecimalInput
                            className="wf-input"
                            required
                            inputMode="decimal"
                            aria-label={`${index + 1}번 수량`}
                            placeholder="수량"
                            style={{ width: '90px', textAlign: 'right' }}
                            disabled={busy || done}
                            value={line.quantity}
                            onValue={v => edit(index, { quantity: v })}
                          />
                        </td>
                        <td>
                          <ErpDecimalInput
                            className="wf-input"
                            required
                            inputMode="decimal"
                            aria-label={`${index + 1}번 단가`}
                            placeholder="단가"
                            style={{ width: '110px', textAlign: 'right' }}
                            disabled={busy || done}
                            value={line.price}
                            onValue={v => edit(index, { price: v })}
                          />
                        </td>
                        <td className="erp-number">
                          {valid ? (
                            <div>
                              <div>{supply.toLocaleString('ko-KR')}원</div>
                              {isTaxable && (
                                <small className="erp-cell-note" style={{ display: 'block', fontSize: '0.72rem', color: 'var(--wf-muted, #64748b)' }}>
                                  세 {tax.toLocaleString('ko-KR')}원 · 합 {(supply + tax).toLocaleString('ko-KR')}원
                                </small>
                              )}
                            </div>
                          ) : '—'}
                        </td>
                        <td>
                          <input
                            className="wf-input"
                            maxLength={500}
                            required={free}
                            placeholder={free ? '무상 사유 필수' : '비고 입력'}
                            style={{ width: '100%', minWidth: '110px' }}
                            disabled={busy || done}
                            value={line.notes}
                            onChange={e => edit(index, { notes: e.target.value })}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {lines.length > 1 && (
                            <button
                              type="button"
                              className="wf-btn"
                              style={{ padding: '4px 8px' }}
                              disabled={busy || done}
                              onClick={() => {
                                changed();
                                setLines(current => current.filter((_, i) => i !== index));
                                setActive(0);
                              }}
                              aria-label={`${index + 1}번 행 삭제`}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* 하단 요약 및 빠른 동작 바 */}
            <div className="erp-quick-summary-bar">
              <button
                type="button"
                className="wf-btn"
                disabled={busy || done || lines.length >= 50}
                onClick={() => { changed(); setLines(current => [...current, lineFor(null, direction)]); }}
              >
                <Plus size={15} /> 품목 행 추가
              </button>
              <div className="erp-quick-summary-totals">
                <span>등록 대상: <strong>{lines.filter(l => l.itemId).length}</strong>개 품목 (총 <strong>{quickTotals.qty.toLocaleString('ko-KR')}</strong>개)</span>
                <span>공급가액: <strong>{quickTotals.supply.toLocaleString('ko-KR')}원</strong></span>
                {quickTotals.tax > 0 && <span>부가세: <strong>{quickTotals.tax.toLocaleString('ko-KR')}원</strong></span>}
                <span>합계: <strong>{quickTotals.total.toLocaleString('ko-KR')}원</strong></span>
              </div>
            </div>

            <div className="erp-actions" style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '14px' }}>
              <button
                type="submit"
                className="wf-btn"
                disabled={busy || done}
              >
                미리보기 검토
              </button>
              <button
                type="button"
                className="wf-btn wf-btn-primary"
                disabled={busy || done}
                onClick={event => { if (event.currentTarget.form?.reportValidity()) void run(quickCommit); }}
              >
                <CheckCircle2 size={16} /> 원클릭 간편 {direction} 확정
              </button>
            </div>
          </fieldset>
        ) : (
          /* 기존 표준 상세 입력 모드 */
          <>
            <fieldset className="erp-form-fields" disabled={busy || done}>
              <label className="wf-field"><span>거래일 *</span><input ref={node => { controls.current.date = node; }} className="wf-input" type="date" required value={date} onChange={e => { changed(); setDate(e.target.value); }} /></label>
              {warehousePicker}
              <ErpPartnerPicker allowNew rows={partners.filter(row=>row.active&&(direction!=='출고'||row.type!=='SUPPLIER'))}
                value={partnerId} onSelect={selectPartner} input={node=>{controls.current.partnerId=node;}}
                more={!!cursors.partners} loading={searchPartners} loadMore={()=>setSearchPartners(true)}/>
              {direction === '입고' && <label className="wf-field"><span>금액 기준 (단가·총액 공통) *</span><select aria-label="금액 기준" className="wf-input" value={priceBasis} onChange={e => { changed(); setPriceBasis(e.target.value); }}><option>세금별도</option><option>세금포함</option></select></label>}
              {partnerId === 'NEW' && <>{(['code', 'name', 'country', 'registrationNumber'] as const).map((key, i) => <label className="wf-field" key={key}><span>{['거래처 코드', '거래처명 *', '국가코드 *', '사업자 등록번호'][i]}</span><input className="wf-input" placeholder={key === 'code' ? '비워 두면 자동 배정' : undefined} required={key === 'name' || key === 'country'} maxLength={[60, 120, 2, 80][i]} value={newPartner[key]} onChange={e => { changed(); setNewPartner(current => ({ ...current, [key]: e.target.value })); }} /></label>)}</>}
              {purchaseFields}
              {direction === '출고' && <><label className="wf-field"><span>출고 입금상태 *</span><select className="wf-input" required value={paymentStatus} onChange={e => selectPayment(e.target.value as typeof paymentStatus)}><option value="">입금상태 선택</option><option value="CREDIT">외상출고</option><option value="PAID">입금완료 후 출고</option></select></label>{paidFields}</>}
              <label className="wf-field"><span>통화</span><select className="wf-input" value={currency} onChange={e => { changed(); setCurrency(e.target.value); setExchangeRate(e.target.value === 'KRW' ? '1' : ''); }}>{['KRW', 'USD', 'EUR', 'JPY', 'CNY'].map(value => <option key={value}>{value}</option>)}</select></label>
              <label className="wf-field"><span>적용환율 (원/통화단위) *</span><input className="wf-input" required readOnly={currency === 'KRW'} inputMode="decimal" value={exchangeRate} onChange={e => { changed(); setExchangeRate(e.target.value); }} /></label>
            </fieldset>
            {moreMasters}
            {lines.map((line, index) => <fieldset ref={node => { controls.current[`line-${line.key}`] = node; }} tabIndex={-1} className="erp-movement-line erp-form-fields" key={line.key} disabled={busy || done}><legend>{index + 1}. {line.name || '품목 선택'}</legend>
              <ErpItemPicker companyId={companyId} item={items.find(item => item.id === line.itemId) || null} disabled={busy || done} creating={line.itemId === 'NEW'} excludeBundles={direction === '입고'} onCreate={direction === '입고' ? () => edit(index, { ...lineFor(null, direction), key: line.key, itemId: 'NEW' }) : undefined} onClear={() => edit(index, { ...lineFor(null, direction), key: line.key })} onSelect={item => { setItems(current => [...current.filter(old => old.id !== item.id), item]); edit(index, { ...lineFor(item, direction), key: line.key }); }} />
              {(['code', 'name', 'specification', 'unit'] as const).map((key, i) => <label className="wf-field" key={key}><span>{[line.itemId==='NEW'?'품목코드 (자동 배정)':'품목코드 *', '품목명 *', '규격', '단위 *'][i]}</span><input className="wf-input" value={line[key]} placeholder={key==='code'&&line.itemId==='NEW'?'비워 두면 자동 배정':undefined} required={key !== 'specification' && !(key==='code'&&line.itemId==='NEW')} readOnly={line.itemId !== 'NEW'} maxLength={[60, 120, 160, 20][i]} onChange={e => edit(index, { [key]: e.target.value })} /></label>)}
              <label className="wf-field"><span>{direction}수량 *</span><ErpDecimalInput className="wf-input" required inputMode="decimal" value={line.quantity} onValue={v => edit(index, { quantity: v })} /></label>
              {direction === '출고' && <label className="wf-field"><span>금액 입력방식</span><select aria-label={`${index + 1}번 금액 입력방식`} className="wf-input" value={line.amountMode || 'UNIT'} onChange={e => edit(index, { amountMode: e.target.value as 'UNIT' | 'TOTAL' })}><option value="UNIT">판매단가 × 수량</option><option value="TOTAL">총출고금액 직접 입력</option></select><small>방식을 바꿔도 입력값을 보관하며 현재 선택한 방식만 반영합니다.</small></label>}
              {direction === '출고' && line.amountMode === 'TOTAL' ? <label className="wf-field"><span>총출고금액 ({currency} · {line.vatMode === 'INCLUDED' ? '포함' : line.vatMode === 'EXEMPT' ? '면세' : line.vatMode === 'ZERO' ? '영세' : '부가세별도'}) *</span><ErpDecimalInput aria-label={`${index + 1}번 총출고금액`} className="wf-input" required inputMode="decimal" value={line.totalAmount || ''} onValue={v => edit(index, { totalAmount: v })} /><small>이 품목 행 전체 수량의 {line.vatMode === 'INCLUDED' ? '부가세 포함 합계' : '공급가액 합계'}입니다. 문서 전체 합계는 미리보기에서 확인하세요.</small></label> : <label className="wf-field"><span>{direction === '입고' ? '신규 입고단가' : '판매단가'} ({currency}) *</span><ErpDecimalInput className="wf-input" required inputMode="decimal" value={line.price} onValue={v => edit(index, { price: v })} /></label>}
              {direction === '출고' ? <label className="wf-field"><span>판매단가 부가세 구분 *</span><select aria-label={`${index + 1}번 판매단가 부가세 구분`} className="wf-input" value={line.vatMode || 'EXCLUDED'} onChange={e => edit(index, { vatMode: e.target.value as ManualLine['vatMode'] })}><option value="INCLUDED">포함</option><option value="EXCLUDED">부가세별도</option><option value="EXEMPT">면세</option>{line.vatMode === 'ZERO' && <option value="ZERO">영세 (기존 품목)</option>}</select><small>부가세별도는 공급가액에 부가세 10%를 더해 매출액을 계산합니다.</small></label> : <label className="wf-field"><span>부가세 구분</span><select className="wf-input" value={line.taxType} onChange={e => edit(index, { taxType: e.target.value })}><option>과세</option><option>영세</option><option>면세</option></select></label>}
              {direction === '출고' && !autoBorrow && <><label className="wf-field"><span>출고 방식</span><select className="wf-input" value={line.fulfillment || 'DIRECT'} onChange={e => edit(index, { fulfillment: e.target.value as ManualLine['fulfillment'], custodyLotId: '', borrowValue: '' })}><option value="DIRECT">회사 재고 직접 출고</option>{isAdmin && items.find(i => i.id === line.itemId)?.itemType !== 'BUNDLE' && <><option value="HOLD">판매 후 보관 (거래처 소유)</option><option value="BORROW">보관품 차용 판매</option></>}</select></label>{line.fulfillment === 'BORROW' && <><label className="wf-field"><span>차용할 보관품 *</span><select className="wf-input" required value={line.custodyLotId || ''} onChange={e => edit(index, { custodyLotId: e.target.value })}><option value="">소유자·보관품 선택</option>{lots.filter(l => l.itemId === line.itemId && l.warehouseId === warehouseId && l.ownerPartnerId !== partnerId && l.availableQuantityScaled > 0).map(l => <option key={l.id} value={l.id}>{l.ownerName} · {number(l.availableQuantityScaled / 10000)} · {l.reference}</option>)}</select></label><label className="wf-field"><span>이번 차용 전체 평가금액 (원) *</span><ErpDecimalInput className="wf-input" required inputMode="numeric" value={line.borrowValue || ''} onValue={v => edit(index, { borrowValue: v })} /></label><p className="wf-muted erp-form-wide">차용 평가금액을 매출원가로 기록하고 미반환 의무를 남깁니다. 현물 반환 시 실제 원가와의 차이를 정산합니다. 회사 재고자산은 차감하지 않습니다.</p></>}</>}
              <label className="wf-field"><span>비고 (무상 거래는 사유 필수)</span><input className="wf-input" maxLength={500} value={line.notes} onChange={e => edit(index, { notes: e.target.value })} /></label>
              {!done && direction === '출고' && items.find(item => item.id === line.itemId)?.itemType === 'BUNDLE' && <ErpBundleEstimate companyId={companyId} warehouseId={warehouseId} quantity={line.quantity} components={(items.find(item => item.id === line.itemId)?.components || []).map(c => ({ itemId: c.itemId, quantity: String(c.quantityScaled / 10000) }))} />}
              <div className="erp-actions erp-form-wide">{line.itemId && line.itemId !== 'NEW' && items.find(item => item.id === line.itemId)?.itemType !== 'BUNDLE' && <button type="button" className="wf-btn" aria-pressed={active === index} onClick={() => setActive(index)}>이 품목 재고·단가 비교</button>}{lines.length > 1 && <button type="button" className="wf-btn" onClick={() => { changed(); setLines(current => current.filter((_, i) => i !== index)); setActive(0); }}>행 삭제</button>}</div>
            </fieldset>)}
            <fieldset disabled={busy || done} className="erp-movement-confirm">
              <button type="button" className="wf-btn" disabled={lines.length >= 50} onClick={() => { changed(); setLines(current => [...current, lineFor(null, direction)]); }}>품목 행 추가</button>
              {direction === '입고' && <label className="erp-active-field"><input type="checkbox" required={lines.some(line => line.itemId === 'NEW')} checked={allowNewItems} onChange={e => { changed(); setAllowNewItems(e.target.checked); }} />신규 품목을 이 회사에 등록하는 데 동의합니다.</label>}
              {partnerConsent}
              <p className="wf-muted">재고가 없는 신규 회사의 첫 입고는 거래일 전날의 재고 0에서 시작합니다. 기존 재고가 있으면 먼저 Excel로 기초재고를 이관하세요.</p>
              <div className="erp-actions"><button type="submit" className="wf-btn wf-btn-primary">검증·미리보기</button></div>
            </fieldset>
          </>
        )}
      </form>
    </section>

    {error && <div ref={errorSummary} tabIndex={-1} role="alert" className="erp-error"><p>{errorLocation?.row ? `${errorLocation.row}번 품목: ` : ''}{error}</p>{errorLocation && <button type="button" className="wf-btn" onClick={() => focusInput(errorLocation)}>{errorLocation.row ? `${errorLocation.row}번 품목 수정` : '입력란으로 이동'}</button>}</div>}
    {!done && selected?.itemId && selected.itemId !== 'NEW' && items.find(item => item.id === selected.itemId)?.itemType !== 'BUNDLE' && <PriceHistory key={selected.itemId} companyId={companyId} itemId={selected.itemId} price={selected.amountMode === 'TOTAL' ? '총액 방식 (미리보기 확인)' : selected.price} currency={currency} priceBasis={direction === '출고' ? (selected.vatMode === 'INCLUDED' ? '세금포함' : '세금별도') : priceBasis} />}
    {job && <section className="wf-panel" aria-label="입출고 미리보기"><h3 ref={previewTitle} tabIndex={-1} className="wf-section-title">{done ? `${direction} 확정 완료` : `${direction} 미리보기`}</h3>
      {job.preview.purchasePayment && <p className="erp-notice">{job.preview.purchasePayment.status==='PAID'?'지급완료 · 입고일 전액 지급':'외상매입 · 미지급'} {purchaseMoney(job.preview.purchasePayment.amountMinor,job.preview.purchasePayment.currency)} {job.preview.purchasePayment.currency}</p>}
      {job.preview.payment?.status === 'PAID' ? <ErpPaymentSummary value={job.preview.payment} /> : job.preview.payment?.status === 'CREDIT' ? <p className="erp-notice">외상출고 · 입금 확인 후 미수금·수금에서 입금을 등록하세요.</p> : null}
      {job.preview.rows.filter(r=>r.newItem||r.repaidQuantity).map(r=><p key={r.sourceRow} className="erp-notice">
        {r.code} · {r.name}{r.newItem?' · 신규 품목':''}
        {!!r.repaidQuantity&&<> · 자동 반환 {number(r.repaidQuantity)} · 미반환 {number(r.remainingBorrowed)} · 창고 순재고 {number(r.netQuantity)} {r.unit}</>}
      </p>)}
      {job.preview.rows[0]?.partnerCode && <p className="erp-code">거래처 {job.preview.rows[0].partnerCode} · {job.preview.rows[0].partnerName}</p>}
      <p className="erp-code">거래번호: {job.preview.rows[0]?.documentNo || '검증 필요'}</p>
      {job.preview.errors.length > 0 && <p>확정 전 수정할 항목 {job.preview.errors.length}건이 있습니다. 입력값은 그대로 유지됩니다.</p>}
      {job.preview.errors.map((issue, i) => <div role="alert" className="erp-error" key={i}>{issue.row >= 10 ? `${issue.row - 9}번 품목: ` : ''}{issue.message}{issue.row >= 10 && issue.row - 10 < lines.length && <button type="button" className="wf-btn" onClick={() => focusInput({ field: 'movementLine', row: issue.row - 9 })}>{issue.row - 9}번 품목 수정</button>}</div>)}
      {job.preview.warnings.map((issue, i) => <p className="erp-notice" key={i}>{issue.message}</p>)}
      <dl className="erp-stock-totals"><div><dt>{direction === '출고' ? '공급가액 (부가세 제외)' : '매입 공급가액'}</dt><dd>{number(total('supply'))}<small>{currency}</small></dd></div><div><dt>부가세</dt><dd>{number(total('tax'))}<small>{currency}</small></dd></div><div><dt>{direction === '출고' ? '매출액 (부가세 포함)' : '거래 합계'}</dt><dd>{number(total('total'))}<small>{currency}</small></dd></div>
        <div><dt>재고자산 {direction === '출고' ? '감소 (출고원가)' : '증가'}</dt><dd>{number(direction === '출고' ? job.preview.rows.reduce((sum, row) => sum + (row.stockMode === 'BORROW' ? 0 : row.cost || 0), 0) : job.preview.rows.reduce((sum,r)=>sum+(r.afterValue??0)-(r.beforeValue??0),0))}<small>원</small></dd></div></dl>
      {direction === '출고' && <><p>원화 공급가액 매출 {number(total('value'))}원 · 매출총이익 (부가세 제외) {number(total('value') - total('cost'))}원</p><p className="wf-muted">매출총이익은 부가세 제외 공급가액에서 출고 재고원가를 차감합니다. 일반·조합 출고원가는 출고 창고의 이동평균원가로 계산합니다. 차용 판매는 입력한 평가금액을 사용하고 반환 시 실제 원가로 정산합니다. 아래 평균단가는 모든 창고를 합친 현재 재고 기준입니다.</p></>}
      <div className="erp-table-scroll"><table className="erp-table"><caption>품목별 전체 창고 재고 변동</caption><thead><tr><th>품목</th><th>전체 수량 전 → 후</th><th>전체 금액 전 → 후 (원)</th><th>평균단가 전 → 후 (원)</th></tr></thead><tbody>{job.preview.itemTotals?.map(row => <tr key={row.itemId}><td>{row.name || job.preview.rows.find(line => line.itemId === row.itemId)?.name}</td><td>{number(row.beforeQuantity)} → {number(row.quantity)}</td><td>{number(row.beforeValue)} → {number(row.value)}</td><td>{number(row.beforeQuantity ? row.beforeValue / row.beforeQuantity : null)} → {number(row.quantity ? row.value / row.quantity : null)}</td></tr>)}</tbody></table></div>
      {job.preview.rows.filter(row => row.bundle?.length).map(row => <div key={row.sourceRow}><h4>{row.name} 판매 당시 조합 구성</h4><ul>{row.bundle!.map(part => <li key={part.itemId}>{part.code} · {part.name}: {number(part.quantityScaled / 10000)} 차감 · 원가 {number(part.cost)}원</li>)}</ul></div>)}
      {!done && <><label className="erp-active-field"><input type="checkbox" disabled={busy || !job.preview.canCommit} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />수량·단가·거래처와 재고 변동을 확인했습니다.</label><div className="erp-actions"><button className="wf-btn" disabled={busy} onClick={() => { changed(); title.current?.focus(); }}>입력 재검토</button><button className="wf-btn wf-btn-primary" disabled={busy || !job.preview.canCommit || !confirmed} onClick={() => void run(async () => {
        const expected = erpScope(companyId, 'operator'), result = await api.commit(companyId, job); if (live.current && erpScope(companyId, 'operator') === expected) setJob(result.import);
      })}>{direction} 확정</button></div></>}
      {done && <><p role="status" className="erp-success">{direction}를 확정하고 회사 재고와 원장에 반영했습니다.</p><div className="erp-actions"><button className="wf-btn" onClick={onInventory}>갱신된 재고 확인</button>{isAdmin && direction === '출고' && onShipment && <button className="wf-btn wf-btn-primary" onClick={() => onShipment(job.preview.rows[0].documentNo)}>출고확인/변경으로 이동</button>}{isAdmin && direction === '출고' && <button className="wf-btn wf-btn-primary" onClick={() => onStatement(job.preview.rows[0].documentNo)}>이 출고로 거래명세표 작성</button>}</div><p className="wf-muted">판매반품은 출고확인/변경에서, 거래 취소는 입출고 총괄·원장에서 처리합니다. 같은 거래를 다시 입력하지 마세요.</p></>}
    </section>}
    {busy && <p role="status">처리 중입니다. 잠시 기다려 주세요.</p>}
  </div>;
}
