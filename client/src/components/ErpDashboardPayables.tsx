import {ErpPartnerPicker} from './ErpPartnerPicker';
import {Link} from 'react-router-dom';
import {erpPath} from '../utils/erpNavigation';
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

export function ErpDashboardPayables({dashboard}:{dashboard:ErpDashboard}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [partner,setPartner]=useState('');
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
  const duplicateNames=new Set<string>(), seen=new Map<string,string>();
  for(const row of due){
    if(seen.has(row.partnerName)&&seen.get(row.partnerName)!==row.partnerId)duplicateNames.add(row.partnerName);
    seen.set(row.partnerName,row.partnerId);
  }
  const norm=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/\s/g,'');
  const query=norm(search);
  const matches=due.filter(r=>partner?r.partnerId===partner:norm(r.partnerName+' '+r.code).includes(query));
  return <>
    <div className="ap-kpi">
      <div className="ap-heading">미지급금
        <button type="button" className="ap-detail" aria-haspopup="dialog"
          onClick={()=>{setPartner('');setSearch('');dialog.current?.showModal();}}>{count}곳 · 상세</button>
      </div>
      <Link className="erp-balance-link ap-open" to={erpPath('suppliers')} state={{dashboardMonth:dashboard.month}} title="오늘 기준 미지급 대금 관리">
        {totals.map(([c,n])=><b key={c}>{amount(n,c)}</b>)}
        <span className="erp-balance-action">미지급금 관리 <ChevronRight size={16} aria-hidden="true"/></span>
      </Link>
      <span className="ap-note">기준일 누적 · 부가세 포함</span>
    </div>
    <dialog className="ap-dialog" ref={dialog} aria-labelledby="ap-title">
      <div className="ap-header">
        <h3 id="ap-title">거래처별 미지급금</h3>
        <button type="button" className="wf-btn" aria-label="상세 닫기" onClick={()=>dialog.current?.close()}><X size={20} aria-hidden="true"/></button>
      </div>
      <div className="ap-body">
        <div className="ap-note">{dashboard.asOf} 기준 · 부가세 포함 · 전체 {count}곳</div>
        <ErpPartnerPicker filter label="미지급 거래처 검색" rows={[...new Map(due.map(r=>[r.partnerId,{id:r.partnerId,name:r.partnerName,code:r.code}])).values()]} value={partner} search={search} onSearch={setSearch} onSelect={setPartner}/>
        {!matches.length&&<div role="status">{due.length?'일치하는 거래처가 없습니다.':'남은 미지급금이 없습니다.'}</div>}
        {matches.map(r=><section className="ap-row" key={JSON.stringify([r.partnerId,r.currency])}>
          <div className="ap-heading"><h4>{r.partnerName} {duplicateNames.has(r.partnerName)&&r.code}</h4><b>{amount(r.payable,r.currency)}</b></div>
        </section>)}
      </div>
    </dialog>
  </>;
}
