import {ErpPartnerPicker} from './ErpPartnerPicker';
import {reportPartners,useErpPartners} from './useErpPartners';
import {ErpDecimalInput} from './ErpDecimalInput';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { erpFinance as api, erpMoney, erpToday } from '../services/erpAccountService';
import type { CollectionJob, SettlementReport } from '../services/erpAccountService';
import { allocateDeposit, deposits, outstanding, type Debt } from '../utils/erpReceivables';
import { getErrorMessage } from '../utils/errors';
import './ErpFinancePanel.css';

const money = (n:number,c:string) => erpMoney(n,c)+(c==='KRW'?'원':' '+c);

function DepositForm({companyId,report,debt,close,saved}:{
  companyId:string;report:SettlementReport;debt:Debt;close:()=>void;saved:(message:string)=>void;
}) {
  const [day,setDay]=useState(erpToday), [amount,setAmount]=useState(''), [method,setMethod]=useState('BANK');
  const [posting,setPosting]=useState(''), [notes,setNotes]=useState(''), [distinct,setDistinct]=useState(false);
  const [job,setJob]=useState<CollectionJob|null>(null), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const lock=useRef(false), attempt=useRef(crypto.randomUUID()), heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[]);
  const earliest=[day,report.lastDate||''].sort().at(-1)!;
  const date=posting||earliest;
  function reset(){setJob(null);setDistinct(false);setError('');attempt.current=crypto.randomUUID();}
  async function submit(){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try {
      if(job?.summary.canCommit){
        const result=await api.commitCollection(companyId,job);
        saved(debt.partnerName+' 입금 등록 완료 · 남은 미수금 '+money(result.job.summary.after,debt.currency));
        return;
      }
      const result=await api.previewCollection(companyId,attempt.current,{
        mode:'NEW',partnerId:debt.partnerId,currency:debt.currency,date,receivedDate:day,amount,method,
        notes:notes.trim()||'미수금 입금 확인',reference:'',confirmDistinct:distinct,lines:allocateDeposit(report,debt,amount)
      });
      setJob(result.job);
    } catch(e){setError(getErrorMessage(e));}
    finally{lock.current=false;setBusy(false);}
  }
  return <form className="ar-entry" onSubmit={e=>{e.preventDefault();void submit();}}>
    <h3 ref={heading} tabIndex={-1}>{debt.partnerName} 입금 등록</h3>
    <fieldset disabled={busy||!!job?.summary.canCommit} className="erp-form-fields" onChange={reset}>
      <label className="wf-field">입금일<input className="wf-input" type="date" required max={erpToday()} value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label className="wf-field">입금액 ({debt.currency==='KRW'?'원':debt.currency})<ErpDecimalInput className="wf-input" inputMode="decimal" required value={amount} onValue={raw =>setAmount(raw)}/></label>
      <details className="erp-form-wide"><summary>입금 방법·메모·원장 반영일</summary>
        <div className="erp-form-fields">
          <label className="wf-field">입금 방법<select className="wf-input" value={method} onChange={e=>setMethod(e.target.value)}>
            <option value="BANK">계좌이체</option><option value="CASH">현금</option><option value="CARD">카드</option><option value="OTHER">기타</option>
          </select></label>
          <label className="wf-field">메모<input className="wf-input" maxLength={500} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
          <label className="wf-field">원장 반영일<input className="wf-input" type="date" min={earliest} max={erpToday()} required value={date} onChange={e=>setPosting(e.target.value)}/></label>
        </div>
      </details>
    </fieldset>
    {date!==day&&<p>최근 거래일과 마감 상태를 확인해 주세요. 원장에는 {date}에 반영됩니다.</p>}
    {job&&!job.summary.canCommit&&<div role="alert" className="erp-notice">같은 날짜와 금액의 입금이 있습니다. 기존 입금은 다시 등록하지 마세요.
      <label className="erp-active-field"><input type="checkbox" disabled={busy} checked={distinct} onChange={e=>{setDistinct(e.target.checked);attempt.current=crypto.randomUUID();}}/>별도 입금임을 확인했습니다.</label>
    </div>}
    {job?.summary.canCommit&&<div role="status" className="erp-notice">{day} 입금 {money(job.summary.newReceipt,debt.currency)} · <strong>입금 후 잔액 {money(job.summary.after,debt.currency)}</strong>
      <details><summary>자동 배분 {job.summary.lines.length}건 확인</summary>{job.summary.lines.map(l=><p key={l.documentId}>{l.documentNo} · {money(l.amountMinor,debt.currency)}</p>)}</details>
    </div>}
    {error&&<p role="alert" className="erp-error">{error}</p>}
    <div className="erp-actions">
      <button className="wf-btn wf-btn-primary" disabled={busy||!!(job&&!job.summary.canCommit&&!distinct)}>{job?.summary.canCommit?'입금 확정':'입금액 확인'}</button>
      {job?.summary.canCommit&&<button type="button" className="wf-btn" disabled={busy} onClick={reset}>다시 입력</button>}
      <button type="button" className="wf-btn" disabled={busy} onClick={close}>닫기</button>
    </div>
  </form>;
}

