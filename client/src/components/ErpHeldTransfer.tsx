import {useEffect,useRef,useState} from 'react';
import {erpCustody,type CustodyJob,type HeldSale} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';

export function ErpHeldTransfer({companyId,warehouseId,date,busy,setBusy}:{companyId:string;warehouseId:string;date:string;busy:boolean;setBusy:(v:boolean)=>void}){
  const [rows,setRows]=useState<HeldSale[]>([]),[search,setSearch]=useState(''),[id,select]=useState('');
  const [quantity,setQuantity]=useState(''),[notes,setNotes]=useState(''),[job,setJob]=useState<CustodyJob|null>(null);
  const [message,notify]=useState(''),[error,fail]=useState(''),[revision,reload]=useState(0),[loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const lock=useRef(false);
  useEffect(()=>{
    let live=true;
    void erpCustody.sales(companyId,warehouseId).then(r=>{if(live){setRows(r.rows);setLoadError('');}})
      .catch(e=>{if(live)setLoadError(getErrorMessage(e));}).finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[companyId,warehouseId,revision]);
  const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
  const matches=rows.filter(r=>norm([r.documentNo,r.partnerName,r.code,r.name].join(' ')).includes(norm(search)));
  const sale=rows.find(r=>r.id===id);
  function reset(){setJob(null);notify('');fail('');}
  async function save(){
    if(lock.current||!sale)return;
    lock.current=true;setBusy(true);fail('');
    try{
      if(!job){
        const r=await erpCustody.preview(companyId,crypto.randomUUID(),{type:'REGISTER',sourceId:id,date,quantity,notes});
        setJob(r.job);
      }else{
        await erpCustody.commit(companyId,job);
        reset();notify(sale.partnerName+' · '+sale.name+' '+Number(quantity).toLocaleString('ko-KR',{maximumFractionDigits:4})+' '+sale.unit+' 보관 전환 완료');
        select('');setQuantity('');setNotes('');setRows([]);setLoading(true);reload(v=>v+1);
      }
    }catch(e){fail(getErrorMessage(e));}finally{lock.current=false;setBusy(false);}
  }
  return <form onSubmit={e=>{e.preventDefault();void save();}}>
    <p>판매 후 고객이 아직 가져가지 않은 수량만 선택하세요. 실물은 출발 창고에 그대로 두고 고객 소유로 관리합니다. 매출과 회사 재고는 다시 반영하지 않습니다.</p>
    {loadError&&<p role="alert" className="erp-error">{loadError} <button type="button" className="wf-btn" disabled={loading} onClick={()=>{setLoading(true);reload(v=>v+1);}}>다시 조회</button></p>}
    <fieldset disabled={busy||loading||!!loadError} className="erp-form-fields">
      <label className="wf-field">판매 거래 검색<input className="wf-input" placeholder="거래처·출고번호·품목명·코드" value={search} onChange={e=>{reset();setSearch(e.target.value);select('');setQuantity('');}}/></label>
      <label className="wf-field">판매 출고 선택<select required className="wf-input" value={id} onChange={e=>{reset();select(e.target.value);setQuantity(String(rows.find(r=>r.id===e.target.value)?.remaining??''));}}>
        <option value="">{loading?'불러오는 중':matches.length?'판매 거래 선택':'전환 가능한 일반 품목 출고가 없습니다'}</option>
        {matches.map(r=><option key={r.id} value={r.id}>{r.date} · {r.partnerName} · {r.documentNo} · {r.code} {r.name} · {r.remaining.toLocaleString('ko-KR',{maximumFractionDigits:4})} {r.unit}</option>)}
      </select></label>
      <label className="wf-field">보관 수량<input className="wf-input" required type="number" min="0.0001" max={sale?.remaining} step="0.0001" value={quantity} onChange={e=>{reset();setQuantity(e.target.value);}}/></label>
      <label className="wf-field">보관 사유<input className="wf-input" required maxLength={500} value={notes} onChange={e=>{reset();setNotes(e.target.value);}}/></label>
    </fieldset>
    {job&&<p className="erp-notice">{job.summary.ownerName} · {job.summary.name} · {job.summary.quantity.toLocaleString('ko-KR',{maximumFractionDigits:4})} {sale?.unit} · {job.summary.notice}</p>}
    {error&&<p role="alert" className="erp-error">{error}</p>}{message&&<p role="status">{message}</p>}
    <button className="wf-btn wf-btn-primary" disabled={busy||!sale}>{job?'보관 전환 확정':'보관 전환 미리보기'}</button>
  </form>;
}
