import {ErpDecimalInput} from './ErpDecimalInput';
import {useEffect,useRef,useState} from 'react';
import {erpFinance,erpMoney,erpToday} from '../services/erpAccountService';
import type {SupplierPayment,SupplierReport,SupplierRow,SupplierInput} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';
import {supplierHistory,unpaidSuppliers} from '../utils/erpPayables';
import './ErpFinancePanel.css';

const methods:Record<string,string>={BANK:'계좌이체',CASH:'현금',CARD:'카드',OTHER:'기타'};
const names={OPENING:'기초 이관',PAY:'지급',RETURN:'환급 수령',CANCEL:'취소'};
const unit=(currency:string)=>currency==='KRW'?'원':currency;
const money=(value:number,currency:string)=>erpMoney(value,currency)+(currency==='KRW'?'원':' '+currency);
const keyOf=(r:SupplierRow)=>JSON.stringify([r.partnerId,r.currency]);
type Selection={row:SupplierRow;source?:SupplierPayment};

function SupplierEntry({companyId,row,source,onSaved,onBusy,close}:Selection&{
  companyId:string;onSaved:(message:string)=>void;onBusy:(busy:boolean)=>void;close:()=>void;
}) {
  const [date,setDate]=useState(erpToday),[amount,setAmount]=useState(''),[method,setMethod]=useState('BANK');
  const [notes,setNotes]=useState(''),[review,setReview]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[]);
  const lock=useRef(false),attempt=useRef<{key:string;id:string}|null>(null);
  const type=source?'CANCEL':row.balance<0?'RETURN':'PAY',currency=row.currency,scale=['KRW','JPY'].includes(currency)?1:100;
  const clean=amount.trim().replaceAll(',','');
  const valid=/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(amount.trim()) && (clean.split('.')[1]||'').replace(/0+$/,'').length<=(scale===1?0:2);
  const minor=Math.round(Number(clean)*scale);
  const delta=source?-source.paidMinor:type==='PAY'?minor:-minor;
  const after=row.balance-delta-(source?.openingMinor||0);
  const remaining=(after<0?'환급 예정액 ':'미지급잔액 ')+money(Math.abs(after),currency);
  const ready=Boolean(date && date<=erpToday() && (source ? notes.trim() && date>=source.date : valid && Number.isSafeInteger(minor) && minor>0 && minor<=Math.abs(row.balance)));
  async function submit(){
    if(!ready||lock.current)return;
    if(!review){setReview(true);return;}
    const input:SupplierInput={partnerId:row.partnerId,currency,date,type,notes,...(source?{sourceId:source.id}:{method,amount:clean})};
    const key=JSON.stringify(input);
    if(attempt.current?.key!==key)attempt.current={key,id:crypto.randomUUID()};
    lock.current=true;setBusy(true);onBusy(true);setError('');
    try{
      await erpFinance.postSupplier(companyId,attempt.current.id,row.snapshot,input);
      onSaved(row.partnerName+' '+names[type]+' 완료 · '+remaining);
    }catch(e){setError(getErrorMessage(e)+' 처리 여부가 불분명하면 새로고침하여 내역을 확인하세요.');}
    finally{lock.current=false;setBusy(false);onBusy(false);}
  }
  return <form className="ar-entry" onSubmit={e=>{e.preventDefault();void submit();}}>
    <h3 ref={heading} tabIndex={-1}>{row.partnerName} · {names[type]} 등록</h3>
    {source&&<p>{source.date} {names[source.type]} {money(Math.abs(source.openingMinor||source.paidMinor),currency)} 취소</p>}
    <fieldset disabled={busy||review} className="erp-form-fields" onChange={()=>setError('')}>
      <label className="wf-field">{source?'취소일':type==='PAY'?'지급일':'환급일'}<input className="wf-input" type="date" required min={source?.date||'2000-01-01'} max={erpToday()} value={date} onChange={e=>setDate(e.target.value)}/></label>
      {source?<label className="wf-field">취소 사유 (필수)<input className="wf-input" required maxLength={300} value={notes} onChange={e=>setNotes(e.target.value)}/></label>:<>
        <label className="wf-field">{type==='PAY'?'지급액':'환급 수령액'} ({unit(currency)})<ErpDecimalInput className="wf-input" inputMode="decimal" required value={amount} onValue={raw =>setAmount(raw)}/></label>
        <button type="button" className="wf-btn" onClick={()=>{setAmount(String(Math.abs(row.balance)/scale));setError('');}}>잔액 전액 입력</button>
        <details className="erp-form-wide"><summary>지급 방법·메모</summary>
          <div className="erp-form-fields">
            <label className="wf-field">처리 방법<select className="wf-input" value={method} onChange={e=>setMethod(e.target.value)}>{Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
            <label className="wf-field">내부 메모 (선택)<input className="wf-input" maxLength={300} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
          </div>
        </details>
      </>}
    </fieldset>
    {!source&&amount&&!ready&&<p role="alert" className="erp-error">처리일과 금액을 확인하세요. 금액은 0보다 크고 잔액 이하여야 합니다.</p>}
    {ready&&<p role="status" className="erp-notice">{date} · {names[type]} {money(source?Math.abs(source.openingMinor||source.paidMinor):minor,currency)} · <strong>처리 후 {remaining}</strong></p>}
    {review&&<p>실제 처리한 내역이 맞으면 확정하세요. 은행 이체는 실행되지 않습니다.</p>}
    {error&&<p role="alert" className="erp-error">{error}</p>}
    <div className="erp-actions">
      <button type="submit" className="wf-btn wf-btn-primary" disabled={!ready||busy}>{busy?'저장 중…':names[type]+(review?' 확정':' 확인')}</button>
      {review&&<button type="button" className="wf-btn" disabled={busy} onClick={()=>setReview(false)}>다시 입력</button>}
      <button type="button" className="wf-btn" disabled={busy} onClick={close}>닫기</button>
    </div>
  </form>;
}