const ReceiptTools=lazy(()=>import('./ErpFinanceTools').then(m=>({default:m.ReceiptTools})));
export function ErpFinancePanel({companyId,onDocument}:{companyId:string;onDocument:(source:string)=>void}) {
  const [tools,setTools]=useState(false);
  const [report,setReport]=useState<SettlementReport|null>(null), [debt,setDebt]=useState<Debt|null>(null);
  const [version,setVersion]=useState(0), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const [from,setFrom]=useState(''), [to,setTo]=useState(erpToday), [partner,setPartner]=useState('');
  useEffect(()=>{
    let live=true;
    void api.settlements(companyId,erpToday()).then(r=>{if(live)setReport(r);})
      .catch(e=>{if(live)setError(getErrorMessage(e));});
    return ()=>{live=false;};
  },[companyId,version]);
  function refresh(message=''){
    setDebt(null);setNotice(message);setError('');setReport(null);setVersion(v=>v+1);
  }
  const rows=report?outstanding(report):[], history=report?deposits(report):[];
  const directory=useErpPartners(companyId);
  const names=new Map<string,string>();
  for(const r of [...history,...rows])if(!names.has(r.partnerId))names.set(r.partnerId,r.partnerName);
  const invalid=!!to&&from>to;
  const visible=history.filter(r=>(!partner||r.partnerId===partner)&&r.day>=from&&(!to||r.day<=to));
  return <div className="erp-movement ar-simple">
    {notice&&<p role="status" className="erp-success">{notice}</p>}
    {error?<div role="alert" className="erp-error">{error} <button className="wf-btn" onClick={()=>refresh(notice)}>다시 조회</button></div>
      :!report?<p role="status">미수잔액과 입금내역을 조회하고 있습니다.</p>:<>
      <section className="wf-panel" aria-label="거래처별 미수금">
        <div className="ar-heading"><h2 className="wf-section-title">미수잔액</h2>
          <button className="wf-btn" disabled={!!debt} onClick={()=>refresh()}>새로고침</button></div>
        <p className="wf-muted">{report.asOf} 기준 · 부가세 포함 · 잔액이 있는 거래처만 표시합니다.</p>
        {debt&&<DepositForm companyId={companyId} report={report} debt={debt} close={()=>setDebt(null)} saved={message=>{setFrom('');setTo(erpToday());setPartner(debt.partnerId);refresh(message);}}/>}
        {!rows.length?<p>받을 미수금이 없습니다.</p>:<table aria-label="미수잔액" className="erp-table"><thead><tr><th>거래처</th><th className="erp-number">남은 미수금</th><th>입금</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.partnerId+':'+r.currency}><td>{r.partnerName}</td><td className="erp-number">{money(r.balance,r.currency)}</td>
            <td><button className="wf-btn" disabled={!!debt} onClick={()=>{setNotice('');setDebt(r);}}>입금 등록</button></td></tr>)}</tbody></table>}
      </section>
      <section className="wf-panel" aria-label="입금내역"><h2 className="wf-section-title">입금내역</h2>
        <div className="erp-form-fields">
          <label className="wf-field">입금 시작일<input className="wf-input" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label className="wf-field">입금 종료일<input className="wf-input" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
          <ErpPartnerPicker filter label="입금 거래처" rows={reportPartners(names,directory.rows)} loading={directory.loading} error={directory.error} value={partner} onSelect={setPartner}/>
          <div className="erp-actions"><button className="wf-btn" onClick={()=>{setFrom('');setTo(erpToday());setPartner('');}}>전체 조회</button></div>
        </div>
        <p className="wf-muted">실제 입금일 기준입니다. 완납한 거래처도 조회되며 즉시수금 출고와 취소된 입금은 제외합니다.</p>
        {invalid?<p role="alert">종료일을 시작일 이후로 선택해 주세요.</p>:!visible.length?<p role="status">해당 조건의 입금내역이 없습니다.</p>:
          <table aria-label="거래처별 입금내역" className="erp-table"><thead><tr><th>입금일</th><th>거래처</th><th className="erp-number">입금액</th></tr></thead>
            <tbody>{visible.map(r=><tr key={r.id}><td>{r.day}</td><td>{r.partnerName}</td><td className="erp-number">{money(r.amount,r.currency)}</td></tr>)}</tbody></table>}
      </section>
    </>}
    <details className="wf-panel" open={tools} onToggle={e=>setTools(e.currentTarget.open)}>
      <summary>입금 정정·명세서 출력</summary>
      {tools&&<Suspense fallback={<p role="status">입금내역을 확인하고 있습니다.</p>}><ReceiptTools companyId={companyId} onDocument={onDocument} onChanged={()=>{setDebt(null);setNotice('');setError('');setVersion(v=>v+1);}}/></Suspense>}
    </details>
  </div>;
}
