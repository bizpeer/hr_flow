import {ErpPartnerPicker} from './ErpPartnerPicker';
import {Fragment, useEffect, useState} from 'react';
import {erpFinance, erpMoney, erpToday} from '../services/erpAccountService';
import type {PartnerMonth, PartnerMonthRow} from '../services/erpAccountService';
import {getErrorMessage} from '../utils/errors';
import {ErpFinanceExportButtons} from './ErpFinanceExportButtons';

const columns = [
  ['purchases','매입'], ['paid','순지급'], ['payable','미지급잔액'], ['supplierCredit','매입 환급 예정'], ['sales','매출'], ['receipts','순수금'], ['outstanding','미수잔액'],
  ['refund','반환 예정'], ['openingPayable','매입 이월'], ['importedPayable','기초 미지급'], ['opening','미수 이월'], ['imported','기초미수 이관'],
] as const;
type Amounts = Pick<PartnerMonthRow,typeof columns[number][0]>;
function cells(row:Amounts, currency:string) {
  return columns.map(([key])=><td key={key} style={{textAlign:'right',whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums',fontWeight:key==='outstanding'||key==='payable'?700:400}}>
    {erpMoney(row[key],currency)}
  </td>);
}

export function ErpPartnerMonth({companyId,refresh}:{companyId:string;refresh:number}) {
  const today = erpToday().slice(0,7);
  const [open,setOpen] = useState(false);
  const [month,setMonth] = useState(today);
  const [search,setSearch] = useState('');
  const [revision,reload] = useState(0);
  const [selected,select] = useState('');
  const [state,setState] = useState<{key:string;report?:PartnerMonth;error?:string}>();
  const key = [month,refresh,revision].join('/');
  const valid = /^20\d\d-(0[1-9]|1[0-2])$/.test(month) && month<=today;
  useEffect(()=>{
    if (!open || !valid) return;
    let live=true;
    void erpFinance.partnerMonth(companyId,month).then(report=>{
      if (live) setState({key,report});
    }).catch(e=>{if (live) setState({key,error:getErrorMessage(e)});});
    return ()=>{live=false;};
  },[companyId,key,month,open,valid]);
  const current = state?.key===key && valid ? state : undefined;
  const [partner,setPartner]=useState('');
  const choices=[...new Map((current?.report?.rows||[]).filter(r=>r.partnerId).map(r=>[r.partnerId,{id:r.partnerId,name:r.partnerName,code:r.code}])).values()];
  const norm=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/\s/g,'');
  const query = norm(search);
  const rows = current?.report?.rows.filter(r=>partner?r.partnerId===partner:norm(r.code+' '+r.partnerName).includes(query)) ?? [];
  const totals = new Map<string,Amounts>();
  for (const row of rows) {
    const total = totals.get(row.currency) ?? {openingPayable:0,importedPayable:0,paid:0,payable:0,supplierCredit:0,opening:0,imported:0,purchases:0,sales:0,receipts:0,outstanding:0,refund:0};
    for (const [field] of columns) total[field]+=row[field];
    totals.set(row.currency,total);
  }
  return <section className="wf-panel" aria-label="거래처 월간 정산">
    <div className="erp-actions">
      <button type="button" className="wf-btn wf-btn-primary" aria-expanded={open}
        onClick={()=>{setOpen(!open);reload(v=>v+1);select('');}}>거래처별 월간 정산{open?' 닫기':''}</button>
      <span className="wf-muted">매입 · 지급 · 미지급 · 매출 · 수금 · 미수 비교 및 정산서 출력</span>
    </div>
    {open && <>
      <div className="erp-actions" style={{marginBlock:16}}>
        <label>정산 월 <input className="wf-input" type="month" min="2000-01" max={today} value={month}
          onChange={e=>{setMonth(e.target.value);setPartner('');setSearch('');select('');reload(v=>v+1);}}/></label>
        <ErpPartnerPicker filter label="정산 거래처 검색" rows={choices} value={partner} search={search} onSearch={setSearch} onSelect={id=>{setPartner(id);select('');}}/>
        <button type="button" className="wf-btn" disabled={!valid || !current} onClick={()=>{reload(v=>v+1);select('');}}>다시 조회</button>
      </div>
      {!valid ? <p role="alert">이번 달까지의 정산 월을 선택해 주세요.</p> :
        !current ? <p role="status">월별 거래를 집계하고 있습니다.</p> :
        current.error ? <p className="erp-error" role="alert">{current.error}</p> :
        current.report && <>
          <p><strong>{current.report.from} ~ {current.report.asOf}</strong> · 거래 또는 이월 잔액이 있는 거래처를 표시합니다.</p>
          <p className="wf-muted">매입·매출은 부가세 포함이며 반품·취소를 반영합니다. 전월 이월과 기초미수에 매출을 더하고 순수금(환불 반영)을 뺀 금액이 미수잔액입니다. 음수는 반환 예정으로 표시하며 매입은 차감하지 않습니다.</p>
          <p className="wf-muted">매입 이월 + 기초 미지급 + 매입 − 순지급이 미지급잔액입니다. 음수는 매입 환급 예정으로 표시합니다. 기존 지급분도 등록해야 반영됩니다.</p>
          {!rows.length ? <p role="status">해당 조건의 정산 내역이 없습니다.</p> :
            <div className="erp-table-scroll"><table className="erp-table" aria-label="거래처 월간 비교" style={{minWidth:1320}}>
              <thead><tr><th>거래처 · 정산서</th><th>통화</th>{columns.map(([k,label])=><th key={k} style={{textAlign:'right'}}>{label}</th>)}</tr></thead>
              <tbody>
                {[...totals].map(([currency,total])=><tr key={currency} style={{background:'#f4edf5'}}><th scope="row">조회 합계</th><td>{currency}</td>{cells(total,currency)}</tr>)}
                {rows.map(r=>{
                  const id = r.partnerId+'/'+r.currency;
                  return <Fragment key={id}>
                    <tr><th scope="row" style={{textAlign:'left'}}>{r.partnerName} <small>{r.code}</small><br/>
                      {r.snapshot ? <button type="button" className="wf-btn" aria-expanded={selected===id}
                        onClick={()=>select(selected===id?'':id)}>정산서 {selected===id?'닫기':'출력'}</button> : '거래처 연결 확인 필요'}
                    </th><td>{r.currency}</td>{cells(r,r.currency)}</tr>
                    {selected===id && <tr><td colSpan={columns.length+2}>
                      <strong>{r.partnerName} · {month} 정산서</strong> (해당 거래처의 모든 통화와 거래 상세 포함)
                      <ErpFinanceExportButtons label="월간 정산서" request={{kind:'PARTNER_MONTH',companyId,month,partnerId:r.partnerId,snapshot:r.snapshot}}/>
                    </td></tr>}
                  </Fragment>;
                })}
              </tbody>
            </table></div>}
        </>}
    </>}
  </section>;
}