export function ErpSuppliers({companyId}:{companyId:string}) {
  const [busy,setBusy]=useState(false),[revision,reload]=useState(0);
  const [report,setReport]=useState<SupplierReport|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [selected,select]=useState<Selection|null>(null);
  const [from,setFrom]=useState(''),[to,setTo]=useState(erpToday),[partner,setPartner]=useState('');
  const [history,setHistory]=useState(false);
  const [limit,setLimit]=useState(50),[auditKey,setAuditKey]=useState('');
  function refresh(notice=''){
    setMessage(notice);setReport(null);setError('');select(null);setAuditKey('');setLimit(50);reload(v=>v+1);
  }
  useEffect(()=>{
    let live=true;
    void erpFinance.suppliers(companyId).then(r=>{if(live)setReport(r);}).catch(e=>{if(live)setError(getErrorMessage(e));});
    return ()=>{live=false;};
  },[companyId,revision]);
  const rows=report?.rows||[],due=unpaidSuppliers(rows),credits=rows.filter(r=>r.balance<0);
  const audit=rows.find(r=>keyOf(r)===auditKey);
  const suppliers=[...new Map(rows.filter(r=>r.partnerId).map(r=>[r.partnerId,r])).values()]
    .sort((a,b)=>a.partnerName.localeCompare(b.partnerName,'ko'));
  const invalid=!!to&&from>to;
  const payments=supplierHistory(rows,from,to,partner);
  function start(row:SupplierRow,source?:SupplierPayment){setMessage('');select({row,source});}
  return <section className="erp-movement ar-simple" aria-label="매입대금·미지급금">
    {message&&<p className="erp-success" role="status">{message}</p>}
    {error?<p className="erp-error" role="alert">{error} <button className="wf-btn" onClick={()=>refresh(message)}>다시 조회</button></p>:!report?<p role="status">미지급잔액과 지급내역을 조회하고 있습니다.</p>:<>
      <section className="wf-panel">
        <div className="ar-heading"><h2 className="wf-section-title">미지급잔액</h2>
          <button className="wf-btn" disabled={busy} onClick={()=>refresh()}>새로고침</button></div>
        <p className="wf-muted">{report.asOf} 기준 · 부가세 포함 · 지급할 잔액이 있는 거래처만 표시합니다.</p>
        {selected&&<SupplierEntry companyId={companyId} {...selected} onBusy={setBusy} close={()=>select(null)}
          onSaved={notice=>{setFrom('');setTo(erpToday());setPartner(selected.row.partnerId);refresh(notice);}}/>}
        {!due.length?<p>남은 미지급금이 없습니다.</p>:<table className="erp-table" aria-label="미지급잔액">
          <thead><tr><th>거래처</th><th className="erp-number">남은 미지급금</th><th>지급</th></tr></thead>
          <tbody>{due.map(r=><tr key={keyOf(r)}><td><button className="wf-btn" disabled={busy||!!selected||!r.snapshot} onClick={()=>start(r)}>{r.partnerName}</button></td>
            <td className="erp-number"><button className="wf-btn" disabled={busy||!!selected||!r.snapshot} onClick={()=>start(r)}>{money(r.balance,r.currency)}</button></td>
            <td>{r.snapshot?<button className="wf-btn" disabled={busy||!!selected} onClick={()=>start(r)}>지급 등록</button>:'거래처 연결 필요'}</td></tr>)}</tbody>
        </table>}
      </section>
      <button type="button" className="wf-btn" aria-expanded={history} onClick={()=>setHistory(v=>!v)}>{history?'지급내역 접기':'지급내역 조회'}</button>
      {history&&<section className="wf-panel" aria-label="지급내역">
        <h2 className="wf-section-title">지급내역</h2>
        <div className="erp-form-fields" onChange={()=>setLimit(50)}>
          <label className="wf-field">지급 시작일<input className="wf-input" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label className="wf-field">지급 종료일<input className="wf-input" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
          <label className="wf-field">지급 거래처<select className="wf-input" value={partner} onChange={e=>setPartner(e.target.value)}>
            <option value="">전체 거래처</option>{suppliers.map(r=><option key={r.partnerId} value={r.partnerId}>{r.partnerName} · {r.code}</option>)}
          </select></label>
          <div className="erp-actions"><button className="wf-btn" onClick={()=>{setFrom('');setTo(erpToday());setPartner('');setLimit(50);}}>전체 조회</button></div>
        </div>
        <p className="wf-muted">완납 거래처와 입고 시 지급한 금액도 포함합니다. 기초 이관·환급·취소된 지급은 제외합니다.</p>
        {invalid?<p role="alert">종료일을 시작일 이후로 선택해 주세요.</p>:!payments.length?<p role="status">해당 조건의 지급내역이 없습니다.</p>:<>
          <table className="erp-table" aria-label="거래처별 지급내역"><thead><tr><th>지급일</th><th>거래처</th><th className="erp-number">지급액</th></tr></thead>
            <tbody>{payments.slice(0,limit).map(p=><tr key={p.id}><td>{p.date}</td><td>{p.partnerName}</td><td className="erp-number">{money(p.paidMinor,p.currency)}</td></tr>)}</tbody>
          </table>
          {limit<payments.length&&<button className="wf-btn" onClick={()=>setLimit(v=>v+50)}>더 보기 ({limit}/{payments.length})</button>}
        </>}
      </section>}
      <section className="wf-panel" aria-label="기타 지급 관리">
        {!!credits.length&&<details><summary>환급받을 금액 ({credits.length}건)</summary>
          {credits.map(r=><p key={keyOf(r)}>{r.partnerName} · {money(-r.balance,r.currency)} <button className="wf-btn" disabled={busy||!!selected||!r.snapshot} onClick={()=>start(r)}>환급 수령 등록</button></p>)}
        </details>}
        <details><summary>정정·취소 및 전체 처리 이력</summary>
          <label className="wf-field">정정 거래처·통화<select className="wf-input" value={auditKey} onChange={e=>setAuditKey(e.target.value)}>
            <option value="">선택</option>{rows.filter(r=>r.history.length).map(r=><option key={keyOf(r)} value={keyOf(r)}>{r.partnerName} · {r.code} · {unit(r.currency)}</option>)}
          </select></label>
          {audit&&<div className="erp-table-scroll"><table className="erp-table" aria-label="전체 처리 이력">
            <thead><tr><th>처리일</th><th>구분</th><th>금액</th><th>거래번호·방법·메모</th><th>정정</th></tr></thead>
            <tbody>{audit.history.map(h=><tr key={h.id}><td>{h.date}</td><td>{names[h.type]}</td><td>{money(h.openingMinor||h.paidMinor,audit.currency)}</td>
              <td>{[h.documentNo,!h.openingMinor&&methods[h.method],h.notes].filter(Boolean).join(' · ')}</td>
              <td>{h.type==='CANCEL'?'—':h.cancelled?'취소됨':<button className="wf-btn" disabled={busy||!!selected||!audit.snapshot} onClick={()=>start(audit,h)}>취소 등록</button>}</td></tr>)}</tbody>
          </table></div>}
        </details>
        <OpeningEntry companyId={companyId} report={report} busy={busy||!!selected} onBusy={setBusy} onSaved={()=>refresh('기초 미지급금을 이관했습니다.')}/>
      </section>
    </>}
  </section>;
}

