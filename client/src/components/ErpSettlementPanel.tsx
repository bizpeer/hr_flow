import { useEffect, useRef, useState } from 'react';
import { erpFinance as api, erpMoney as money, erpToday } from '../services/erpAccountService';
import type { CollectionTarget, SettlementJob, SettlementReport } from '../services/erpAccountService';
import { getErrorMessage } from '../utils/errors';

export function ErpSettlementPanel({companyId,refreshKey,onCollect}:{companyId:string;refreshKey:number;onCollect:(target:CollectionTarget)=>void}){
  const [asOf,setAsOf]=useState(erpToday),[partner,setPartner]=useState('');
  const [report,setReport]=useState<SettlementReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [input,setInput]=useState({sourceId:'',date:erpToday(),notes:''});
  const [job,setJob]=useState<SettlementJob|null>(null),[confirmed,setConfirmed]=useState(false);
  const attempt=useRef(crypto.randomUUID()),epoch=useRef(0),lock=useRef(false);
  const editor=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    let active=true;
    const id=++epoch.current;
    setInput({sourceId:'',date:erpToday(),notes:''});
    setBusy(true);setError('');setReport(null);setJob(null);setConfirmed(false);
    void api.settlements(companyId,erpToday()).then(r=>{if(active&&id===epoch.current){setReport(r);setAsOf(r.asOf);}})
      .catch(e=>{if(active&&id===epoch.current)setError(getErrorMessage(e));})
      .finally(()=>{if(active&&id===epoch.current)setBusy(false);});
    return ()=>{active=false;};
  },[companyId,refreshKey]);
  useEffect(()=>{if(input.sourceId)editor.current?.focus();},[input.sourceId]);
  function change(patch:Partial<typeof input>){
    setInput(v=>({...v,...patch}));setJob(null);setConfirmed(false);setError('');attempt.current=crypto.randomUUID();
  }
  async function run(work:(id:number)=>Promise<void>){
    if(busy||lock.current)return;
    const id=++epoch.current;lock.current=true;setBusy(true);setError('');
    try{await work(id);}catch(e){if(id===epoch.current)setError(getErrorMessage(e));}
    finally{lock.current=false;if(id===epoch.current)setBusy(false);}
  }
  async function reload(id:number){const r=await api.settlements(companyId,asOf);if(id===epoch.current)setReport(r);}
    const receiptIds=new Set(report?.receipts.filter(r=>r.partnerId===partner).map(r=>r.id));
  const partners=[...new Map(report?.summaries.map(row=>[row.partnerId,row.partnerName])).entries()];
  return <section className="wf-panel erp-settlements" aria-label="수금 배분" aria-busy={busy}>
    <h2 className="wf-section-title">수금 배분</h2>
    <form onSubmit={e=>{e.preventDefault();void run(reload);}}><fieldset disabled={busy||!!input.sourceId} className="erp-form-fields">
      <label className="wf-field"><span>배분 조회 기준일</span><input className="wf-input" type="date" required value={asOf} onChange={e=>{setAsOf(e.target.value);setReport(null);}} /></label>
      <label className="wf-field"><span>배분 조회 거래처</span><select className="wf-input" value={partner} onChange={e=>setPartner(e.target.value)}><option value="">전체 거래처</option>{partners.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <button className="wf-btn">수금 배분 조회</button>
    </fieldset></form>
    {report&&<>
      <div className="erp-table-scroll"><table className="erp-table"><caption>수금별 배분 현황</caption><thead><tr><th>수금일·참조번호</th><th>거래처·통화</th><th>원수금액</th><th>배분액</th><th>원수금 미배분액</th><th>처리</th></tr></thead><tbody>{report.receipts.filter(r=>!partner||r.partnerId===partner).map(r=><tr key={r.id}><td>{r.date}<small className="erp-cell-note">{r.reference||r.id}</small></td><td>{r.partnerName} · {r.currency}</td>{(['amount','allocated','available'] as const).map(key=><td key={key} className="erp-number">{money(r[key],r.currency)}</td>)}<td>{r.cancelled?'취소된 수금':<button className="wf-btn" disabled={busy||r.allocatable<=0} onClick={()=>onCollect({partnerId:r.partnerId,currency:r.currency,receiptId:r.id})}>문서에 배분</button>}</td></tr>)}</tbody></table></div>
    <details><summary>수금 배분·해제 이력</summary><div className="erp-table-scroll"><table className="erp-table"><thead><tr><th>적용일·거래처</th><th>출고 문서별 배분액</th><th>상태·사유</th><th>처리</th></tr></thead><tbody>{report?.allocations.filter(a=>!partner||receiptIds.has(a.receiptId)).map(a=><tr key={a.id}><td>{a.date} · {a.partnerName}</td><td>{a.lines.map(l=><div key={l.documentId}>{l.documentNo} · {money(l.amountMinor,a.currency)} {a.currency}</div>)}</td><td>{a.receiptCancelled?'원수금 취소':a.released?'배분 해제':'배분 중'}<small className="erp-cell-note">{a.notes}{a.released&&` · 해제 ${a.releaseDate}: ${a.releaseNotes}`}</small></td><td>{a.active&&<button className="wf-btn" disabled={busy} onClick={()=>change({sourceId:a.id,date:erpToday(),notes:''})}>배분 해제</button>}</td></tr>)}</tbody></table></div></details>
    </>}
    {input.sourceId&&<div className="erp-document-preview">
      <h3 ref={editor} tabIndex={-1}>배분 해제</h3>
      <p>선택한 배분 전체를 해제합니다. 원수금은 유지됩니다.</p>
      {!job?<form onSubmit={e=>{e.preventDefault();void run(async id=>{
        const r=await api.previewSettlement(companyId,attempt.current,{type:'RELEASE',sourceId:input.sourceId,date:input.date,notes:input.notes});
        if(id===epoch.current)setJob(r.job);
      });}}><fieldset className="erp-form-fields" disabled={busy}>
        <label className="wf-field">해제 적용일<input className="wf-input" required type="date" value={input.date} onChange={e=>change({date:e.target.value})}/></label>
        <label className="wf-field">해제 사유<input className="wf-input" required minLength={3} maxLength={500} value={input.notes} onChange={e=>change({notes:e.target.value})}/></label>
        <button className="wf-btn">배분 해제 미리보기</button>
      </fieldset></form>:job.status==='COMMITTED'?<p role="status">배분을 해제했습니다.</p>:<>
        <p>{job.summary.partnerName} · {job.input.date} · {job.input.notes}</p>
        {job.summary.lines?.map(l=><p key={l.documentId}>{l.documentNo} · {money(l.amountMinor,job.summary.currency)} {job.summary.currency}</p>)}
        <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>문서·금액·적용일을 확인했습니다.</label>
        <button className="wf-btn wf-btn-primary" disabled={busy||!confirmed} onClick={()=>void run(async id=>{
          const r=await api.commitSettlement(companyId,job);
          if(id===epoch.current){setJob(r.job);setReport(null);await reload(id);}
        })}>배분 해제 확정</button>
      </>}
      <button className="wf-btn" disabled={busy} onClick={()=>change({sourceId:''})}>닫기</button>
    </div>}
    {error&&<p role="alert" className="erp-error">{error}</p>}
  </section>;
}
