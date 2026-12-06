import type {Correction} from '../services/erpLedgerService';
import {tradeChanges} from '../utils/erpTradeChanges';

export function ErpTradeChanges({job}:{job:Pick<Correction,'comparison'|'rows'|'status'>}){
  if(!job.comparison)return null;
  const data=job.comparison,changes=tradeChanges(data,job.rows);
  return <section className="wf-panel erp-trade-changes" aria-label="거래 변경 비교">
    <h3 className="wf-section-title">{job.status==='COMMITTED'?'변경 결과':'변경 미리보기'}</h3>
    <p className="wf-muted">{data.date} · {data.partnerName} · {job.rows[0].name} · {job.rows[0].warehouseName}</p>
    <div className="erp-table-scroll" role="region" tabIndex={0} aria-label="변경 항목">
      <table className="erp-table"><thead><tr><th>변경 항목</th><th>변경 전</th><th>변경 후</th><th>증감</th></tr></thead>
        <tbody>{changes.map(row=><tr key={row.labels.join('/')}>
          <th scope="row">{row.labels.join(' · ')}</th><td>{row.before}</td><td><strong>{row.after}</strong></td>
          <td className={row.direction>0?'trade-increase':'trade-decrease'}>{row.delta}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <small className="wf-muted">변경되는 항목만 표시합니다. 합계는 부가세 포함 금액입니다.</small>
  </section>;
}
