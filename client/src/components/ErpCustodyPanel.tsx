import {ErpPartnerPicker} from './ErpPartnerPicker';
import { useEffect, useRef, useState } from 'react';
import { erpChoices, erpCustody as api, erpToday } from '../services/erpAccountService';
import type { HeldSale, CustodyLot, CustodyInput, CustodyJob, CustodyList } from '../services/erpAccountService';
import type { ErpRecord } from '../services/erpService';
import { getErrorMessage } from '../utils/errors';
const number = (v: number) => v.toLocaleString('ko-KR', {maximumFractionDigits: 4});
const labels: Record<string, string> = {REGISTER: '기존 판매분 보관 등록', DELIVER: '소유 거래처에 인도', REPAY: '차용품 현물 반환', CANCEL: '보관 처리 취소'};
export function ErpCustodyPanel({companyId,initialBorrowingId=''}: {companyId: string;initialBorrowingId?:string}) {
  const [data, setData] = useState<CustodyList | null>(null), [items, setItems] = useState<ErpRecord[]>([]), [warehouses, setWarehouses] = useState<ErpRecord[]>([]), [partners, setPartners] = useState<ErpRecord[]>([]);
  const [input, setInput] = useState<CustodyInput>({type: initialBorrowingId?'REPAY':'REGISTER',borrowingId:initialBorrowingId, date: erpToday(), notes: '', quantity: undefined, itemId: '', warehouseId: '', ownerPartnerId: '', reference: ''});
  const [job, setJob] = useState<CustodyJob | null>(null), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(true), [error, setError] = useState('');
  const live = useRef(true), lock = useRef(false), attempt = useRef(crypto.randomUUID());
  useEffect(() => {live.current = true; void Promise.all([api.list(companyId), erpChoices(companyId, 'items'), erpChoices(companyId, 'warehouses'), erpChoices(companyId, 'partners')]).then(([d, i, w, p]) => {if (live.current) {setData(d);if(initialBorrowingId&&!d.borrowings.some(r=>r.id===initialBorrowingId&&r.outstandingQuantityScaled>0))setError('선택한 차용은 반환 완료되었거나 현재 조회할 수 없습니다. 현황을 확인해 주세요.'); setItems(i); setWarehouses(w); setPartners(p);}}).catch(e => {if (live.current) setError(getErrorMessage(e));}).finally(() => {if (live.current) setBusy(false);}); return () => {live.current = false;};}, [companyId,initialBorrowingId]);
  function change(patch: Partial<CustodyInput>) {setInput(v => ({...v, ...patch})); setJob(null); setConfirmed(false); setError(''); attempt.current = crypto.randomUUID();}
  async function run(work: () => Promise<void>) {if (busy || lock.current) return; lock.current = true; setBusy(true); setError(''); try {await work();} catch (e) {if (live.current) setError(getErrorMessage(e));} finally {lock.current = false; if (live.current) setBusy(false);}}
  const [sales,setSales] = useState<HeldSale[]>([]);
  const [loadingSales,setLoadingSales]=useState(true);
  const [pickerVersion,resetPickers]=useState(0);
  const [salesError,setSalesError] = useState('');
  const [revision,reload] = useState(0);
  const [saleId,setSaleId] = useState('');
  const [manual,setManual] = useState(false);
  const [groupKey,setGroupKey] = useState('');
  useEffect(()=>{
    let cancelled=false;
    void api.sales(companyId).then(result=>{
      if(!cancelled){setSales(result.rows);setSalesError('');}
    }).catch(e=>{if(!cancelled){setSales([]);setSalesError(getErrorMessage(e));}}).finally(()=>{if(!cancelled)setLoadingSales(false);});
    return ()=>{cancelled=true;};
  },[companyId,revision]);
  const activeItems=items.filter(i=>i.active && i.itemType!=='BUNDLE');
  const activePartners=partners.filter(p=>p.active);
  const itemIds=new Set(activeItems.map(i=>i.id)),partnerIds=new Set(activePartners.map(p=>p.id));
  const locations=new Map(warehouses.filter(w=>w.active).map(w=>[w.id,w.name]));
  const eligible=sales.filter(s=>itemIds.has(s.itemId)&&partnerIds.has(s.partnerId)&&locations.has(s.warehouseId));
  const matches=eligible.filter(s=>(!input.itemId||s.itemId===input.itemId)&&(!input.ownerPartnerId||s.partnerId===input.ownerPartnerId));
  const sale=matches.find(s=>s.id===saleId);
  function selectSale(row?:HeldSale){
    resetPickers(v=>v+1);setSaleId(row?.id||'');
    change({...(row?{itemId:row.itemId,ownerPartnerId:row.partnerId}:{}),reference:'',warehouseId:row?.warehouseId||'',quantity:row?String(row.remaining):''});
  }
  function filterSale(patch:Partial<CustodyInput>){
    setSaleId('');
    change({quantity:'',...(manual?{}:{warehouseId:''}),...patch});
  }
  const groups=new Map<string,{lot:CustodyLot;available:number;borrowed:number;ids:string[]}>();
  for(const lot of data?.lots||[]){
    if(lot.cancelled)continue;
    const key=JSON.stringify([lot.ownerPartnerId,lot.itemId,lot.warehouseId]);
    const group=groups.get(key)||{lot,available:0,borrowed:0,ids:[]};
    group.available+=lot.availableQuantityScaled;
    group.borrowed+=lot.borrowedQuantityScaled;
    group.ids.push(lot.id);
    groups.set(key,group);
  }
  const balances=[...groups].filter(([,g])=>g.available>0||g.borrowed>0);
  const included=(id:string)=>!groupKey||!!groups.get(groupKey)?.ids.includes(id);
  const lots=data?.lots.filter(l=>!l.cancelled&&l.availableQuantityScaled>0&&included(l.id))||[];
  const loans=data?.borrowings.filter(l=>l.outstandingQuantityScaled>0&&included(l.lotId))||[];
  function processGroup(key:string,type:'DELIVER'|'REPAY'){
    const ids=groups.get(key)!.ids;
    const deliveries=data!.lots.filter(l=>ids.includes(l.id)&&l.availableQuantityScaled>0);
    const repayments=data!.borrowings.filter(l=>ids.includes(l.lotId)&&l.outstandingQuantityScaled>0);
    setGroupKey(key);
    change({type,lotId:deliveries.length===1?deliveries[0].id:'',borrowingId:repayments.length===1?repayments[0].id:'',quantity:undefined,notes:'',sourceId:undefined});
  }
  const processing = input.type === 'DELIVER' || input.type === 'REPAY';
  const remainingScaled = input.type === 'DELIVER'
    ? lots.find(l => l.id === input.lotId)?.availableQuantityScaled
    : input.type === 'REPAY' ? loans.find(l => l.id === input.borrowingId)?.outstandingQuantityScaled : undefined;
  const remaining = remainingScaled == null ? undefined : remainingScaled / 10000;
  // An untouched field follows the selected balance. Clearing a typed quantity must never submit the full amount.
  const quantity = processing && job ? String(job.summary.quantity)
    : input.quantity ?? (remaining == null ? '' : String(remaining));
  const exceeds = remaining != null && Number(quantity) > remaining;
  async function refresh() {const result = await api.list(companyId); if (live.current) {setData(result);setLoadingSales(true);setSales([]);reload(v=>v+1);}}
  async function preview() {
    const v: CustodyInput = {type: input.type, date: input.date, notes: input.notes};
    if (input.type === 'CANCEL') v.sourceId = input.sourceId;
    else if(input.type==='REGISTER'&&!manual){
      if(!sale)throw new Error('기존 판매 증빙번호를 선택해 주세요.');
      v.sourceId=sale.id;
      v.quantity=input.quantity?.trim()||String(sale.remaining);
      if(Number(v.quantity)>sale.remaining)throw new Error('보관 가능 수량은 '+number(sale.remaining)+' '+sale.unit+'입니다.');
      v.notes=input.notes.trim()||'기존 판매분 보관';
    }
    else {
      if(processing && (remaining == null || exceeds)) throw new Error('처리 대상과 남은 수량을 확인해 주세요.');
      v.quantity = quantity; if (input.type === 'REGISTER') Object.assign(v, {itemId: input.itemId, warehouseId: input.warehouseId, ownerPartnerId: input.ownerPartnerId, reference: input.reference}); if (input.type === 'DELIVER') v.lotId = input.lotId; if (input.type === 'REPAY') v.borrowingId = input.borrowingId;}
    const result = await api.preview(companyId, attempt.current, v); if (live.current) {setJob(result.job); setConfirmed(false);}
  }
  const done = job?.status === 'COMMITTED';
  return <div className="erp-movement" aria-busy={busy}>
    <section className="wf-panel" aria-label="보관·차용 현황"><div className="erp-list-head"><h2 className="wf-section-title">타사 소유 보관품 · 차용 현황</h2><button className="wf-btn" disabled={busy} onClick={() => void run(async()=>{if(processing&&!done)change({});if(!job){setSaleId('');if(!manual&&input.type==='REGISTER')change({quantity:'',warehouseId:''});}await refresh();})}>보관 현황 새로고침</button></div>
      <p className="wf-muted">소유 거래처·품목·창고별 현재 잔량입니다. 두 수량이 모두 0이면 표시하지 않습니다.</p>
      {!!balances.length && <div className="erp-table-scroll"><table className="erp-table">
        <thead><tr><th>소유 거래처</th><th>품목·창고</th><th>고객 소유 보관품</th><th>차용 미반환</th><th>처리</th></tr></thead>
        <tbody>{balances.map(([key,g])=><tr key={key}>
          <td>{g.lot.ownerName}</td><td>{g.lot.code} · {g.lot.name}<small className="erp-cell-note">{g.lot.warehouseName}</small></td>
          <td className="erp-number">{number(g.available/10000)}</td>
          <td className={g.borrowed?'erp-number erp-error':'erp-number'}>{number(g.borrowed/10000)}</td>
          <td>{g.available>0&&<button className="wf-btn" disabled={busy} onClick={()=>processGroup(key,'DELIVER')}>인도 등록</button>}
            {g.borrowed>0&&<button className="wf-btn" disabled={busy} onClick={()=>processGroup(key,'REPAY')}>현물 반환</button>}</td>
        </tr>)}</tbody>
      </table></div>}
      {data&&!balances.length&&<p>남은 보관품과 미반환 차용품이 없습니다.</p>}
    </section>
    <section className="wf-panel" aria-label="보관 처리 등록"><h2 className="wf-section-title">{labels[input.type]}</h2><form onSubmit={e => {e.preventDefault(); void run(preview);}}><fieldset disabled={busy || done} className="erp-form-fields">
      <label className="wf-field"><span>보관 처리유형</span><select className="wf-input" value={input.type} onChange={e => {setGroupKey('');setSaleId('');change({type:e.target.value as CustodyInput['type'],sourceId:undefined,lotId:'',borrowingId:'',itemId:'',ownerPartnerId:'',warehouseId:'',quantity:'',notes:'',reference:''});}}>{['REGISTER', 'DELIVER', 'REPAY', ...(input.sourceId ? ['CANCEL'] : [])].map(v => <option key={v} value={v}>{labels[v]}</option>)}</select></label>
      <label className="wf-field"><span>보관 처리일 *</span><input className="wf-input" type="date" required value={input.date} onChange={e => change({date: e.target.value})} /></label>
      {input.type==='REGISTER'&&<>
        {!manual&&<div className="erp-form-wide">
          <h3 className="wf-section-title">최근 출고 3건</h3>
          <p className="wf-muted">보관 가능한 출고 품목을 선택하면 반품과 기존 보관분을 뺀 전량이 입력됩니다. 일부만 보관할 때 수량을 변경하세요.</p>
          {loadingSales||busy&&!data?<p role="status">판매 출고를 조회하고 있습니다.</p>:salesError?<p role="alert" className="erp-error">{salesError} 상단에서 보관 현황을 새로고침해 주세요.</p>:
            !eligible.length?<p>조회된 보관 가능 출고가 없습니다.</p>:
            <div className="erp-custody-sales">{eligible.slice(0,3).map(row=>
              <button type="button" className="erp-item-option" aria-pressed={saleId===row.id} key={row.id} onClick={()=>selectSale(row)}>
                <strong>{row.partnerName} · {number(row.remaining)} {row.unit}</strong>
                <span>{row.code} · {row.name}</span><small>{row.date} · {row.documentNo} · {locations.get(row.warehouseId)}</small>
              </button>)}</div>}
        </div>}
        <label className="erp-active-field erp-form-wide"><input type="checkbox" checked={manual} onChange={e=>{
          setManual(e.target.checked);setSaleId('');change({itemId:'',ownerPartnerId:'',warehouseId:'',quantity:'',reference:'',notes:''});
        }}/>ERP 도입 전 판매분 직접 입력</label>
        <ErpPartnerPicker key={'item'+manual+pickerVersion} entity="품목" label="보관 품목 *" rows={activeItems} value={input.itemId||''} onSelect={itemId=>filterSale({itemId})}/>
        <ErpPartnerPicker key={'owner'+manual+pickerVersion} label="소유 거래처 *" rows={activePartners} value={input.ownerPartnerId||''} onSelect={ownerPartnerId=>filterSale({ownerPartnerId})}/>
        {manual?<label className="wf-field"><span>기존 판매 증빙번호 *</span><input className="wf-input" required maxLength={100} value={input.reference} onChange={e=>change({reference:e.target.value})}/></label>:
          <label className="wf-field"><span>기존 판매 증빙번호 *</span>
            <select className="wf-input" required value={sale?.id||''} onChange={e=>selectSale(matches.find(r=>r.id===e.target.value))}>
              <option value="">{matches.length?'판매 출고 선택':'조건에 맞는 보관 가능 출고가 없습니다'}</option>
              {matches.map(r=><option key={r.id} value={r.id}>{r.documentNo} · {r.date} · {r.partnerName} · {r.code} {r.name} · {number(r.remaining)} {r.unit} · {locations.get(r.warehouseId)} · {r.rowNo}행</option>)}
            </select>
          </label>}
        <label className="wf-field"><span>보관 창고 *</span><select className="wf-input" required disabled={!manual} value={input.warehouseId} onChange={e=>change({warehouseId:e.target.value})}>
          <option value="">{manual?'창고 선택':'출고 선택 시 자동 표시'}</option>{[...locations].map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select></label>
      </>}
      {input.type === 'DELIVER' && <label className="wf-field"><span>인도할 보관품 *</span><select className="wf-input" required value={input.lotId || ''} onChange={e => change({lotId: e.target.value,quantity:undefined})}><option value="">선택</option>{lots.map(l => <option key={l.id} value={l.id}>{l.ownerName} · {l.name} · {l.warehouseName} · {l.reference} · {l.date} · {number(l.availableQuantityScaled / 10000)}</option>)}</select></label>}
      {input.type === 'REPAY' && <label className="wf-field"><span>반환할 차용 건 *</span><select className="wf-input" required value={input.borrowingId || ''} onChange={e => change({borrowingId: e.target.value,quantity:undefined})}><option value="">선택</option>{loans.map(l => <option key={l.id} value={l.id}>{l.ownerName} → {l.buyerName} · {l.name} · {l.warehouseName} · {l.date} · {l.id.slice(-6)} · {number(l.outstandingQuantityScaled / 10000)}</option>)}</select></label>}
      {input.type !== 'CANCEL' && <div className="wf-field">
        <label htmlFor="custody-quantity">{input.type==='REGISTER'&&!manual?'보관 수량 (비우면 전량)':'보관 처리수량 *'}</label>
        <input id="custody-quantity" className="wf-input" required={input.type!=='REGISTER'||manual}
          disabled={processing && remaining == null} aria-invalid={!done && exceeds}
          aria-describedby={processing&&!done?'custody-quantity-help':undefined}
          placeholder={input.type==='REGISTER'&&sale?'기본 전량 '+number(sale.remaining)+' '+sale.unit:undefined}
          inputMode="decimal" value={quantity} onChange={e => change({quantity:e.target.value})} />
        {processing&&!done&&<div id="custody-quantity-help" className="erp-actions">
          {remaining==null?<small>먼저 처리할 건을 선택하세요.</small>:<>
            <small className={exceeds?'erp-error':'wf-muted'} aria-live="polite">
              {input.type==='DELIVER'?'인도 가능':'미반환'} {number(remaining)} · {exceeds?'남은 수량을 초과했습니다.':'일부만 처리하려면 수량을 변경하세요.'}
            </small>
            <button type="button" className="wf-btn" disabled={quantity===String(remaining)} onClick={()=>change({quantity:undefined})}>전량 입력</button>
          </>}
        </div>}
      </div>}
      <label className="wf-field"><span>{input.type==='REGISTER'&&!manual?'보관 처리 사유':'보관 처리 사유 *'}</span><input className="wf-input" required={input.type!=='REGISTER'||manual} placeholder={input.type==='REGISTER'&&!manual?'기존 판매분 보관':undefined} maxLength={500} value={input.notes} onChange={e => change({notes: e.target.value})} /></label>
      <div className="erp-actions"><button className="wf-btn wf-btn-primary" disabled={processing ? remaining==null||exceeds||!(Number(quantity)>0) : input.type==='REGISTER'&&!manual&&!sale}>보관 검증·미리보기</button></div>
    </fieldset></form>
      {input.type === 'REPAY' && <p className="wf-muted">차용한 품목·창고의 회사 소유 재고로 반환합니다. 반환 원가는 이동평균으로 계산하며 최초 평가금액과의 차이를 매출원가에 반영합니다.</p>}
      {job && <div aria-label="보관 처리 미리보기"><p>{labels[job.summary.type]} · {job.summary.ownerName} · {job.summary.name} · {job.summary.warehouseName} · {number(job.summary.quantity)}</p>
        {job.summary.notice && <p>{job.summary.notice}</p>}{job.summary.remaining != null && <p>처리 후 잔량 {number(job.summary.remaining)}</p>}
        {job.summary.actualCost != null && <p>실제 반환원가 {number(job.summary.actualCost)}원 · 평가금액 {number(job.summary.evaluationCost || 0)}원 · 원가 조정 {number(job.summary.costDifference || 0)}원</p>}
        {done ? <p role="status" className="erp-success">보관 원장 반영 완료</p> : <><label className="erp-active-field"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />소유 거래처·수량·재고 변동을 확인했습니다.</label><button className="wf-btn wf-btn-primary" disabled={busy || !confirmed} onClick={() => void run(async () => {const r = await api.commit(companyId, job); if (live.current) setJob(r.job); await refresh();})}>보관 처리 확정</button></>}
        <button className="wf-btn" disabled={busy} onClick={() => {if(!done){setJob(null);setConfirmed(false);return;}setGroupKey('');setSaleId('');resetPickers(v=>v+1);setManual(false);change({type:'REGISTER',itemId:'',ownerPartnerId:'',warehouseId:'',reference:'',quantity:'',notes:'',sourceId:undefined});}}>{done ? '새 보관 처리' : '입력 재검토'}</button></div>}
    </section>
    <details className="wf-panel"><summary className="wf-section-title">보관 처리 이력</summary><div className="erp-table-scroll"><table className="erp-table"><thead><tr><th>일자</th><th>처리</th><th>품목·소유자</th><th>수량</th><th>사유</th><th>취소</th></tr></thead><tbody>{data?.operations.toSorted((a, b) => b.input.date.localeCompare(a.input.date)).map(o => <tr key={o.id}><td>{o.input.date}</td><td>{labels[o.input.type]}{o.cancelledBy ? ' · 취소됨' : ''}</td><td>{o.summary.name} · {o.summary.ownerName}</td><td>{number(o.summary.quantity)}</td><td>{o.input.notes}</td><td>{o.input.type !== 'CANCEL' && !o.cancelledBy && <button className="wf-btn" disabled={busy} onClick={() => change({type: 'CANCEL', sourceId: o.id, notes: '', date: erpToday()})}>보관 처리 취소</button>}</td></tr>)}</tbody></table></div><p className="wf-muted">후속 거래가 연결된 처리는 먼저 후속 거래를 취소해야 합니다. 출고 매출의 취소·반품은 입출고 원장에서 처리합니다.</p></details>
    {error && <p role="alert" className="erp-error">{error}</p>}{busy && <p role="status">보관·차용 원장을 확인하고 있습니다.</p>}
  </div>;
}
