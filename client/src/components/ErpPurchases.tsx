import {ErpPartnerPicker} from './ErpPartnerPicker';
import {useErpPartners} from './useErpPartners';
import {useEffect,useRef,useState} from 'react';
import {erpLedgerService as api,type PurchaseRow} from '../services/erpLedgerService';
import {erpToday} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';
import {ErpCorrectionPanel} from './ErpCorrectionPanel';

export function ErpPurchases({companyId}:{companyId:string}){
  const [filters,setFilters]=useState({from:erpToday().slice(0,8)+'01',to:erpToday(),partner:'',partnerId:'',item:''});
  const [rows,setRows]=useState<PurchaseRow[]>([]),[more,setMore]=useState(false);
  const [selected,select]=useState<(PurchaseRow&{remove:boolean})|null>(null);
  const [busy,setBusy]=useState(false),[posting,setPosting]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const directory=useErpPartners(companyId);
  const query=useRef(filters),epoch=useRef(0);
  useEffect(()=>{const ref=epoch;return()=>{ref.current++;};},[]);
  async function load(offset=0){
    const id=++epoch.current;setBusy(true);setError('');
    try{
      const result=await api.purchases(companyId,{...query.current,offset});
      if(id===epoch.current){setRows(old=>offset?[...old,...result.rows]:result.rows);setMore(result.more);}
    }catch(e){if(id===epoch.current)setError(getErrorMessage(e));throw e;}
    finally{if(id===epoch.current)setBusy(false);}
  }
  return <section className="wf-panel" aria-label="입고검색">
    <h2 className="wf-section-title">입고검색</h2>
    <form className="erp-form-fields" onSubmit={e=>{e.preventDefault();query.current=filters;select(null);setRows([]);setMore(false);setNotice('');void load().catch(()=>{});}}>
      {(['from','to','partner','item'] as const).map(key=>key==='partner'?<ErpPartnerPicker key={key} {...directory} filter label="거래처명" value={filters.partnerId} search={filters.partner} onSearch={partner=>setFilters(v=>({...v,partner}))} onSelect={partnerId=>setFilters(v=>({...v,partnerId}))}/>:<label key={key} className="wf-field">{{from:'입고 시작일',to:'입고 종료일',partner:'거래처명',item:'품목명·코드'}[key]}
        <input className="wf-input" type={['from','to'].includes(key)?'date':'text'} required={['from','to'].includes(key)} maxLength={80} value={filters[key]} onChange={e=>setFilters({...filters,[key]:e.target.value})}/></label>)}
      <button className="wf-btn wf-btn-primary" disabled={busy||posting}>입고 조회</button>
    </form>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <p className="wf-muted">{busy?'조회 중…':rows.length+'건 표시 · 반품 차감 후 수량과 부가세 포함 금액'}</p>
    <div className="erp-table-scroll"><table className="erp-table"><thead><tr><th>입고일</th><th>거래처</th><th>품목 · 창고</th><th>수량</th><th>단가</th><th>합계</th><th>변경</th></tr></thead>
      <tbody>{rows.map(r=><tr key={r.id}><td>{r.date}</td><td>{r.partnerName}</td><td>{r.name}<small className="erp-cell-note">{r.code} · {r.warehouseName}</small></td><td>{r.remaining} {r.unit}</td><td>{r.price.toLocaleString('ko-KR',{maximumFractionDigits:4})} · {r.taxType==='면세'?'면세':r.priceBasis}</td><td>{r.total.toLocaleString()} {r.currency==='KRW'?'원':r.currency}</td><td>{r.remaining?['수정','삭제'].map((label,i)=><button key={label} className="wf-btn" disabled={posting||busy} onClick={()=>select({...r,remove:!!i})}>{label}</button>):'전량 취소·반품'}</td></tr>)}</tbody>
    </table></div>
    {more&&<button className="wf-btn" disabled={busy||posting} onClick={()=>void load(rows.length).catch(()=>{})}>더 보기</button>}
    {selected&&<ErpCorrectionPanel key={selected.id+String(selected.remove)} companyId={companyId} type="PURCHASE_RETURN" date={erpToday()} trade={selected} source={selected} onProcessing={setPosting} onClose={()=>select(null)} onCommitted={async job=>{await load();select(null);setNotice(job.status==='COMMITTED'?'입고 변경을 반영했습니다.':'승인을 요청했습니다. 승인 후 반영됩니다.');}}/>}
  </section>;
}
