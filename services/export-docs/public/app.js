const state = {
  items: [
    { itemType: 'Goods', description: 'Juvelook (50mg)', hsCode: '3304.99.9000', unit: 'VIAL', quantity: 800, unitPrice: 110 },
    { itemType: 'Goods', description: 'Lhala Solution X', hsCode: '3401.30.0000', unit: 'EA', quantity: 13, unitPrice: 25 },
    { itemType: 'Shipping', description: 'Shipping Cost (DHL)', hsCode: '', unit: 'CTN', quantity: 3, unitPrice: 180 },
  ],
  packing: [
    { cartonMarks: '1 - 3', description: 'Juvelook', hsCode: '3304.99.9000', cartons: 3, unitNetWeightKg: 8, unitGrossWeightKg: 10, lengthCm: 44, widthCm: 40, heightCm: 38 },
    { cartonMarks: '4', description: 'Solution', hsCode: '3401.30.0000', cartons: 1, unitNetWeightKg: 2.5, unitGrossWeightKg: 3, lengthCm: 15, widthCm: 10, heightCm: 12 },
  ],
  sealBase64: '',
  sigBase64: '',
};

const sampleErpInventory = [
  { id: 'ERP-001', code: 'COS-SERUM-50', name: '히알루론산 기초화장품 세럼 50ml', specification: '보습 에센스', unit: 'EA', salePrice: 18 },
  { id: 'ERP-002', code: 'SHOE-RUN-270', name: '메쉬 스포츠 런닝화', specification: '섬유 갑피 운동화', unit: 'PR', salePrice: 45 },
  { id: 'ERP-003', code: 'AUD-TWS-PRO', name: '무선 블루투스 노이즈캔슬링 이어폰', specification: 'TWS Earbuds', unit: 'EA', salePrice: 62 },
  { id: 'ERP-004', code: 'SEMI-DRAM-16G', name: 'DDR5 메모리 반도체 칩 16GB', specification: 'DRAM IC', unit: 'EA', salePrice: 34 },
  { id: 'ERP-005', code: 'EQP-EXC-17T', name: '미니 유압 굴착기 1.7톤', specification: '360도 회전 자주식', unit: 'UNIT', salePrice: 19500 },
];

const $ = id => document.getElementById(id);

function companyId() {
  return ($('companyIdInput').value || 'SGN_EXPORT_DEMO').trim();
}

// Tabs
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.panel').forEach(p => { p.hidden = true; });
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    $(btn.dataset.tab).hidden = false;
  });
});

// HS Search
async function runHsSearch() {
  const q = $('hsQueryInput').value.trim();
  const category = $('hsCategorySelect').value;
  const res = await fetch(`/api/hs/search?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}&limit=9`);
  const data = await res.json();
  const wrap = $('hsResults');
  wrap.innerHTML = '';
  for (const r of data.results || []) {
    const card = document.createElement('article');
    card.className = 'hs-card';
    card.innerHTML = `
      <div class="hs-card-top">
        <span class="hs-code">${r.hsCode}</span>
        <span class="pill">${r.confidence} · 단위 ${r.defaultUnit}</span>
      </div>
      <strong>${r.nameKo}</strong>
      <span style="font-size:12px;color:#586067;">${r.nameEn}</span>
      <div class="hs-check">${r.checkPoint}</div>
      <div style="display:flex;gap:6px;margin-top:auto;padding-top:6px;">
        <button type="button" class="btn add-hs-btn" style="flex:1;min-height:36px;">수출 품목에 추가</button>
        <a href="${r.clipUrl}" target="_blank" rel="noopener noreferrer" class="btn" style="min-height:36px;">관세청 CLIP</a>
      </div>
    `;
    card.querySelector('.add-hs-btn').addEventListener('click', () => {
      state.items.push({
        itemType: 'Goods',
        description: r.nameEn.split('(')[0].trim(),
        hsCode: r.hsCode,
        unit: r.defaultUnit,
        quantity: 100,
        unitPrice: 10,
      });
      renderTables();
      $('tab-doc').click();
    });
    wrap.appendChild(card);
  }
}

$('hsSearchBtn').addEventListener('click', runHsSearch);
$('hsQueryInput').addEventListener('keydown', e => { if (e.key === 'Enter') runHsSearch(); });
document.querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => {
    $('hsCategorySelect').value = 'ALL';
    $('hsQueryInput').value = chip.dataset.q;
    runHsSearch();
  });
});

