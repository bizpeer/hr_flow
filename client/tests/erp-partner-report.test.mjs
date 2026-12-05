import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupTrades,partnerSheets} from '../src/utils/erpPartnerReport.ts';

test('partner totals preserve currencies, units, directions and signed returns in the workbook',()=>{
  const sale={partnerId:'p',partnerCode:'001',partnerName:'거래처',direction:'출고',kind:'출고',
    currency:'USD',unit:'EA',quantity:20000,supply:0.30,tax:0.03,total:0.33};
  const rows=[sale,{...sale,kind:'판매반품',quantity:-10000,supply:-0.1,tax:-0.01,total:-0.11},
    {...sale,unit:'BOX'},{...sale,direction:'입고'},{...sale,currency:'KRW',supply:100,tax:10,total:110},
    {...sale,partnerId:'other',partnerCode:'002'}];
  const groups=groupTrades(rows);
  assert.equal(groups.length,5);
  const net=groups.find(g=>g.count===2);
  assert.deepEqual([net.quantity,net.supply,net.tax,net.total],[1,0.2,0.02,0.22]);
  const sheets=partnerSheets({filters:{from:'2026-11-01',to:'2026-11-30'},rows},'전체');
  assert.equal(sheets[0].rows.length,6);
  assert.equal(sheets[1].rows.length,7);
  assert.equal(sheets[1].rows[1][1],'001');
  assert.equal(sheets[1].rows[2][11],-1);
});
