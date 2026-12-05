import {Fragment,useEffect,useRef,useState} from 'react';
import {erpFinance,erpMoney,erpToday} from '../services/erpAccountService';
import type {SupplierPayment,SupplierReport,SupplierRow,SupplierInput} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';

const methods:Record<string,string>={BANK:'계좌이체',CASH:'현금',CARD:'카드',OTHER:'기타'};
const names={OPENING:'기초 이관',PAY:'지급',RETURN:'환급 수령',CANCEL:'취소'};
const amounts=(opening:number,purchases:number,paid:number,balance:number,credit:number,currency:string)=>
  [opening,purchases,paid,balance,credit].map((n,i)=><td key={i} style={{textAlign:'right',whiteSpace:'nowrap',fontWeight:i===3?700:400}}>{erpMoney(n,currency)}</td>);

function SupplierEntry({companyId,row,onSaved,onBusy}:{companyId:string;row:SupplierRow;onSaved:()=>void;onBusy:(busy:boolean)=>void}) {
  const [date,setDate]=useState(erpToday),[amount,setAmount]=useState(''),[method,setMethod]=useState('BANK');
  const [notes,setNotes]=useState(''),[source,setSource]=useState<SupplierPayment|null>(null);
  const [mode,setMode]=useState<'PAY'|'RETURN'>(row.balance<0?'RETURN':'PAY');
  const [confirmed,confirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),attempt=useRef<{key:string;id:string}|null>(null);
  const type=source?'CANCEL':mode,currency=row.currency,scale=['KRW','JPY'].includes(currency)?1:100;
  const clean=amount.trim().replaceAll(',','');
  const valid=/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(amount.trim()) && (clean.split('.')[1]||'').replace(/0+$/,'').length<=(scale===1?0:2);
  const minor=Math.round(Number(clean)*scale);
  const delta=source?-source.paidMinor:mode==='PAY'?minor:-minor;
  const after=row.balance-delta-(source?.openingMinor||0);
  const ready=Boolean(date && date<=erpToday() && (source ? notes.trim() && date>=source.date : valid && Number.isSafeInteger(minor) && minor>0));
  const cancelled=new Set(row.history.map(h=>h.sourceId));
  function changeSource(next:SupplierPayment|null) {
    setSource(next);setNotes('');setAmount('');confirm(false);setError('');
  }
  async function save() {
    if (!ready || !confirmed || lock.current) return;
    const input:SupplierInput={partnerId:row.partnerId,currency,date,type,notes,...(source?{sourceId:source.id}:{method,amount:clean})};
    const key=JSON.stringify(input);
    if (attempt.current?.key!==key) attempt.current={key,id:crypto.randomUUID()};
    lock.current=true;setBusy(true);onBusy(true);setError('');
    try {
      await erpFinance.postSupplier(companyId,attempt.current.id,row.snapshot,input);
      onSaved();
    } catch(e) {setError(getErrorMessage(e)+' 처리 여부가 불분명하면 다시 조회해 지급 내역을 확인해 주세요.');}
    finally {lock.current=false;setBusy(false);onBusy(false);}
  }
  return <div style={{maxWidth:920,whiteSpace:'normal',textAlign:'left'}}>
    <h3>{row.partnerName} · {currency} · {names[type]} 등록</h3>
    <form onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
        {source && <p>{source.date} {names[source.type]} {erpMoney(Math.abs(source.openingMinor||source.paidMinor),currency)} {currency} 취소
          <button type="button" className="wf-btn" onClick={()=>changeSource(null)}>취소 입력 닫기</button></p>}
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(155px,1fr))',gap:12}} onChange={()=>confirm(false)}>
          <label className="wf-field">{source?'취소일':'지급·환급일'}<input className="wf-input" type="date" required min={source?.date||'2000-01-01'} max={erpToday()} value={date} onChange={e=>setDate(e.target.value)}/></label>
          {!source && <>
            <label className="wf-field">처리 구분<select className="wf-input" value={mode} onChange={e=>{setMode(e.target.value as typeof mode);setAmount('');}}>
              <option value="PAY">매입대금 지급</option><option value="RETURN">거래처 환급 수령</option>
            </select></label>
            <label className="wf-field">{mode==='PAY'?'지급액':'환급 수령액'} ({currency})<input className="wf-input" inputMode="decimal" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
            <label className="wf-field">지급·환급 방법<select className="wf-input" value={method} onChange={e=>setMethod(e.target.value)}>{Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          </>}
          <label className="wf-field">{source?'취소 사유 (필수)':'내부 메모 (선택)'}<input className="wf-input" required={!!source} maxLength={300} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        </div>
        {!source && (mode==='PAY'?row.balance>0:row.balance<0) && <button type="button" className="wf-btn" onClick={()=>{setAmount(String(Math.abs(row.balance)/scale));confirm(false);}}>잔액 전액 입력</button>}
        {ready ? <p role="status">반영 후 오늘 기준 <strong>{after<0?'환급 예정':'미지급잔액'} {erpMoney(Math.abs(after),currency)} {currency}</strong></p>
          : <p className="wf-muted">{source?'원거래일 이후의 취소일과 사유를 입력하세요.':'실제 처리일과 양수 금액을 입력하세요. 지급일 기준 잔액을 초과할 수 없습니다.'}</p>}
        <div className="erp-actions">
          <label className="erp-active-field"><input type="checkbox" checked={confirmed} disabled={!ready} onChange={e=>confirm(e.target.checked)}/>실제 처리 내역과 거래처·일자·금액을 확인했습니다.</label>
          <button type="submit" className="wf-btn wf-btn-primary" disabled={!ready||!confirmed||busy}>{busy?'저장 중…':names[type]+' 확정'}</button>
        </div>
        {error&&<p role="alert" className="erp-error">{error}</p>}
      </fieldset>
    </form>
    <h3>지급·환급 이력</h3>
    {!row.history.length?<p>등록된 지급 내역이 없습니다.</p>:<table className="erp-table" aria-label="지급·환급 이력">
      <thead><tr><th>처리일</th><th>구분</th><th>거래번호</th><th>방법</th><th>기초 이관</th><th>순지급 증감</th><th>내부 메모</th><th>정정</th></tr></thead>
      <tbody>{row.history.map(h=><tr key={h.id}><td>{h.date}</td><td>{names[h.type]}</td><td>{h.documentNo||'—'}</td><td>{h.openingMinor?'—':methods[h.method]}</td><td>{erpMoney(h.openingMinor,currency)}</td>
        <td>{erpMoney(h.paidMinor,currency)}</td><td style={{overflowWrap:'anywhere'}}>{h.notes}</td>
        <td>{h.type==='CANCEL'?'—':cancelled.has(h.id)?'취소됨':<button type="button" className="wf-btn" disabled={busy} onClick={()=>changeSource(h)}>취소 등록</button>}</td></tr>)}</tbody>
    </table>}
  </div>;
}

