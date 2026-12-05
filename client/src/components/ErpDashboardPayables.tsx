import {useEffect, useRef, useState} from 'react';
import {DashboardAmount} from './ErpDashboardAmount';
import {ChevronRight, X} from 'lucide-react';
import {erpFinance, erpMoney} from '../services/erpAccountService';
import type {ErpDashboard, PartnerMonthRow} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';
import './ErpDashboardPayables.css';

const amount = (value:number, currency:string) =>
  <DashboardAmount value={erpMoney(value,currency)} currency={currency}/>;

function summarize(rows:PartnerMonthRow[]) {
  const due = rows.filter(r=>r.payable>0)
    .sort((a,b)=>a.currency.localeCompare(b.currency)||b.payable-a.payable);
  const totals = new Map<string,number>();
  for (const row of due) {
    const total=(totals.get(row.currency)||0)+row.payable;
    if (!Number.isSafeInteger(total)) throw new Error('미지급 합계를 확인할 수 없습니다.');
    totals.set(row.currency,total);
  }
  if (!due.length) totals.set('KRW',0);
  return {due, totals:[...totals], count:new Set(due.map(r=>r.partnerId)).size};
}

export function ErpDashboardPayables({dashboard,onFinance}:{dashboard:ErpDashboard;onFinance:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [search,setSearch]=useState('');
  const [result,setResult]=useState<{source:ErpDashboard;summary?:ReturnType<typeof summarize>;error?:string}>();
  useEffect(()=>{
    let live=true;
    void erpFinance.partnerMonth(dashboard.companyId,dashboard.month).then(report=>{
      if(report.companyId!==dashboard.companyId || report.month!==dashboard.month || report.asOf!==dashboard.asOf)
        throw new Error('기준일이 변경되었습니다. 월별 조회를 다시 눌러 주세요.');
      if(live)setResult({source:dashboard,summary:summarize(report.rows)});
    }).catch(e=>{if(live)setResult({source:dashboard,error:getErrorMessage(e)});});
    return ()=>{live=false;};
  },[dashboard]);
  if(result?.source!==dashboard)return <div className="ap-kpi" role="status">미지급금 조회 중…</div>;
  if(!result.summary)return <div className="ap-kpi" role="alert">미지급금 조회 실패 · {result.error} 월별 조회로 다시 시도하세요.</div>;
  const {due,totals,count}=result.summary;
  const query=search.trim().toLowerCase();
  const matches=due.filter(r=>(r.partnerName+' '+r.code).toLowerCase().includes(query));
  return <>
    <button type="button" className="ap-kpi ap-open" aria-haspopup="dialog"
      onClick={()=>{setSearch('');dialog.current?.showModal();}}>
      <span className="ap-heading">미지급금 <span>{count}곳 · 상세 <ChevronRight size={16} aria-hidden="true"/></span></span>
      {totals.map(([c,n])=><b key={c}>{amount(n,c)}</b>)}
      <span className="ap-note">기준일 누적 · 부가세 포함</span>
    </button>
    <dialog className="ap-dialog" ref={dialog} aria-labelledby="ap-title">
      <div className="ap-header">
        <h3 id="ap-title">거래처별 미지급금</h3>
        <button type="button" className="wf-btn" aria-label="상세 닫기" onClick={()=>dialog.current?.close()}><X size={20} aria-hidden="true"/></button>
      </div>
      <div className="ap-body">
        <div className="ap-note">{dashboard.asOf} 기준 · 부가세 포함 · 전체 {count}곳</div>
        <div className="ap-total">{totals.map(([c,n])=><b key={c}>{amount(n,c)}</b>)}</div>
        <div className="ap-note">전월 잔액과 기초 이관액에 당월 매입을 더하고 실제 지급액을 뺀 금액입니다. 환급받을 금액은 별도로 관리합니다.</div>
        {count>1&&<input className="wf-input" type="search" aria-label="미지급 거래처 검색" placeholder="거래처명 또는 코드 검색" value={search} onChange={e=>setSearch(e.target.value)}/>}
        {!matches.length&&<div role="status">{due.length?'일치하는 거래처가 없습니다.':'남은 미지급금이 없습니다.'}</div>}
        {matches.map(r=><section className="ap-row" key={JSON.stringify([r.partnerId,r.currency])}>
          <div className="ap-heading"><h4>{r.partnerName} {r.code&&<span className="ap-note">· {r.code}</span>}</h4><b>{amount(r.payable,r.currency)}</b></div>
          <dl>{([['전월 잔액',r.openingPayable],['기초 이관',r.importedPayable],['당월 매입',r.purchases],['당월 순지급',r.paid]] as const)
            .map(([label,n])=><div key={label}><dt>{label}</dt><dd>{amount(n,r.currency)}</dd></div>)}</dl>
        </section>)}
      </div>
      <div className="ap-footer"><button type="button" className="wf-btn wf-btn-primary" onClick={()=>{dialog.current?.close();onFinance();}}>미수금·수금에서 지급 관리</button></div>
    </dialog>
  </>;
}