function OpeningEntry({companyId,report,busy,onBusy,onSaved}:{companyId:string;report:SupplierReport;busy:boolean;onBusy:(value:boolean)=>void;onSaved:()=>void}) {
  const [id,setId]=useState(''),[date,setDate]=useState(''),[currency,setCurrency]=useState('KRW');
  const [amount,setAmount]=useState(''),[notes,setNotes]=useState(''),[confirmed,confirm]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),attempt=useRef(crypto.randomUUID());
  const partner=report.partnersForOpening?.find(p=>p.id===id);
  const existing=report.rows.find(r=>r.partnerId===id && r.currency===currency)?.opening||0;
  async function save(){
    if(lock.current||busy||!partner||!confirmed||existing)return;
    lock.current=true;onBusy(true);setError('');
    try{
      await erpFinance.postSupplier(companyId,attempt.current,partner.snapshot,{type:'OPENING',partnerId:id,currency,date,amount,notes,confirmed});
      onSaved();
    }catch(e){setError(getErrorMessage(e));}finally{lock.current=false;onBusy(false);}
  }
  return <details style={{marginBlock:16}}>
    <summary style={{cursor:'pointer',fontWeight:600}}>기초 미지급금 이관</summary>
    <p>기존 장부에 포함되지 않은 이관 기준일의 미지급잔액만 거래처·통화별로 한 번 입력하세요. 재고, 당월 매입액, 지급액은 변하지 않습니다. 거래처가 없으면 먼저 거래처 관리에서 등록하세요.</p>
    <form onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12}}
          onChange={()=>{confirm(false);setError('');attempt.current=crypto.randomUUID();}}>
          <label className="wf-field">기초 미지급 거래처<select className="wf-input" required value={id} onChange={e=>setId(e.target.value)}>
            <option value="">거래처 선택</option>{report.partnersForOpening?.map(p=><option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}
          </select></label>
          <label className="wf-field">미지급 이관 기준일<input className="wf-input" type="date" required min="2000-01-01" max={report.asOf} value={date} onChange={e=>setDate(e.target.value)}/></label>
          <label className="wf-field">이관 통화<select className="wf-input" value={currency} onChange={e=>setCurrency(e.target.value)}>{['KRW','USD','EUR','JPY','CNY'].map(c=><option key={c}>{c}</option>)}</select></label>
          <label className="wf-field">기초 미지급잔액<ErpDecimalInput className="wf-input" inputMode="decimal" required value={amount} onValue={raw =>setAmount(raw)}/></label>
          <label className="wf-field">이관 메모 (선택)<input className="wf-input" maxLength={300} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        </div>
        {existing!==0&&<p role="alert">이미 {erpMoney(existing,currency)} {currency} 이관했습니다. 정정은 정정·취소 및 전체 처리 이력에서 기존 이관을 취소한 후 진행하세요.</p>}
        <div className="erp-actions">
          <label className="erp-active-field"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>기존 매입과 중복되지 않는 미지급잔액임을 확인했습니다.</label>
          <button className="wf-btn wf-btn-primary" disabled={!confirmed||!partner||!date||!amount||!!existing} type="submit">기초 미지급금 이관 확정</button>
        </div>
        {error&&<p role="alert" className="erp-error">{error}</p>}
      </fieldset>
    </form>
  </details>;
}
