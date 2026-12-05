import {ErpDashboardDetail} from './ErpDashboardDetail';
import {detailTitles,detailTotal,isDetail,type DetailKind} from '../utils/erpDashboardDetail';
import { Link, useSearchParams } from 'react-router-dom';
import { erpPath } from '../utils/erpNavigation';
import {DashboardAmount,DashboardUnit} from './ErpDashboardAmount';
import {ErpDashboardPayables} from './ErpDashboardPayables';
import {ErpFinanceExportButtons} from './ErpFinanceExportButtons';
import {ErpReviewInboxPanel} from './ErpReviewInboxPanel';
import {ErpChangeReviewPanel} from './ErpChangeReviewPanel';
import {useEffect,useState} from 'react';
import {Boxes,TrendingUp,ShoppingCart,Wallet,RefreshCw,ChevronRight} from 'lucide-react';
import {erpFinance as api,erpMoney as money,erpToday} from '../services/erpAccountService';
import type {DashboardTrade,ErpDashboard} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';
const number=(value:number)=>value.toLocaleString('ko-KR',{maximumFractionDigits:4});
const kinds:Record<string,string>={SALE:'출고',PURCHASE:'입고',SALES_RETURN:'판매반품',PURCHASE_RETURN:'매입반품',CANCEL:'취소',OPENING_RECEIVABLE:'기초미수 이관'};
function Trades({title,rows,count}:{title:string;rows:DashboardTrade[];count:number}){return <section className="wf-panel"><h3 className="wf-section-title">{title}</h3><p className="wf-muted">총 {count}건 · 최근 최대 100건 · 취소·반품은 적용일에 차감합니다.</p><div className="erp-table-scroll" tabIndex={0} aria-label={`${title} 표 가로 스크롤`}><table className="erp-table erp-dashboard-table"><caption>{title} 상세</caption><thead><tr><th>일자·문서</th><th>거래회사</th><th>유형</th><th>공급가액</th><th>부가세</th><th>합계</th><th>원화 공급가액</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.date}<small className="erp-cell-note">{r.documentNo}</small></td><td>{r.partnerName}</td><td>{kinds[r.kind]||r.kind}</td>{(['supply','tax','gross'] as const).map(k=><td className="erp-number" key={k}><DashboardAmount value={money(r[k],r.currency)} currency={r.currency}/></td>)}<td className="erp-number">{number(r.amountKRW)}원</td></tr>)}</tbody></table></div>{!rows.length&&<p>해당 월의 내역이 없습니다.</p>}</section>;}
export function ErpDashboardPanel({companyId,onFinance,onLedger,onHistory,initialUnreviewed=false,initialInbox=false}:{companyId:string;onFinance:()=>void;onLedger:()=>void;onHistory:()=>void;initialUnreviewed?:boolean;initialInbox?:boolean}){
  const [params,setParams]=useSearchParams();
  const [month,setMonth]=useState(()=>{
    const current=erpToday().slice(0,7), saved=params.get('month')||'';
    return /^20\d{2}-(0[1-9]|1[0-2])$/.test(saved)&&saved<=current?saved:current;
  }),[data,setData]=useState<ErpDashboard|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
  const [inboxOpen,setInboxOpen]=useState(initialInbox);
  const [request,setRequest]=useState(()=>({month}));
  useEffect(()=>{
    // A late response from an earlier month must never replace the selected report or its export.
    let active=true;
    void api.dashboard(companyId,request.month).then(report=>{
      if(active)setData(report);
    }).catch(e=>{if(active)setError(getErrorMessage(e));})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[companyId,request]);
  function query(){
    if(busy)return;
    // ErpWorkspace reloads on navigation. Keep the reviewed month when returning from either ledger.
    if(month!==request.month){
      const next=new URLSearchParams(params);next.set('month',month);
      setParams(next,{replace:true});return;
    }
    setBusy(true);
    setData(null);
    setError('');
    setRequest({month});
  }
  const detail=params.get('detail');
  function detailPath(kind?:DetailKind){
    const next=new URLSearchParams(params);
    next.set('month',request.month);
    if(kind)next.set('detail',kind);else next.delete('detail');
    return '/erp?'+next.toString();
  }
  if(isDetail(detail)){
    if(!data)return <section className="wf-panel">{error?<p role="alert" className="erp-error">{error}</p>:<p role="status">{month} 상세 내역을 조회하고 있습니다.</p>}
      <Link className="wf-btn wf-btn-primary erp-dashboard-back" to={detailPath()} replace>월별 대시보드로 돌아가기</Link></section>;
    return <div className="erp-dashboard"><ErpDashboardDetail data={data} kind={detail} back={detailPath()}/></div>;
  }
  function amountLink(report:ErpDashboard,kind:DetailKind){
    return <Link className="erp-balance-link" to={detailPath(kind)}>
      <strong><DashboardAmount value={number(detailTotal(report,kind))}/></strong>
      <span className="erp-balance-action">{detailTitles[kind]} 상세 <ChevronRight size={16} aria-hidden="true"/></span>
    </Link>;
  }
  const scale=Math.max(1,...(data?.trend.flatMap(r=>[Math.abs(r.salesKRW),Math.abs(r.purchasesKRW)])||[]));
  return <div className="erp-dashboard" aria-busy={busy}><section className="wf-panel" aria-label="ERP 월별 대시보드"><div className="erp-dashboard-heading"><div><h2 className="wf-section-title">월별 경영 대시보드</h2><p className="wf-muted">재고자산 · 매출 · 매입 · 미지급금 · 외상매출</p></div><form className="erp-dashboard-period" onSubmit={e=>{e.preventDefault();void query();}}><label className="wf-field"><span>대시보드 조회 월</span><input className="wf-input" type="month" required min="2000-01" max={erpToday().slice(0,7)} value={month} disabled={busy} onChange={e=>{setMonth(e.target.value);setData(null);}} /></label><button className="wf-btn wf-btn-primary" disabled={busy}><RefreshCw size={16} aria-hidden="true"/>월별 조회</button></form></div>
    {data&&<><p className="erp-dashboard-asof"><strong>{data.month}</strong> · {data.from} ~ {data.asOf}{data.partialMonth?' · 당월 진행 중':' · 월말 기준'}</p>
    <div className="erp-dashboard-kpis"><article><span><Boxes size={19} aria-hidden="true"/>재고자산</span>{amountLink(data,'assets')}<p>{data.asOf} 기준 확정 장부금액</p></article><article><span><TrendingUp size={19} aria-hidden="true"/>당월 순매출</span>{amountLink(data,'sales')}<p>부가세 제외 · 거래 당시 환율</p></article><article><span><ShoppingCart size={19} aria-hidden="true"/>당월 순매입</span>{amountLink(data,'purchases')}<p>부가세 제외 · 원매입 반품금액 차감</p><ErpDashboardPayables dashboard={data}/></article><article>
      <span><Wallet size={19} aria-hidden="true"/>미수금 (외상매출 잔액)</span>
      <Link className="erp-balance-link" to={erpPath('finance')} state={{dashboardMonth:data.month}} title="오늘 기준 미수금·수금 관리">
        {(data.currencies.length?data.currencies:[{currency:'KRW',outstanding:0}]).map(c=>
          <strong key={c.currency}><DashboardAmount value={money(c.outstanding,c.currency)} currency={c.currency}/></strong>)}
        <span className="erp-balance-action">미수금 관리 <ChevronRight size={16} aria-hidden="true"/></span>
      </Link>
      <p>기준일 미수잔액 · 부가세 포함</p>
    </article></div>
    <div className="erp-dashboard-notes"><p>당월 매출액 (부가세 포함) {data.currencies.map(c=><strong key={c.currency}><DashboardAmount value={money(c.salesGross,c.currency)} currency={c.currency}/></strong>)}</p><p>매출총이익 (부가세 제외) <strong>{number(data.marginKRW)}원</strong> · 공급가액 순매출 − 출고원가</p><p>원가 미확정 대기 <strong>{data.pendingCount}개 품목</strong> · 재고자산에 미포함</p></div>
    {!data.basisDate&&<p className="erp-notice">기초재고 또는 첫 입고를 확정하면 재고자산을 집계합니다.</p>}
    <ErpFinanceExportButtons label="월별 보고서" disabled={busy} request={{companyId,kind:'DASHBOARD',month:data.month,snapshot:data.snapshot}} /><div className="erp-actions"><button className="wf-btn" onClick={onLedger}>입출고 원장 자세히</button><button className="wf-btn" onClick={onFinance}>외상매출·입금 관리</button></div></>}
    {error&&<p role="alert" className="erp-error">{error}</p>}{busy&&<p role="status">월별 재고·매출·매입 원장을 집계하고 있습니다.</p>}
    </section>
    <div className="erp-actions" aria-label="변경 점검 방식"><button className="wf-btn" aria-pressed={inboxOpen} onClick={()=>setInboxOpen(true)}>누적 미확인 점검함</button><button className="wf-btn" aria-pressed={!inboxOpen} onClick={()=>setInboxOpen(false)}>기간별 변경 이력</button><button className="wf-btn" onClick={onHistory}>전체 변경 이력 보기</button></div>
    {inboxOpen?<ErpReviewInboxPanel companyId={companyId} focusOnReady={!busy}/>:<ErpChangeReviewPanel key={month} companyId={companyId} month={month} onHistory={onHistory} initialUnreviewed={initialUnreviewed} focusOnReady={initialUnreviewed&&!busy}/> }
    {data&&<><section className="wf-panel"><h3 className="wf-section-title">최근 6개월 매출·매입 추이</h3><p className="wf-muted">원화 환산 공급가액 · 반품·취소 반영 · 현재 월은 {data.asOf}까지</p><figure className="erp-dashboard-trend" aria-label="월별 순매출·순매입 비교"><figcaption><span className="erp-sales-dot"/>순매출 <span className="erp-purchases-dot"/>순매입</figcaption>{data.trend.map(r=><div className="erp-trend-month" key={r.month}><strong>{r.month}</strong><div>{(['salesKRW','purchasesKRW'] as const).map(k=><div className="erp-trend-row" key={k}><span>{k==='salesKRW'?'매출':'매입'}</span><div className="erp-trend-track" aria-hidden="true"><i className={`${k==='salesKRW'?'erp-sales-bar':'erp-purchases-bar'}${r[k]<0?' erp-negative-bar':''}`} style={{width:`${Math.abs(r[k])/scale*100}%`}}/></div><span>{number(r[k])}원</span></div>)}</div></div>)}</figure>
    <details><summary>월별 자산·외상잔액 수치표</summary><div className="erp-table-scroll"><table className="erp-table"><thead><tr><th>월</th><th>재고자산 (원)</th><th>순매출 (원)</th><th>순매입 (원)</th><th>외상잔액 (원)</th></tr></thead><tbody>{data.trend.map(r=><tr key={r.month}><td>{r.month}</td>{(['inventoryValue','salesKRW','purchasesKRW','outstandingKRW'] as const).map(k=><td className="erp-number" key={k}>{number(r[k])}</td>)}</tr>)}</tbody></table></div></details></section>
    <section className="wf-panel"><h3 className="wf-section-title">통화별 매출·매입·외상매출 총액</h3><p className="wf-muted">당월 외상출고액은 출고 당시 선택 기준입니다. 입금완료 전환 후에도 당월 외상출고 실적은 유지되고 외상잔액만 감소합니다. 기존 출고 미확인액은 별도로 표시합니다.</p><div className="erp-table-scroll" tabIndex={0} aria-label="통화별 총액 표 가로 스크롤"><table className="erp-table erp-dashboard-table"><caption>통화별 월별 총액</caption><thead><tr><th>통화</th><th>매출액 (부가세 포함)</th><th>순매출 공급가</th><th>순매입 공급가</th><th>당월 외상출고액</th><th>기존 출고 미확인액</th><th>순수금액</th><th>기준일 외상잔액</th><th>환불예정 잔액</th></tr></thead><tbody>{data.currencies.map(c=><tr key={c.currency}><td><DashboardUnit currency={c.currency}/></td>{(['salesGross','sales','purchases','creditSalesGross','unconfirmedSalesGross','receipts','outstanding','refundDue'] as const).map(k=><td className="erp-number" key={k}>{money(c[k],c.currency)}</td>)}</tr>)}</tbody></table></div></section>
    <section className="wf-panel"><h3 className="wf-section-title">외상매출·환불예정 대상회사</h3><p className="wf-muted">총 {data.partnerCount}개 거래처·통화 · 잔액순 최대 100건 · 미배분 수금을 차감한 순잔액</p><div className="erp-table-scroll"><table className="erp-table"><caption>대시보드 회사별 외상잔액</caption><thead><tr><th>대상회사</th><th>통화</th><th>문서 미수합계</th><th>미배분 순수금</th><th>외상잔액</th></tr></thead><tbody>{data.partners.map(r=><tr key={r.partnerId+r.currency}><td>{r.partnerName}</td><td><DashboardUnit currency={r.currency}/></td>{(['documentBalance','unallocated','balance'] as const).map(k=><td className="erp-number" key={k}>{money(r[k],r.currency)}</td>)}</tr>)}</tbody></table></div>{!data.partners.length&&<p>외상매출 대상회사가 없습니다.</p>}</section>
    <section className="wf-panel"><h3 className="wf-section-title">재고자산 내역</h3><p className="wf-muted">품목·창고 {data.assetCount}건 · 금액순 최대 100건 · 원가 미확정 대기·고객 소유 보관품 제외</p><div className="erp-table-scroll"><table className="erp-table"><caption>월별 재고자산 상세</caption><thead><tr><th>코드·품목</th><th>창고</th><th>기말수량</th><th>재고금액 (원)</th><th>평균단가 (원)</th></tr></thead><tbody>{data.assets.map(r=><tr key={r.itemId+r.warehouseId}><td>{r.name}<small className="erp-cell-note">{r.code}</small></td><td>{r.warehouseName}</td><td className="erp-number">{number(r.closingQuantity)} {r.unit}</td><td className="erp-number">{number(r.closingValue)}</td><td className="erp-number">{r.closingQuantity?number(r.closingValue/r.closingQuantity):'—'}</td></tr>)}</tbody></table></div>{!data.assets.length&&<p>해당 기준일의 확정 재고자산이 없습니다.</p>}</section>
    <Trades title="매출내역" rows={data.sales} count={data.saleCount}/><Trades title="매입내역" rows={data.purchases} count={data.purchaseCount}/></>}
  </div>;
}