export function ErpSuppliers({companyId,onSaved}:{companyId:string;onSaved:()=>void}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[revision,reload]=useState(0);
  const [report,setReport]=useState<SupplierReport|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [search,setSearch]=useState(''),[onlyDue,setOnlyDue]=useState(false),[selected,select]=useState('');
  function refresh(){setReport(null);setError('');select('');reload(v=>v+1);}
  useEffect(()=>{
    if (!open) return;
    let live=true;
    void erpFinance.suppliers(companyId).then(r=>{if(live)setReport(r);}).catch(e=>{if(live)setError(getErrorMessage(e));});
    return ()=>{live=false;};
  },[companyId,open,revision]);
  const rows=(report?.rows||[]).filter(r=>(!onlyDue||r.balance>0)&&(r.code+' '+r.partnerName).toLowerCase().includes(search.trim().toLowerCase()));
  const totals=new Map<string,{opening:number;purchases:number;paid:number;due:number;credit:number}>();
  for (const r of rows) {
    const t=totals.get(r.currency)||{opening:0,purchases:0,paid:0,due:0,credit:0};
    t.opening+=r.opening;t.purchases+=r.purchases;t.paid+=r.paid;t.due+=Math.max(0,r.balance);t.credit+=Math.max(0,-r.balance);
    totals.set(r.currency,t);
  }
  return <section className="wf-panel" aria-label="매입대금·미지급금">
    <div className="erp-actions">
      <button type="button" className="wf-btn wf-btn-primary" disabled={busy} aria-expanded={open}
        onClick={()=>{refresh();setMessage('');setOpen(!open);}}>매입대금·미지급금{open?' 닫기':''}</button>
      <span className="wf-muted">거래처별 지급 등록 · 부분 지급 · 환급 수령 · 지급 취소</span>
    </div>
    {open&&<>
      <p><strong>기존에 지급한 금액도 실제 지급일로 등록해 주세요.</strong> 장부에 지급 기록이 없으면 미지급으로 표시됩니다. 은행 이체는 실행되지 않습니다.</p>
      <p className="wf-muted">기초 미지급금과 오늘까지의 부가세 포함 순매입 합계에서 순지급을 차감합니다. 매입 반품으로 돌려받을 금액은 환급 예정으로 구분합니다. 매출 미수금과 상계하지 않습니다.</p>
      <div className="erp-actions">
        <label>매입 거래처 검색 <input className="wf-input" type="search" disabled={busy} value={search} placeholder="거래처명 또는 코드" onChange={e=>{setSearch(e.target.value);select('');}}/></label>
        <label className="erp-active-field"><input type="checkbox" disabled={busy} checked={onlyDue} onChange={e=>{setOnlyDue(e.target.checked);select('');}}/>미지급 거래처만</label>
        <button type="button" className="wf-btn" disabled={busy} onClick={()=>{setMessage('');refresh();}}>지급 내역 다시 조회</button>
      </div>
      {report&&<OpeningEntry companyId={companyId} report={report} busy={busy} onBusy={setBusy} onSaved={()=>{setMessage('기초 미지급금을 이관했습니다.');refresh();onSaved();}}/>}
      {message&&<p className="erp-success" role="status">{message}</p>}
      {error?<p className="erp-error" role="alert">{error}</p>:!report?<p role="status">지급 내역을 조회하고 있습니다.</p>:!rows.length?<p>해당 매입·지급 내역이 없습니다.</p>:
        <div className="erp-table-scroll"><table className="erp-table" aria-label="거래처별 매입대금">
          <caption>{report.asOf} 기준 누적 · 통화별 합계</caption>
          <thead><tr><th>거래처</th><th>통화</th><th>기초 미지급</th><th>매입액</th><th>순지급액</th><th>미지급잔액</th><th>환급 예정</th><th>지급 관리</th></tr></thead>
          <tbody>
            {[...totals].map(([currency,t])=><tr key={currency} style={{background:'#f4edf5'}}><th scope="row">조회 합계</th><td>{currency}</td>{amounts(t.opening,t.purchases,t.paid,t.due,t.credit,currency)}<td/></tr>)}
            {rows.map(r=>{
              const id=r.partnerId+'/'+r.currency;
              return <Fragment key={id}><tr><th scope="row">{r.partnerName} <small>{r.code}</small></th><td>{r.currency}</td>
                {amounts(r.opening,r.purchases,r.paid,Math.max(0,r.balance),Math.max(0,-r.balance),r.currency)}
                <td>{r.snapshot?<button type="button" className="wf-btn" disabled={busy} aria-expanded={selected===id} onClick={()=>{select(selected===id?'':id);setMessage('');}}>{selected===id?'입력 닫기':'지급 등록·이력'}</button>:'거래처 연결 확인 필요'}</td></tr>
                {selected===id&&<tr><td colSpan={8}><SupplierEntry companyId={companyId} row={r} onBusy={setBusy} onSaved={()=>{setMessage(r.partnerName+' 처리 내역을 저장했습니다.');refresh();onSaved();}}/></td></tr>}
              </Fragment>;
            })}
          </tbody>
        </table></div>}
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
          <label className="wf-field">기초 미지급잔액<input className="wf-input" inputMode="decimal" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
          <label className="wf-field">이관 메모 (선택)<input className="wf-input" maxLength={300} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        </div>
        {existing!==0&&<p role="alert">이미 {erpMoney(existing,currency)} {currency} 이관했습니다. 정정은 지급 등록·이력에서 기존 이관을 취소한 후 진행하세요.</p>}
        <div className="erp-actions">
          <label className="erp-active-field"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>기존 매입과 중복되지 않는 미지급잔액임을 확인했습니다.</label>
          <button className="wf-btn wf-btn-primary" disabled={!confirmed||!partner||!date||!amount||!!existing} type="submit">기초 미지급금 이관 확정</button>
        </div>
        {error&&<p role="alert" className="erp-error">{error}</p>}
      </fieldset>
    </form>
  </details>;
}
