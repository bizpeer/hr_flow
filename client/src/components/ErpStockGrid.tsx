import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Download, Plus, Search, Eye, ArrowDownToLine, ArrowUpFromLine, Layers, Package } from 'lucide-react';
import { erpService } from '../services/erpService';
import type { ErpRecord } from '../services/erpService';
import { erpChoices } from '../services/erpAccountService';
import { createStockSnapshotWorkbook, type StockSnapshotItem } from '../utils/erpWorkbook';
import { getErrorMessage } from '../utils/errors';

const number = (value?: number | null) => (value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: 4 }));
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());

type Stock={totalQuantity:number;totalValue:number;byWarehouse:Map<string,number>};

export interface ErpStockGridProps {
  companyId: string;
  canManage: boolean;
  canOperate: boolean;
  inboundAllowed: boolean;
  outboundAllowed: boolean;
  onSelectDetail: (item: ErpRecord) => void;
  onOpenMovement: (direction: '입고' | '출고', item: ErpRecord) => void;
  onOpenCreateItem: () => void;
}

export function ErpStockGrid({
  companyId,
  canManage,
  canOperate,
  inboundAllowed,
  outboundAllowed,
  onSelectDetail,
  onOpenMovement,
  onOpenCreateItem
}: ErpStockGridProps) {
  const [items, setItems] = useState<ErpRecord[]>([]);
  const [warehouses, setWarehouses] = useState<ErpRecord[]>([]);
  const [stockMap, setStockMap] = useState<Map<string,Stock>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'ALL' | 'IN_STOCK' | 'BORROWED' | 'OUT_OF_STOCK' | 'NORMAL' | 'BUNDLE'>('ALL');
  const [exporting, setExporting] = useState(false);

  const live = useRef(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [allItems,allWarehouses,snapshot]=await Promise.all([
        erpChoices(companyId,'items'),erpChoices(companyId,'warehouses'),erpService.stockSnapshot(companyId)
      ]);
      if(!live.current)return;
      const balances=new Map<string,Stock>();
      const used=new Set<string>();
      for(const row of snapshot.rows){
        const entry=balances.get(row.itemId)??{totalQuantity:0,totalValue:0,byWarehouse:new Map<string,number>()};
        entry.totalQuantity=Math.round((entry.totalQuantity+row.quantity)*10000)/10000;
        entry.totalValue+=row.value??0;
        entry.byWarehouse.set(row.warehouseId,row.quantity);
        if(row.quantity||row.value)used.add(row.warehouseId);
        balances.set(row.itemId,entry);
      }
      setItems(allItems);
      setWarehouses(allWarehouses.filter(w=>w.active||used.has(w.id)));
      setStockMap(balances);
    } catch (failure) {
      if (live.current) setError(getErrorMessage(failure, '재고 목록을 불러오지 못했습니다.'));
    } finally {
      if (live.current) setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    live.current = true;
    void loadData();
    return () => {
      live.current = false;
    };
  }, [loadData]);

  // 엑셀 다운로드
  async function exportToExcel() {
    if (!items.length) return;
    setExporting(true);
    try {
      const warehouseNames = warehouses.map(w => w.name);
      const snapshotItems: StockSnapshotItem[] = items.map(item => {
        const stockEntry = stockMap.get(item.id);
        const whObj: Record<string, number> = {};
        for (const w of warehouses) {
          whObj[w.name] = stockEntry?.byWarehouse.get(w.id) ?? 0;
        }
        const totalQty = stockEntry?.totalQuantity ?? 0;
        const totalVal = stockEntry?.totalValue ?? 0;
        return {
          code: item.code,
          name: item.name,
          specification: item.specification,
          unit: item.unit || 'EA',
          itemType: item.itemType,
          quantity: totalQty,
          warehouses: whObj,
          purchasePrice: item.purchasePrice,
          totalValue: totalVal,
          salePrice: item.salePrice,
          active: item.active
        };
      });

      const blob = await createStockSnapshotWorkbook(snapshotItems, warehouseNames, canManage);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `현재고현황_${today()}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setNotice(`현재고 현황 ${items.length}개 품목을 엑셀로 내려받았습니다.`);
    } catch (e) {
      setError(getErrorMessage(e, '엑셀 파일 생성에 실패했습니다.'));
    } finally {
      setExporting(false);
    }
  }

  // 필터링 및 검색된 품목들
  const filteredItems = items.filter(item => {
    const stock = stockMap.get(item.id);
    const qty = stock?.totalQuantity ?? 0;


    // 검색어 필터
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const codeMatch = item.code.toLowerCase().includes(q);
      const nameMatch = item.name.toLowerCase().includes(q);
      const specMatch = item.specification ? item.specification.toLowerCase().includes(q) : false;
      if (!codeMatch && !nameMatch && !specMatch) return false;
    }

    // 탭 필터
    if (filterType === 'IN_STOCK' && qty <= 0) return false;
    if (filterType === 'BORROWED' && qty >= 0) return false;
    if (filterType === 'OUT_OF_STOCK' && qty !== 0) return false;
    if (filterType === 'NORMAL' && item.itemType === 'BUNDLE') return false;
    if (filterType === 'BUNDLE' && item.itemType !== 'BUNDLE') return false;

    return true;
  });

  // 요약 카운트 및 전체 재고자산 총 매입가 계산
  const totalItemCount = items.length;
  const inStockCount = items.filter(item => (stockMap.get(item.id)?.totalQuantity ?? 0) > 0).length;
  const negative=items.map(item=>stockMap.get(item.id)?.totalQuantity??0).filter(q=>q<0);
  const borrowedItemCount=negative.length;
  const outOfStockCount=totalItemCount-inStockCount-borrowedItemCount;
  const totalBorrowedQty=-negative.reduce((a,b)=>a+b,0);
  const totalInventoryPurchaseValue=items.reduce((sum,item)=>sum+(stockMap.get(item.id)?.totalValue??0),0);

  return (
    <section className="wf-panel erp-stock-grid-panel" aria-label="종합 재고현황판">
      {/* 상단 헤더 및 통계 요약 */}
      <div className="erp-list-head" style={{ marginBottom: '12px' }}>
        <div>
          <h2 className="wf-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={20} style={{ color: 'var(--color-primary, #2563eb)' }} /> 전체 품목 재고 현황
          </h2>
          <p className="wf-muted" style={{ margin: 0 }}>
            현재고는 회사 보유 수량에서 미반환 차용 수량을 뺀 값입니다. 음수는 더 반환해야 할 수량입니다.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="wf-btn" disabled={loading} onClick={() => void loadData()} title="재고 새로고침">
            <RefreshCw size={16} /> 새로고침
          </button>
          <button type="button" className="wf-btn wf-btn-primary" disabled={loading || exporting || !items.length} onClick={() => void exportToExcel()}>
            <Download size={16} /> {exporting ? '생성 중…' : '현재고 엑셀 다운로드'}
          </button>
          {canOperate && (
            <button type="button" className="wf-btn" onClick={onOpenCreateItem}>
              <Plus size={16} /> 품목 신규 등록
            </button>
          )}
        </div>
      </div>

      {/* 상단 통계 뱃지 바 */}
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <div style={{ background: 'var(--color-bg-secondary, #f8fafc)', padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--color-border, #e2e8f0)' }}>
          <small className="wf-muted">전체 등록 품목</small>
          <div style={{ fontSize: '18px', fontWeight: 600 }}>{totalItemCount} <span style={{ fontSize: '12px', fontWeight: 400 }}>개</span></div>
        </div>
        <div style={{ background: 'var(--color-bg-secondary, #f8fafc)', padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--color-border, #e2e8f0)' }}>
          <small className="wf-muted">재고 보유 품목</small>
          <div style={{ fontSize: '18px', fontWeight: 600, color: '#16a34a' }}>{inStockCount} <span style={{ fontSize: '12px', fontWeight: 400 }}>개</span></div>
        </div>
        <div style={{ background: 'var(--color-bg-secondary, #f8fafc)', padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--color-border, #e2e8f0)' }}>
          <small className="wf-muted">재고 0 (품절) 품목</small>
          <div style={{ fontSize: '18px', fontWeight: 600, color: '#64748b' }}>{outOfStockCount} <span style={{ fontSize: '12px', fontWeight: 400 }}>개</span></div>
        </div>
        {borrowedItemCount > 0 && (
          <div style={{ background: '#fef2f2', padding: '8px 16px', borderRadius: '8px', border: '1px solid #fecaca' }}>
            <small style={{ color: '#991b1b', fontWeight: 500 }}>음수 재고</small>
            <div style={{ fontSize: '18px', fontWeight: 600, color: '#b91c1c' }}>
              {borrowedItemCount} <span style={{ fontSize: '12px', fontWeight: 400 }}>품목 · -{number(totalBorrowedQty)}</span>
            </div>
          </div>
        )}
        {canManage && (
          <div style={{ background: 'var(--color-bg-secondary, #f8fafc)', padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--color-border, #e2e8f0)' }}>
            <small className="wf-muted">순재고 금액 (차용 평가액 차감)</small>
            <div style={{ fontSize: '18px', fontWeight: 600, color: 'var(--wf-primary, #7c3aed)' }}>
              {number(totalInventoryPurchaseValue)} <span style={{ fontSize: '12px', fontWeight: 400 }}>원</span>
            </div>
          </div>
        )}
      </div>

      {/* 검색 및 필터 탭 바 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`wf-btn ${filterType === 'ALL' ? 'wf-btn-primary' : ''}`}
            onClick={() => setFilterType('ALL')}
          >
            전체 ({totalItemCount})
          </button>
          <button
            type="button"
            className={`wf-btn ${filterType === 'IN_STOCK' ? 'wf-btn-primary' : ''}`}
            onClick={() => setFilterType('IN_STOCK')}
          >
            재고 보유 ({inStockCount})
          </button>
          {borrowedItemCount > 0 && (
            <button
              type="button"
              className={`wf-btn ${filterType === 'BORROWED' ? 'wf-btn-primary' : ''}`}
              onClick={() => setFilterType('BORROWED')}
            >
              음수 재고 ({borrowedItemCount})
            </button>
          )}
          <button
            type="button"
            className={`wf-btn ${filterType === 'OUT_OF_STOCK' ? 'wf-btn-primary' : ''}`}
            onClick={() => setFilterType('OUT_OF_STOCK')}
          >
            재고 0/품절 ({outOfStockCount})
          </button>
          <button
            type="button"
            className={`wf-btn ${filterType === 'NORMAL' ? 'wf-btn-primary' : ''}`}
            onClick={() => setFilterType('NORMAL')}
          >
            일반상품
          </button>
          <button
            type="button"
            className={`wf-btn ${filterType === 'BUNDLE' ? 'wf-btn-primary' : ''}`}
            onClick={() => setFilterType('BUNDLE')}
          >
            합성세트
          </button>
        </div>

        <div style={{ position: 'relative', minWidth: '240px', flex: '1', maxWidth: '360px' }}>
          <Search size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted, #64748b)' }} />
          <input
            className="wf-input"
            style={{ paddingLeft: '32px' }}
            placeholder="품목코드, 품목명, 규격 검색"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {error && <p className="erp-error" role="alert">{error}</p>}
      {notice && <p className="erp-success" role="status">{notice}</p>}

      {/* 종합 재고현황 데이터 테이블 */}
      <div className="erp-table-scroll" aria-busy={loading} style={{ minHeight: '300px' }}>
        <table className="erp-table">
          <caption className="erp-sr-only">회사 전체 품목 재고 현황 목록</caption>
          <thead>
            <tr>
              <th style={{ width: '120px' }}>품목코드</th>
              <th>품목명 / 규격</th>
              <th style={{ width: '70px' }}>단위</th>
              <th style={{ width: '90px' }}>유형</th>
              <th className="erp-number" style={{ width: '110px' }}>전체 현재고</th>
              <th>창고별 재고 현황</th>
              {canManage && <th className="erp-number" style={{ width: '110px' }}>기본 매입단가</th>}
              {canManage && <th className="erp-number" style={{ width: '130px' }}>순재고 금액</th>}
              <th className="erp-number" style={{ width: '110px' }}>기본 판매단가</th>
              <th style={{ width: '80px', textAlign: 'center' }}>상태</th>
              <th style={{ width: '160px', textAlign: 'center' }}>빠른 작업</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map(item => {
              const stock = stockMap.get(item.id);
              const qty = stock?.totalQuantity ?? 0;


              const isBundle = item.itemType === 'BUNDLE';
              const itemTotalVal=stock?.totalValue??0;
              return (
                <tr key={item.id} className={!item.active ? 'erp-row-disabled' : ''}>
                  <td className="erp-code">
                    <button
                      type="button"
                      className="erp-name-button"
                      onClick={() => onSelectDetail(item)}
                      title="품목 상세현황 보기"
                      style={{ fontWeight: 600 }}
                    >
                      {item.code}
                    </button>
                  </td>
                  <td>
                    <div>
                      <button
                        type="button"
                        className="erp-name-button"
                        onClick={() => onSelectDetail(item)}
                        title="품목 상세현황 보기"
                      >
                        {item.name}
                      </button>
                      {item.specification && (
                        <small className="erp-cell-note">{item.specification}</small>
                      )}
                    </div>
                  </td>
                  <td>{item.unit}</td>
                  <td>
                    <span className="wf-status">
                      {isBundle ? '합성세트' : '일반'}
                    </span>
                  </td>
                  <td className="erp-number" style={{ fontWeight: 600, color: qty < 0 ? '#b91c1c' : qty > 0 ? 'var(--wf-strong, #0f172a)' : 'var(--wf-muted, #94a3b8)' }}>
                    {number(qty)}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {warehouses.map(w => {
                        const wQty = stock?.byWarehouse.get(w.id) ?? 0;
                        if (wQty === 0 && warehouses.length > 3) return null;
                        return (
                          <span
                            key={w.id}
                            style={{
                              background: wQty < 0 ? '#fef2f2' : wQty > 0 ? 'var(--wf-subtle, #f1f5f9)' : 'transparent',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '12px',
                              color: wQty < 0 ? '#991b1b' : wQty > 0 ? 'var(--wf-text, #1e293b)' : 'var(--wf-muted, #94a3b8)'
                            }}
                          >
                            {w.name}: <strong>{number(wQty)}</strong>
                          </span>
                        );
                      })}
                      {isBundle && <span className="wf-muted" style={{ fontSize: '12px' }}>세트 가용 수량</span>}
                    </div>
                  </td>
                  {canManage && (
                    <td className="erp-number">
                      {isBundle ? '—' : `${number(item.purchasePrice || 0)}원`}
                    </td>
                  )}
                  {canManage && (
                    <td className="erp-number" style={{ fontWeight: 600, color: qty < 0 ? '#b91c1c' : qty > 0 ? 'var(--wf-primary, #7c3aed)' : 'var(--wf-muted, #94a3b8)' }}>
                      {isBundle ? '—' : number(itemTotalVal)+'원'}
                    </td>
                  )}
                  <td className="erp-number">{number(item.salePrice || 0)}원</td>
                  <td style={{ textAlign: 'center' }}>
                    <span className={`wf-status ${item.active ? '' : 'wf-status-warning'}`}>
                      {item.active ? '정상' : '중지'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                      {inboundAllowed && !isBundle && (
                        <button
                          type="button"
                          className="wf-btn"
                          style={{ padding: '4px 8px', fontSize: '12px' }}
                          disabled={!item.active}
                          title="이 품목 입고등록"
                          onClick={() => onOpenMovement('입고', item)}
                        >
                          <ArrowDownToLine size={13} /> 입고
                        </button>
                      )}
                      {outboundAllowed && (
                        <button
                          type="button"
                          className="wf-btn"
                          style={{ padding: '4px 8px', fontSize: '12px' }}
                          disabled={!item.active}
                          title="이 품목 출고등록"
                          onClick={() => onOpenMovement('출고', item)}
                        >
                          <ArrowUpFromLine size={13} /> 출고
                        </button>
                      )}
                      <button
                        type="button"
                        className="wf-btn"
                        style={{ padding: '4px 8px', fontSize: '12px' }}
                        title="상세 재고현황"
                        onClick={() => onSelectDetail(item)}
                      >
                        <Eye size={13} /> 상세
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {filteredItems.length > 0 && (
            <tfoot>
              <tr style={{ background: 'var(--wf-subtle, #f8fafc)', fontWeight: 600 }}>
                <td colSpan={4} style={{ textAlign: 'center' }}>
                  현재 목록 합계 ({filteredItems.length}개 품목)
                </td>
                <td className="erp-number" style={{ color: 'var(--wf-primary, #7c3aed)' }}>
                  {number(filteredItems.reduce((s, it) => s + (stockMap.get(it.id)?.totalQuantity ?? 0), 0))}
                </td>
                <td></td>
                {canManage && <td></td>}
                {canManage && (
                  <td className="erp-number" style={{ color: 'var(--wf-primary, #7c3aed)' }}>
                    {number(filteredItems.reduce((s, it) => {
                      const st = stockMap.get(it.id);
                      const v = st?.totalValue ?? 0;
                      return s + v;
                    }, 0))}원
                  </td>
                )}
                <td></td>
                <td></td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {loading && <p role="status" className="erp-empty">전체 품목 및 재고를 불러오는 중입니다…</p>}
      {!loading && !filteredItems.length && (
        <div className="erp-empty" style={{ padding: '36px 0' }}>
          <Package size={36} aria-hidden="true" style={{ color: '#94a3b8' }} />
          <p style={{ marginTop: '8px' }}>
            {search ? '검색 조건과 일치하는 품목이 없습니다.' : '등록된 품목이 없습니다.'}
          </p>
          {canOperate && !search && (
            <button type="button" className="wf-btn wf-btn-primary" onClick={onOpenCreateItem}>
              첫 품목 등록하기
            </button>
          )}
        </div>
      )}
    </section>
  );
}
