import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowLeft} from 'lucide-react';
import type {ErpDashboard} from '../services/erpAccountService';
import {loadDashboardReport} from '../services/erpFinanceExportService';
import {detailCount,detailRows,detailTitles,detailTotal,type DetailKind} from '../utils/erpDashboardDetail';
import {getErrorMessage} from '../utils/errors';
import {DashboardAmount} from './ErpDashboardAmount';
import {ErpFinanceExportButtons} from './ErpFinanceExportButtons';

const format=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:4});
const pageSize=50;

export function ErpDashboardDetail({data,kind,back}:{data:ErpDashboard;kind:DetailKind;back:string}){
  const heading=useRef<HTMLHeadingElement>(null);
  const [table,setTable]=useState<ReturnType<typeof detailRows>>();
  const [error,setError]=useState('');
  const [search,setSearch]=useState(''),[page,setPage]=useState(0);
  const assets=kind==='assets',title=detailTitles[kind];
  const request={companyId:data.companyId,kind:'DASHBOARD' as const,month:data.month,snapshot:data.snapshot};
  useEffect(()=>{
    heading.current?.focus();
    let active=true;
    async function load(){
      const full=detailCount(data,kind)>data[kind].length
        ?await loadDashboardReport({companyId:data.companyId,kind:'DASHBOARD',month:data.month,snapshot:data.snapshot})
        :undefined;
      const result=detailRows(data,kind,full);
      if(active)setTable(result);
    }
    void load().catch(e=>{if(active)setError(getErrorMessage(e));});
    return ()=>{active=false;};
  },[data,kind]);
  const query=search.trim().toLowerCase();
  const matches=(table?.rows||[]).filter(row=>!query||row.some(v=>String(v??'').toLowerCase().includes(query)));
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  return <section className="wf-panel erp-month-detail" aria-label={title+' 상세'}>
    <div className="erp-dashboard-heading">
      <h2 className="wf-section-title" ref={heading} tabIndex={-1}>{data.month} {title} 상세</h2>
      <Link className="wf-btn wf-btn-primary erp-dashboard-back" to={back} replace><ArrowLeft size={16} aria-hidden="true"/>월별 대시보드로 돌아가기</Link>
    </div>
    <p>{assets?data.asOf+' 기준':data.from+' ~ '+data.asOf} · {assets?'고객 소유 보관품과 원가 미확정 수량 제외':'부가세 제외 · 거래 당시 환율 적용 · 반품 및 취소 반영'}</p>
    <p className="erp-detail-total">전체 {title} <strong><DashboardAmount value={format(detailTotal(data,kind))}/></strong></p>
    {error?<p role="alert" className="erp-error">{error}</p>:!table?<p role="status">전체 내역을 확인하고 있습니다.</p>:<>
      <label className="wf-field">{assets?'품목명·코드·창고 검색':'거래처·문서번호·유형 검색'}
        <input className="wf-input" type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
      </label>
      <p role="status">전체 {format(table.rows.length)}건{query&&' 중 검색 결과 '+format(matches.length)+'건'}</p>
      {matches.length>0&&<div className="erp-table-scroll" tabIndex={0} aria-label={title+' 상세 표 가로 스크롤'}>
        <table className="erp-table erp-dashboard-table" aria-label={title+' 상세 내역'}>
          <thead><tr>{table.columns.map((c,i)=><th key={c} scope="col" className={i===1?'erp-number':''}>{c}</th>)}</tr></thead>
          <tbody>{matches.slice(page*pageSize,(page+1)*pageSize).map((row,i)=><tr key={i}>
            {row.map((v,j)=><td key={j} className={typeof v==='number'?'erp-number':undefined}>
              {typeof v==='number'?format(v):!assets&&j===5&&v==='KRW'?'원':v??'—'}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>}
      {pages>1&&<nav className="erp-actions" aria-label="상세 내역 페이지">
        <button className="wf-btn" disabled={!page} onClick={()=>setPage(page-1)}>이전</button>
        <span aria-live="polite">{page+1} / {pages}</span>
        <button className="wf-btn" disabled={page+1>=pages} onClick={()=>setPage(page+1)}>다음</button>
      </nav>}
      <ErpFinanceExportButtons request={request} label="월별 전체 보고서"/>
    </>}
  </section>;
}
