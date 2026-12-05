import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detailRows,isDetail} from '../src/utils/erpDashboardDetail.ts';

const base={companyId:'a',month:'2026-11',from:'2026-11-01',asOf:'2026-11-30',snapshot:'same'};
test('month details use signed KRW supply, original currency and returns',()=>{
  const sale={date:base.from,partnerName:'A',documentNo:'S1',kind:'SALE',currency:'USD',supply:125,tax:0,gross:125,amountKRW:1700};
  const reversal={...sale,kind:'SALES_RETURN',amountKRW:-400,supply:-30,gross:-30};
  const rows=detailRows({...base,sales:[sale,reversal],saleCount:2,salesKRW:1300},'sales').rows;
  assert.equal(rows[0][6],1.25);
  assert.equal(rows[1][1],-400);
  assert.equal(rows[1][4],'판매반품');
  assert.throws(()=>detailRows({...base,purchases:[sale],purchaseCount:1,purchasesKRW:1},'purchases'));
  assert.deepEqual(detailRows({...base,purchases:[],purchaseCount:0,purchasesKRW:0},'purchases').rows,[]);
  assert.equal(isDetail('partners'),false);
});
test('over 100 assets require all rows from the same company, month, cutoff and snapshot',()=>{
  const d={...base,assets:[],assetCount:105,inventoryValue:1050};
  const full={...base,kind:'DASHBOARD',sourceSnapshot:'same',sections:[{name:'재고자산 내역',
    columns:['품목코드','품목명','창고','단위','기말수량','재고금액 (KRW)','평균단가 (KRW)'].map(label=>({label})),
    rows:Array.from({length:105},(_,i)=>[String(i),'품목'+i,'본사','개',2,10,5])}]};
  assert.throws(()=>detailRows(d,'assets'));
  assert.equal(detailRows(d,'assets',full).rows[104][0],'품목104');
  for(const patch of [{companyId:'b'},{month:'2026-10'},{asOf:'2026-11-29'},{sourceSnapshot:'old'},{sections:[]}]){
    assert.throws(()=>detailRows(d,'assets',{...full,...patch}));
  }
});
