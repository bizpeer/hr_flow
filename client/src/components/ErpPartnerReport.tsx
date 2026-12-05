import { useEffect, useRef, useState } from 'react';
import { erpChoices } from '../services/erpAccountService';
import { erpLedgerService, erpScope } from '../services/erpLedgerService';
import type { ErpRecord } from '../services/erpService';
import { getErrorMessage } from '../utils/errors';
import { groupTrades, partnerSheets } from '../utils/erpPartnerReport';
import type { PartnerFilters, PartnerResult } from '../utils/erpPartnerReport';

const fmt = (n: number | null) => n == null ? '—' : n.toLocaleString('ko-KR',{maximumFractionDigits:4});
const label = (p: ErpRecord) => p.code+' · '+p.name+(p.active ? '' : ' (사용 중지)');
const size = 100;

export function ErpPartnerReport({companyId}:{companyId:string}) {
  const [partners,setPartners] = useState<ErpRecord[]>([]);
  const [filters,setFilters] = useState<PartnerFilters>({from:'',to:'',partnerId:'',direction:''});
  const [range,setRange] = useState({from:'',to:''});
  const [search,setSearch] = useState('');
  const [result,setResult] = useState<(PartnerResult & {groups:ReturnType<typeof groupTrades>}) | null>(null);
  const [page,setPage] = useState(0);
  const [busy,setBusy] = useState(true), [error,setError] = useState('');
  const live = useRef(false);
  useEffect(()=>{
    live.current=true;
    let current=true;
    void Promise.all([erpLedgerService.meta(companyId),erpChoices(companyId,'partners')]).then(([meta,choices])=>{
      if(!current)return;
      const dates={from:meta.basisDate || meta.lastDate || '',to:meta.lastDate || meta.basisDate || ''};
      setRange(dates);setFilters(f=>({...f,...dates}));setPartners(choices);
    }).catch(e=>{if(current)setError(getErrorMessage(e));}).finally(()=>{if(current)setBusy(false);});
    return ()=>{current=false;live.current=false;};
  },[companyId]);
  function change(patch:Partial<PartnerFilters>) {
    setFilters(f=>({...f,...patch}));setResult(null);setPage(0);setError('');
  }
  const selected=partners.find(p=>p.id===filters.partnerId);
  async function run(download:boolean) {
    if(busy)return;
    setBusy(true);setError('');
    try {
      const scope=erpScope(companyId);
      if(!download){setResult(null);setPage(0);}
      const data=await erpLedgerService.partnerReport(companyId,filters,download ? result?.snapshot : undefined);
      if(!live.current)return;
      if(!download){setResult({...data,groups:groupTrades(data.rows)});return;}
      if(!result || JSON.stringify(data.rows)!==JSON.stringify(result.rows)){
        setResult(null);throw new Error('조회 이후 거래처나 거래 내역이 변경됐습니다. 다시 조회해 주세요.');
      }
      const {buildErpWorkbook}=await import('../utils/erpWorkbook');
      const blob=await buildErpWorkbook(partnerSheets(data,selected ? label(selected) : '전체'));
      if(!live.current || scope!==erpScope(companyId))return;
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=`거래처별입출고_${filters.from}_${filters.to}.xlsx`;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),10000);
    } catch(e){if(live.current)setError(getErrorMessage(e));}
    finally{if(live.current)setBusy(false);}
  }
  return <section className="wf-panel" aria-label="거래처별 입출고">
    <h2 className="wf-section-title">거래처별 입출고</h2>
    <p className="erp-form-note">처음에는 전체 거래처와 전체 장부 기간을 표시합니다. 검색 후 목록에서 거래처를 선택하세요.</p>
    <form onSubmit={e=>{e.preventDefault();void run(false);}}>
      <fieldset className="erp-form-fields" disabled={busy || !range.from}>
        <label className="wf-field">거래처 검색<input className="wf-input" placeholder="거래처명 또는 코드" value={search} onChange={e=>{setSearch(e.target.value);change({partnerId:''});}} /></label>
        <label className="wf-field">조회 거래처<select className="wf-input" value={filters.partnerId} onChange={e=>change({partnerId:e.target.value})}>
          <option value="">전체 거래처</option>
          {partners.filter(p=>label(p).toLowerCase().includes(search.trim().toLowerCase())).map(p=><option key={p.id} value={p.id}>{label(p)}</option>)}
        </select></label>
        <label className="wf-field">입출고 구분<select className="wf-input" value={filters.direction} onChange={e=>change({direction:e.target.value})}>
          <option value="">입고·출고 전체</option><option>입고</option><option>출고</option>
        </select></label>
        <label className="wf-field">거래 시작일<input className="wf-input" type="date" required value={filters.from} onChange={e=>change({from:e.target.value})}/></label>
        <label className="wf-field">거래 종료일<input className="wf-input" type="date" required min={filters.from} value={filters.to} onChange={e=>change({to:e.target.value})}/></label>
        <div className="erp-actions">
          <button className="wf-btn" type="button" onClick={()=>change(range)}>전체 기간</button>
          <button className="wf-btn wf-btn-primary" disabled={!!search.trim()&&!selected}>입출고 조회</button>
        </div>
      </fieldset>
    </form>
    {search.trim()&&!selected&&<p className="erp-form-note">조회 거래처를 선택하거나 검색어를 지우면 전체 거래처를 조회할 수 있습니다.</p>}
    {busy&&<p role="status">자료를 확인하고 있습니다.</p>}
    {error&&<p className="erp-error" role="alert">{error}</p>}
    {!busy&&!error&&!range.from&&<p>등록된 장부가 없습니다.</p>}
    {result&&<>
      <div className="erp-list-head"><h3>{selected ? label(selected) : '전체 거래처'} · {result.rows.length.toLocaleString()}행</h3>
        <button className="wf-btn wf-btn-primary" disabled={busy||!result.rows.length} onClick={()=>void run(true)}>조회 전체 Excel 다운로드</button></div>
      <p className="erp-form-note">거래일 기준으로 반품·취소를 차감합니다. 통화와 단위별로 합산하며, 세트는 판매 품목만 집계합니다. 기초재고·창고 이동·재고 조정은 제외합니다.</p>
      {!result.rows.length ? <p>조건에 맞는 거래가 없습니다.</p> : <>
        <div className="erp-table-scroll" tabIndex={0}><table className="erp-table"><caption>거래처별 합계</caption>
          <thead><tr>{['거래처','구분','통화','순수량','공급가액','부가세','합계'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{result.groups.map(g=><tr key={JSON.stringify([g.partnerCode,g.direction,g.currency,g.unit])}>
            <td>{g.partnerCode} · {g.partnerName}</td><td>{g.direction}</td><td>{g.currency}</td><td>{fmt(g.quantity)} {g.unit}</td>
            <td>{fmt(g.supply)}</td><td>{fmt(g.tax)}</td><td>{fmt(g.total)}</td></tr>)}</tbody>
        </table></div>
        <div className="erp-table-scroll" tabIndex={0}><table className="erp-table"><caption>입출고 상세</caption>
          <thead><tr>{['거래일','거래처','처리','거래번호','창고','품목','수량','통화','단가','공급가액','부가세','합계'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{result.rows.slice(page*size,(page+1)*size).map(r=><tr key={r.id}>
            <td>{r.date}</td><td>{r.partnerCode} · {r.partnerName}</td><td>{r.kind===r.direction?r.kind:r.direction+' · '+r.kind}</td>
            <td>{r.documentNo}{r.original&&<small className="erp-cell-note">원거래 {r.original}</small>}</td><td>{r.warehouse}</td>
            <td>{r.code} · {r.name}</td><td>{fmt(r.quantity/10000)} {r.unit}</td><td>{r.currency}</td>
            <td>{fmt(r.price)}</td><td>{fmt(r.supply)}</td><td>{fmt(r.tax)}</td><td>{fmt(r.total)}</td></tr>)}</tbody>
        </table></div>
        {result.rows.length>size&&<div className="erp-actions"><button className="wf-btn" disabled={!page} onClick={()=>setPage(page-1)}>이전</button>
          {page+1} / {Math.ceil(result.rows.length/size)}<button className="wf-btn" disabled={(page+1)*size>=result.rows.length} onClick={()=>setPage(page+1)}>다음</button></div>}
      </>}
    </>}
  </section>;
}