// ERP Inventory Suggest
$('erpSuggestBtn').addEventListener('click', async () => {
  const res = await fetch('/api/erp/items/suggest-hs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId: companyId(), items: sampleErpInventory }),
  });
  const data = await res.json();
  const rows = (data.recommendations || []).map(rec => `
    <tr>
      <td><code>${rec.item.code}</code></td>
      <td><strong>${rec.item.name}</strong><br/><small style="color:#586067">${rec.item.specification || ''}</small></td>
      <td><strong style="color:#8F357C">${rec.recommendedHsCode || '미정'}</strong> (${rec.confidence})</td>
      <td>${rec.recommendedUnit}</td>
      <td><button type="button" class="btn use-erp-btn" data-code="${rec.recommendedHsCode}" data-name="${rec.item.name}" data-unit="${rec.recommendedUnit}" data-price="${rec.item.salePrice || 10}">서류 반영</button></td>
    </tr>
  `).join('');
  $('erpRecommendTableWrap').innerHTML = `
    <table>
      <thead><tr><th>ERP 품목코드</th><th>재고 품목명·규격</th><th>추천 HSK 10단위</th><th>단위</th><th>연계</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
  $('erpRecommendTableWrap').querySelectorAll('.use-erp-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.items.push({
        itemType: 'Goods',
        description: btn.dataset.name,
        hsCode: btn.dataset.code,
        unit: btn.dataset.unit,
        quantity: 10,
        unitPrice: Number(btn.dataset.price) || 10,
      });
      renderTables();
      $('tab-doc').click();
    });
  });
});

function collectBundle() {
  const [bankName = 'IBK', swiftCode = 'IBKOKRSEXXX'] = $('bankSwift').value.split('/').map(s => s.trim());
  return {
    companyId: companyId(),
    shipper: {
      companyName: $('shipperName').value,
      addressLine1: $('shipperAddr1').value,
      addressLine2: $('shipperAddr2').value,
      telFax: $('shipperTel').value,
      signerName: $('signerName').value,
      signerTitle: $('signerTitle').value,
    },
    consignee: {
      companyName: $('consigneeName').value,
      addressLine1: $('consigneeAddr1').value,
      addressLine2: $('consigneeAddr2').value,
      telFax: $('consigneeTel').value,
      destination: $('finalDest').value,
    },
    bank: {
      bankName,
      bankAddress: 'SEOUL, REPUBLIC OF KOREA',
      swiftCode,
      accountNo: $('bankAccount').value,
      beneficiary: $('shipperName').value,
    },
    terms: {
      offerNo: `OF_${$('invoiceNo').value}`,
      offerDate: $('invoiceDate').value,
      proformaNo: `PI_${$('invoiceNo').value}`,
      proformaDate: $('invoiceDate').value,
      invoiceNo: $('invoiceNo').value,
      invoiceDate: $('invoiceDate').value,
      buyerPoNo: $('buyerPoNo').value,
      currency: 'USD',
      deliveryTerm: $('deliveryTerm').value,
      paymentTerm: $('paymentTerm').value,
      portOfLoading: 'Incheon, Korea',
      finalDestination: $('finalDest').value,
      departureDate: $('invoiceDate').value,
      carrier: 'DHL / Air Cargo',
      countryOfOrigin: 'Republic of Korea',
    },
    items: state.items,
    packing: state.packing,
  };
}

function renderTables() {
  const itemTbody = $('itemsTable').querySelector('tbody');
  itemTbody.innerHTML = '';
  let goodsSum = 0;
  let shipSum = 0;
  let missingHs = 0;

  state.items.forEach((it, idx) => {
    const amt = Math.round(it.quantity * it.unitPrice * 100) / 100;
    if (it.itemType === 'Goods') {
      goodsSum += amt;
      if ((it.hsCode || '').replace(/[^0-9]/g, '').length < 6) missingHs++;
    } else {
      shipSum += amt;
    }
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><select data-f="itemType"><option value="Goods" ${it.itemType === 'Goods' ? 'selected' : ''}>Goods</option><option value="Shipping" ${it.itemType === 'Shipping' ? 'selected' : ''}>Shipping</option><option value="Other" ${it.itemType === 'Other' ? 'selected' : ''}>Other</option></select></td>
      <td><input data-f="description" value="${it.description}" /></td>
      <td><input data-f="hsCode" value="${it.hsCode || ''}" placeholder="예: 3304.99.9000" /></td>
      <td><input data-f="unit" value="${it.unit}" style="width:74px" /></td>
      <td><input data-f="quantity" type="number" value="${it.quantity}" style="width:88px" /></td>
      <td><input data-f="unitPrice" type="number" step="0.01" value="${it.unitPrice}" style="width:96px" /></td>
      <td><strong>$${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></td>
      <td><button type="button" class="btn del-btn" style="min-height:34px;padding:4px 8px;">삭제</button></td>
    `;
    tr.querySelectorAll('input,select').forEach(inp => {
      inp.addEventListener('change', () => {
        const f = inp.dataset.f;
        it[f] = inp.type === 'number' ? Number(inp.value) : inp.value;
        renderTables();
      });
    });
    tr.querySelector('.del-btn').addEventListener('click', () => {
      state.items.splice(idx, 1);
      renderTables();
    });
    itemTbody.appendChild(tr);
  });

  const packTbody = $('packTable').querySelector('tbody');
  packTbody.innerHTML = '';
  let nwSum = 0;
  let gwSum = 0;
  let cbmSum = 0;
  state.packing.forEach((pk, idx) => {
    const tGw = Math.round(pk.cartons * pk.unitGrossWeightKg * 100) / 100;
    const tNw = Math.round(pk.cartons * pk.unitNetWeightKg * 100) / 100;
    const cbm = Math.round(((pk.cartons * pk.lengthCm * pk.widthCm * pk.heightCm) / 1_000_000) * 10000) / 10000;
    nwSum += tNw;
    gwSum += tGw;
    cbmSum += cbm;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input data-f="cartonMarks" value="${pk.cartonMarks}" style="width:70px" /></td>
      <td><input data-f="description" value="${pk.description}" /></td>
      <td><input data-f="hsCode" value="${pk.hsCode || ''}" style="width:120px" /></td>
      <td><input data-f="cartons" type="number" value="${pk.cartons}" style="width:68px" /></td>
      <td><input data-f="unitNetWeightKg" type="number" step="0.1" value="${pk.unitNetWeightKg}" style="width:82px" /></td>
      <td><input data-f="unitGrossWeightKg" type="number" step="0.1" value="${pk.unitGrossWeightKg}" style="width:82px" /></td>
      <td>${pk.lengthCm}×${pk.widthCm}×${pk.heightCm}</td>
      <td><strong>${tGw.toFixed(1)} kg / ${cbm.toFixed(4)} CBM</strong></td>
      <td><button type="button" class="btn del-pk" style="min-height:34px;padding:4px 8px;">삭제</button></td>
    `;
    tr.querySelectorAll('input').forEach(inp => {
      inp.addEventListener('change', () => {
        const f = inp.dataset.f;
        pk[f] = inp.type === 'number' ? Number(inp.value) : inp.value;
        renderTables();
      });
    });
    tr.querySelector('.del-pk').addEventListener('click', () => {
      state.packing.splice(idx, 1);
      renderTables();
    });
    packTbody.appendChild(tr);
  });

  const grand = goodsSum + shipSum;
  $('checkBadges').innerHTML = `
    <span class="badge-ok">총 청구액: $${grand.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
    <span class="${nwSum <= gwSum ? 'badge-ok' : 'badge-warn'}">[CHECK 2] 중량(N.W.≤G.W.): ${nwSum <= gwSum ? 'PASS' : 'CHECK'}</span>
    <span class="${missingHs === 0 ? 'badge-ok' : 'badge-warn'}">[CHECK 3] 품목 HS Code: ${missingHs === 0 ? 'PASS' : `누락 ${missingHs}건`}</span>
    <span class="badge-ok">총 중량/부피: ${gwSum.toFixed(1)} kg · ${cbmSum.toFixed(4)} CBM</span>
  `;
}

$('addLineBtn').addEventListener('click', () => {
  state.items.push({ itemType: 'Goods', description: 'New Export Item', hsCode: '3304.99.1000', unit: 'EA', quantity: 10, unitPrice: 20 });
  renderTables();
});

$('addPackBtn').addEventListener('click', () => {
  state.packing.push({ cartonMarks: String(state.packing.length + 1), description: 'Export Carton', hsCode: '3304.99.1000', cartons: 1, unitNetWeightKg: 5, unitGrossWeightKg: 6, lengthCm: 40, widthCm: 35, heightCm: 30 });
  renderTables();
});

// Upload XTO Excel
$('xlsxUploadInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const res = await fetch('/api/xlsx/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId: companyId(), fileBase64: btoa(bin) }),
  });
  const data = await res.json();
  if (!res.ok) { alert(data.error || '파싱 실패'); return; }
  const b = data.bundle;
  $('shipperName').value = b.shipper.companyName;
  $('shipperAddr1').value = b.shipper.addressLine1;
  $('shipperAddr2').value = b.shipper.addressLine2;
  $('shipperTel').value = b.shipper.telFax;
  $('signerName').value = b.shipper.signerName || '';
  $('signerTitle').value = b.shipper.signerTitle || '';
  $('consigneeName').value = b.consignee.companyName;
  $('consigneeAddr1').value = b.consignee.addressLine1;
  $('consigneeAddr2').value = b.consignee.addressLine2;
  $('consigneeTel').value = b.consignee.telFax;
  $('finalDest').value = b.terms.finalDestination;
  $('buyerPoNo').value = b.terms.buyerPoNo;
  $('invoiceNo').value = b.terms.invoiceNo;
  if (/^\d{4}-\d{2}-\d{2}$/.test(b.terms.invoiceDate)) $('invoiceDate').value = b.terms.invoiceDate;
  $('deliveryTerm').value = b.terms.deliveryTerm;
  $('paymentTerm').value = b.terms.paymentTerm;
  $('bankSwift').value = `${b.bank.bankName} / ${b.bank.swiftCode}`;
  $('bankAccount').value = b.bank.accountNo;
  state.items = b.items;
  state.packing = b.packing;
  renderTables();
});

// Stamp & Signature Upload / Sample Canvas Generation
function readAsDataUrl(file) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

$('sealFileInput').addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  state.sealBase64 = await readAsDataUrl(f);
  $('sealPreview').innerHTML = `<img src="${state.sealBase64}" alt="등록 인장 미리보기" />`;
});

$('sigFileInput').addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  state.sigBase64 = await readAsDataUrl(f);
  $('sigPreview').innerHTML = `<img src="${state.sigBase64}" alt="등록 서명 미리보기" />`;
});

$('genSampleStampBtn').addEventListener('click', () => {
  const c1 = document.createElement('canvas');
  c1.width = 220; c1.height = 220;
  const g1 = c1.getContext('2d');
  g1.strokeStyle = '#C81E1E'; g1.lineWidth = 7;
  g1.beginPath(); g1.arc(110, 110, 96, 0, Math.PI * 2); g1.stroke();
  g1.lineWidth = 2; g1.beginPath(); g1.arc(110, 110, 84, 0, Math.PI * 2); g1.stroke();
  g1.fillStyle = '#C81E1E'; g1.font = 'bold 22px sans-serif'; g1.textAlign = 'center';
  g1.fillText('OFFICIAL', 110, 88); g1.fillText('SEAL', 110, 118); g1.font = 'bold 16px sans-serif'; g1.fillText('EXPORT AUTH', 110, 148);
  state.sealBase64 = c1.toDataURL('image/png');
  $('sealPreview').innerHTML = `<img src="${state.sealBase64}" alt="샘플 인장" />`;

  const c2 = document.createElement('canvas');
  c2.width = 360; c2.height = 130;
  const g2 = c2.getContext('2d');
  g2.strokeStyle = '#1E3A8A'; g2.lineWidth = 4; g2.lineCap = 'round';
  g2.beginPath(); g2.moveTo(28, 92); g2.bezierCurveTo(75, 22, 130, 108, 185, 48); g2.bezierCurveTo(225, 20, 260, 95, 332, 62); g2.stroke();
  state.sigBase64 = c2.toDataURL('image/png');
  $('sigPreview').innerHTML = `<img src="${state.sigBase64}" alt="샘플 서명" />`;
});

$('saveBrandingBtn').addEventListener('click', async () => {
  const res = await fetch(`/api/companies/${encodeURIComponent(companyId())}/branding`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sealImageBase64: state.sealBase64 || undefined,
      sealWidthMm: Number($('sealWidthMm').value) || 24,
      sealHeightMm: Number($('sealHeightMm').value) || 24,
      signatureImageBase64: state.sigBase64 || undefined,
      signatureWidthMm: Number($('sigWidthMm').value) || 42,
      signatureHeightMm: Number($('sigHeightMm').value) || 16,
    }),
  });
  const data = await res.json();
  $('brandingStatus').textContent = res.ok
    ? `저장 완료 (인장: ${data.hasSeal ? '등록됨' : '없음'}, 서명: ${data.hasSignature ? '등록됨' : '없음'})`
    : (data.error || '저장 실패');
});

async function downloadBinary(url, payload, defaultName) {
  if (state.sealBase64 || state.sigBase64) {
    await $('saveBrandingBtn').click();
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json();
    alert(err.error || '생성 실패');
    return;
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

document.querySelectorAll('.doc-dl').forEach(btn => {
  btn.addEventListener('click', () => {
    const docType = btn.dataset.doc;
    const bundle = collectBundle();
    downloadBinary('/api/documents/pdf', { docType, bundle }, `${docType}_${bundle.terms.invoiceNo}.pdf`);
  });
});

$('downloadXlsxBtn').addEventListener('click', () => {
  const bundle = collectBundle();
  downloadBinary('/api/documents/xlsx', { bundle }, `Export_${bundle.terms.invoiceNo}.xlsx`);
});

renderTables();
runHsSearch();
