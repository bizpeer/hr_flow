import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import {
  CompanyBrandingStore,
  CompanyInventoryHsStore,
  buildExportWorkbook,
  calculateTotalsAndChecks,
  createExportDocsService,
  lookupHsByCode,
  normalizeExportBundle,
  parseXtoWorkbook,
  recommendHsWithGemini,
  renderExportPdf,
  sanitizeSpreadsheetText,
  searchCustomsOpenApi,
  searchHsCatalog,
  type ExportBundle,
} from '../src/index.js';

// Minimal valid 1x1 transparent PNG
const VALID_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createNeutralFixtureBundle(companyId = 'SAMPLE_CORP') {
  return normalizeExportBundle({
    companyId,
    shipper: {
      companyName: 'Sample Export Co., Ltd.',
      addressLine1: '123 Teheran-ro, Gangnam-gu',
      addressLine2: 'Seoul, Republic of Korea',
      telFax: '+82-2-0000-0000',
      signerName: 'Hong Gildong',
      signerTitle: 'CEO',
    },
    consignee: {
      companyName: 'Global Buyer Trading Ltd.',
      addressLine1: '100 Harbour Road, Suite 1200',
      addressLine2: 'Hong Kong',
      telFax: '+852-0000-0000',
      destination: 'Hong Kong',
    },
    bank: {
      bankName: 'Sample Bank',
      bankAddress: 'SEOUL, REPUBLIC OF KOREA',
      swiftCode: 'SAMPLEKRSE',
      accountNo: '000-000000-00-00000',
      beneficiary: 'Sample Export Co., Ltd.',
    },
    terms: {
      offerNo: 'OF-202612-0001',
      offerDate: '2026-12-04',
      proformaNo: 'PI-202612-0001',
      proformaDate: '2026-12-04',
      invoiceNo: 'CI-202612-0001',
      invoiceDate: '2026-12-04',
      finalDestination: 'Hong Kong',
      buyerPoNo: 'PO-2026-1204',
    } as ExportBundle['terms'],
    items: [
      { itemType: 'Goods', description: 'Hyaluronic Acid Moisture Serum 50ml', hsCode: '3304.99.1000', unit: 'EA', quantity: 200, unitPrice: 18 },
      { itemType: 'Goods', description: 'Wireless Bluetooth Earbuds', hsCode: '8518.30.9000', unit: 'EA', quantity: 50, unitPrice: 45 },
      { itemType: 'Shipping', description: 'Air Express Freight', hsCode: '', unit: 'CTN', quantity: 3, unitPrice: 180 },
    ] as ExportBundle['items'],
    packing: [
      { cartonMarks: '1 - 2', description: 'Moisture Serum Carton', hsCode: '3304.99.1000', cartons: 2, unitNetWeightKg: 8, unitGrossWeightKg: 10, lengthCm: 44, widthCm: 40, heightCm: 38 },
      { cartonMarks: '3', description: 'Wireless Earbuds Carton', hsCode: '8518.30.9000', cartons: 1, unitNetWeightKg: 4, unitGrossWeightKg: 5, lengthCm: 35, widthCm: 28, heightCm: 24 },
    ] as ExportBundle['packing'],
  });
}

test('1. Multi-industry HS Code lookup & product-name recommendation across consumer goods, electronics, appliances, and construction equipment', () => {
  const cases: { query: string; expectedPrefix: string }[] = [
    { query: '기초화장품 세럼 크림', expectedPrefix: '3304.99' },
    { query: '주베룩 스킨부스터 Juvelook', expectedPrefix: '3304.99.9000' },
    { query: '런닝화 메쉬 운동화', expectedPrefix: '6404.11' },
    { query: '면 티셔츠 니트 상의', expectedPrefix: '6109.10' },
    { query: '무선 블루투스 이어폰 TWS', expectedPrefix: '8518.30.9000' },
    { query: '메모리 반도체 DRAM 칩', expectedPrefix: '8542.32' },
    { query: '가정용 냉장고 김치냉장고', expectedPrefix: '8418.10' },
    { query: '자주식 유압 굴착기 포크레인', expectedPrefix: '8429.52.1000' },
  ];

  for (const c of cases) {
    const results = searchHsCatalog(c.query, { limit: 3 });
    assert.ok(results.length >= 1, `Expected HS suggestions for "${c.query}"`);
    assert.ok(
      results[0].hsCode.startsWith(c.expectedPrefix),
      `Query "${c.query}" top code ${results[0].hsCode} did not start with ${c.expectedPrefix}`,
    );
    assert.ok(results[0].clipUrl.includes('unipass.customs.go.kr'));
  }

  const exact = lookupHsByCode('8429521000');
  assert.equal(exact.validFormat, true);
  assert.equal(exact.formattedCode, '8429.52.1000');
  assert.equal(exact.hs6, '842952');
  assert.equal(exact.exactMatch?.defaultUnit, 'UNIT');

  const invalid = lookupHsByCode('9999');
  assert.equal(invalid.validFormat, false);
});

test('2. Company-scoped ERP inventory item linkage & tenant isolation', () => {
  const store = new CompanyInventoryHsStore();
  const erpItems = [
    { id: 'item-1', code: 'SG-CPU-01', name: 'AMD 프로세서 CPU 칩', unit: 'EA', salePrice: 120 },
    { id: 'item-2', code: 'SG-SSD-02', name: 'NVMe 외장 SSD 1TB', unit: 'EA', salePrice: 85 },
  ];

  const initial = store.suggestForItems('COMPANY_A', erpItems);
  assert.equal(initial.length, 2);
  assert.equal(initial[0].recommendedHsCode, '8542.31.1000');
  assert.equal(initial[1].recommendedHsCode, '8523.51.1000');

  // Confirm & override mapping for COMPANY_A only
  store.saveMapping({
    companyId: 'COMPANY_A',
    itemId: 'item-1',
    itemCode: 'SG-CPU-01',
    itemName: 'AMD 프로세서 CPU 칩',
    hsCode: '8542311000',
    exportDescriptionEn: 'Microprocessor IC (AMD)',
    defaultUnit: 'PCS',
    defaultUnitPriceUsd: 135,
    pcsPerBox: 50,
  });

  const afterSaveA = store.suggestForItems('COMPANY_A', erpItems);
  assert.equal(afterSaveA[0].confidence, 'CONFIRMED');
  assert.equal(afterSaveA[0].savedMapping?.exportDescriptionEn, 'Microprocessor IC (AMD)');

  // COMPANY_B must NOT see COMPANY_A mappings
  assert.equal(store.listMappings('COMPANY_B').length, 0);
  assert.throws(() => store.listMappings('../evil'), /companyId/);
});

test('3. Standard 7-sheet workbook generation, 3-point validation, and round-trip integrity', async () => {
  const fixture = createNeutralFixtureBundle('SAMPLE_CORP');
  const totals = calculateTotalsAndChecks(fixture);
  assert.equal(totals.goodsSubtotal, 5850);
  assert.equal(totals.shippingAndOtherTotal, 540);
  assert.equal(totals.grandTotal, 6390);
  assert.equal(totals.totalGoodsQty, 250);
  assert.equal(totals.totalCartons, 3);
  assert.equal(totals.totalNetWeightKg, 20);
  assert.equal(totals.totalGrossWeightKg, 25);
  assert.equal(totals.check1PiEqualsCi, 'PASS');
  assert.equal(totals.check2NetLeGross, 'PASS');
  assert.equal(totals.check3GoodsHsCode, 'PASS');

  // Round-trip generate 7-sheet .xlsx with seal + signature & parse back!
  const brandingStore = new CompanyBrandingStore();
  const branding = brandingStore.upsert({
    companyId: 'SAMPLE_CORP',
    sealImageBase64: VALID_1X1_PNG_BASE64,
    signatureImageBase64: VALID_1X1_PNG_BASE64,
  });

  const rebuiltBuf = await buildExportWorkbook(fixture, branding);
  assert.ok(rebuiltBuf.length > 5000);
  const reparsed = await parseXtoWorkbook(rebuiltBuf, 'SAMPLE_CORP');
  const reparsedTotals = calculateTotalsAndChecks(reparsed.bundle);
  assert.equal(reparsedTotals.grandTotal, 6390);
  assert.equal(reparsedTotals.totalCartons, 3);
  assert.ok(reparsed.extractedSealBase64);
  assert.ok(reparsed.extractedSignatureBase64);
});

test('4. Stamp & Signature security validation, formula-injection defense, and A4 PDF generation (OFFER, PI, CI, PL, ALL)', async () => {
  assert.equal(sanitizeSpreadsheetText('=CMD|\' /C calc\'!A0'), '\'=CMD|\' /C calc\'!A0');

  const brandingStore = new CompanyBrandingStore();
  // Reject SVG/HTML disguised as base64 image
  const fakeSvgBase64 = Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
  assert.throws(
    () => brandingStore.upsert({ companyId: 'SEC_TEST', sealImageBase64: fakeSvgBase64 }),
    /PNG 또는 JPEG/,
  );

  const branding = brandingStore.upsert({
    companyId: 'SEC_TEST',
    sealImageBase64: VALID_1X1_PNG_BASE64,
    sealWidthMm: 24,
    sealHeightMm: 24,
    signatureImageBase64: VALID_1X1_PNG_BASE64,
    signatureWidthMm: 42,
    signatureHeightMm: 16,
  });

  const bundle = normalizeExportBundle({
    companyId: 'SEC_TEST',
    shipper: {
      companyName: '에스지앤플래닛 수출사업부 (SGN Export)',
      addressLine1: '100 Teheran-ro, Gangnam-gu',
      addressLine2: 'Seoul, Republic of Korea',
      telFax: '+82-2-1234-5678',
      signerName: 'Gildong Hong',
      signerTitle: 'Managing Director',
    },
    consignee: {
      companyName: 'Global Trade Partners LLC',
      addressLine1: '500 Market Street',
      addressLine2: 'San Francisco, CA, USA',
      telFax: '+1-415-555-0199',
      destination: 'San Francisco, USA',
    },
    bank: {
      bankName: 'SHINHAN BANK',
      bankAddress: 'SEOUL, KOREA',
      swiftCode: 'SHBKKRSE',
      accountNo: '180-001-999999',
      beneficiary: 'SGN Export',
    },
    items: [
      {
        lineNo: 1,
        itemType: 'Goods',
        description: 'Wireless Bluetooth Earbuds Pro',
        hsCode: '8518.30.9000',
        unit: 'EA',
        quantity: 500,
        unitPrice: 42.5,
        amount: 21250,
        shippingMarks: 'SGN-US',
        notes: 'ANC Bluetooth 5.4',
      },
    ],
    packing: [
      {
        lineNo: 1,
        cartonMarks: '1 - 5',
        presetName: 'Earbuds Master Carton',
        description: 'Earbuds Master Carton',
        hsCode: '8518.30.9000',
        cartons: 5,
        unitNetWeightKg: 9.2,
        unitGrossWeightKg: 10.5,
        lengthCm: 48,
        widthCm: 36,
        heightCm: 32,
        totalNetWeightKg: 46,
        totalGrossWeightKg: 52.5,
        cbm: 0.2765,
        airVolWeightKg: 55.3,
      },
    ],
  });

  for (const docType of ['OFFER', 'PI', 'CI', 'PL', 'ALL'] as const) {
    const pdfBuf = await renderExportPdf(bundle, docType, branding);
    const asciiHead = pdfBuf.subarray(0, 8).toString('ascii');
    const latinBody = pdfBuf.toString('latin1');
    assert.ok(asciiHead.startsWith('%PDF-1.7'), `${docType} header was ${asciiHead}`);
    assert.ok(latinBody.includes('/PrintScaling /None'), `${docType} missing PrintScaling None`);
    const pageCount = (latinBody.match(/\/Type\s*\/Page\b/g) || []).length;
    if (docType === 'ALL') {
      assert.ok(pageCount >= 4, `Expected >= 4 pages for ALL set, got ${pageCount}`);
    } else {
      assert.equal(pageCount, 1, `Expected 1 A4 page for ${docType}, got ${pageCount}`);
    }
  }
});

test('5. Standalone Webservice HTTP REST API & HR-Flow auth/tenant guard verification', async () => {
  const { server } = createExportDocsService({
    allowedOrigins: ['https://hr-flow-chj.pages.dev', 'https://work-flow.trade'],
    externalHs: {
      customsApiKey: 'mock-customs-key',
      fetchImpl: async () =>
        new Response(
          `<response><body><items><item><hsSgn>6402992000</hsSgn><korePrnm>고무플라스틱 운동화</korePrnm><englPrnm>Rubber Sneakers</englPrnm><qtyUt>PR</qtyUt></item></items></body></response>`,
          { status: 200, headers: { 'Content-Type': 'application/xml' } },
        ),
      geminiRunner: async () =>
        JSON.stringify({
          candidates: [
            {
              hsCode: '8429.52.1000',
              nameKo: '360도 회전 유압 굴착기',
              nameEn: 'Hydraulic Excavator (360-deg)',
              defaultUnit: 'UNIT',
              confidence: 'HIGH',
              reasoning: '자주식 상부 360도 회전 기계식 굴착기는 제8429.52호에 분류됩니다.',
              checkPoint: '무한궤도식/타이어식 여부 및 신품/중고 요건 확인',
            },
          ],
        }),
    },
    verifyAuthToken: async (token, requestedCompanyId) => {
      if (token !== 'valid-token-comp-a') throw new Error('Invalid token');
      return { uid: 'user-1', companyId: requestedCompanyId === 'COMP_A' ? 'COMP_A' : 'COMP_A', name: '홍길동' };
    },
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Health + CORS check
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://hr-flow-chj.pages.dev' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('access-control-allow-origin'), 'https://hr-flow-chj.pages.dev');

    const tradeRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://work-flow.trade' },
    });
    assert.equal(tradeRes.status, 200);
    assert.equal(tradeRes.headers.get('access-control-allow-origin'), 'https://work-flow.trade');

    for (const badOrigin of ['http://work-flow.trade', 'https://sub.work-flow.trade', 'http://evil.hr-flow-chj.pages.dev']) {
      const badRes = await fetch(`${baseUrl}/api/health`, { headers: { Origin: badOrigin } });
      assert.equal(badRes.headers.get('access-control-allow-origin'), null, `Must reject ${badOrigin}`);
    }

    // Public HS search & exact code lookup + static UI HTML
    const uiRes = await fetch(`${baseUrl}/`);
    assert.equal(uiRes.status, 200);
    assert.ok((await uiRes.text()).includes('Export Docs Webservice'));

    const hsRes = await fetch(`${baseUrl}/api/hs/search?q=${encodeURIComponent('신발 운동화')}`);
    assert.equal(hsRes.status, 200);
    const hsJson = (await hsRes.json()) as { count: number };
    assert.ok(hsJson.count >= 1);

    const codeRes = await fetch(`${baseUrl}/api/hs/code/3304.99.9000`);
    assert.equal(codeRes.status, 200);

    // ERP mapping PUT & GET + XLSX parse & XLSX generate via REST API
    const mapPut = await fetch(`${baseUrl}/api/companies/COMP_A/erp-mappings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({
        itemId: 'ERP-99',
        itemCode: 'EX-99',
        itemName: 'Excavator',
        hsCode: '8429.52.1000',
        exportDescriptionEn: 'Hydraulic Excavator',
        defaultUnit: 'UNIT',
        defaultUnitPriceUsd: 45000,
      }),
    });
    assert.equal(mapPut.status, 200);

    const mapGet = await fetch(`${baseUrl}/api/companies/COMP_A/erp-mappings`, {
      headers: { Authorization: 'Bearer valid-token-comp-a' },
    });
    assert.equal(mapGet.status, 200);

    // External XLSX import endpoint must remain removed (404)
    const parseRes = await fetch(`${baseUrl}/api/xlsx/parse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({ companyId: 'COMP_A', fileBase64: '' }),
    });
    assert.equal(parseRes.status, 404);

    const xlsxGenRes = await fetch(`${baseUrl}/api/documents/xlsx`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({ bundle: createNeutralFixtureBundle('COMP_A') }),
    });
    assert.equal(xlsxGenRes.status, 200);
    assert.ok((await xlsxGenRes.arrayBuffer()).byteLength > 4000);

    // Unauthenticated call to protected tenant endpoint must fail 401
    const unauthRes = await fetch(`${baseUrl}/api/erp/items/suggest-hs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId: 'COMP_A', items: [] }),
    });
    assert.equal(unauthRes.status, 401);

    // Cross-tenant access (token for COMP_A requesting COMP_B) must fail 403
    const crossTenantRes = await fetch(`${baseUrl}/api/erp/items/suggest-hs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({ companyId: 'COMP_B', items: [] }),
    });
    assert.equal(crossTenantRes.status, 403);

    // Authorized COMP_A branding + A4 PDF generation via REST API
    const brandRes = await fetch(`${baseUrl}/api/companies/COMP_A/branding`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({
        sealImageBase64: VALID_1X1_PNG_BASE64,
        signatureImageBase64: VALID_1X1_PNG_BASE64,
      }),
    });
    assert.equal(brandRes.status, 200);

    const pdfRes = await fetch(`${baseUrl}/api/documents/pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({
        docType: 'CI',
        bundle: {
          companyId: 'COMP_A',
          items: [
            {
              itemType: 'Goods',
              description: 'Hydraulic Excavator',
              hsCode: '8429.52.1000',
              unit: 'UNIT',
              quantity: 1,
              unitPrice: 45000,
            },
          ],
          packing: [
            {
              cartonMarks: '1',
              description: 'Excavator Unit',
              hsCode: '8429.52.1000',
              cartons: 1,
              unitNetWeightKg: 1680,
              unitGrossWeightKg: 1750,
              lengthCm: 350,
              widthCm: 100,
              heightCm: 230,
            },
          ],
        },
      }),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.ok(pdfBytes.subarray(0, 5).toString('ascii').startsWith('%PDF-'));

    // External Customs OpenAPI + Gemini AI recommendation endpoint
    const aiRes = await fetch(`${baseUrl}/api/hs/ai-recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: '1.7톤 미니 유압 굴착기',
        specification: '360도 회전 자주식',
        category: 'CONSTRUCTION_MACHINERY',
      }),
    });
    assert.equal(aiRes.status, 200);
    const aiJson = (await aiRes.json()) as { aiEnabled: boolean; results: Array<{ hsCode: string; source: string }> };
    assert.equal(aiJson.aiEnabled, true);
    assert.equal(aiJson.results[0].hsCode, '8429.52.1000');
    assert.equal(aiJson.results[0].source, 'GEMINI_AI_ASSIST');

    // Direct unit check on Customs OpenAPI JSON response mode & Gemini helper
    const customsJsonHits = await searchCustomsOpenApi('스마트폰', {
      customsApiKey: 'test-key',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            items: [{ hsSgn: '8517130000', korePrnm: '스마트폰', englPrnm: 'Smartphones', qtyUt: 'EA' }],
          }),
          { status: 200 },
        ),
    });
    assert.equal(customsJsonHits[0]?.hsCode, '8517.13.0000');
    assert.equal(customsJsonHits[0]?.source, 'CUSTOMS_OPEN_API');

    const directAi = await recommendHsWithGemini(
      { query: '무선 이어폰' },
      {
        geminiRunner: async () =>
          JSON.stringify({
            candidates: [
              {
                hsCode: '8518.30.9000',
                nameKo: '무선 이어폰',
                nameEn: 'Wireless Earbuds',
                defaultUnit: 'EA',
                confidence: 'HIGH',
                reasoning: '음성 재생용 무선 헤드폰·이어폰 결합기기는 8518.30에 해당',
                checkPoint: '블루투스 전파인증 확인',
              },
            ],
          }),
      },
    );
    assert.equal(directAi.suggestions[0]?.hsCode, '8518.30.9000');

    // Unconfirmed Export Drafts CRUD + ERP Bootstrap
    const saveDraftRes = await fetch(`${baseUrl}/api/companies/COMP_A/drafts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token-comp-a',
      },
      body: JSON.stringify({
        title: '홍콩 바이어 12월 미확정 수출 견적',
        bundle: createNeutralFixtureBundle('COMP_A'),
      }),
    });
    assert.equal(saveDraftRes.status, 200);
    const savedDraftJson = (await saveDraftRes.json()) as { draft: { id: string; title: string } };
    assert.ok(savedDraftJson.draft.id);

    const listDraftRes = await fetch(`${baseUrl}/api/companies/COMP_A/drafts`, {
      headers: { Authorization: 'Bearer valid-token-comp-a' },
    });
    assert.equal(listDraftRes.status, 200);
    const listedDrafts = (await listDraftRes.json()) as { drafts: Array<{ id: string }> };
    assert.equal(listedDrafts.drafts.length, 1);

    const bootRes = await fetch(`${baseUrl}/api/companies/COMP_A/erp-bootstrap`, {
      headers: { Authorization: 'Bearer valid-token-comp-a' },
    });
    assert.equal(bootRes.status, 200);

    const delDraftRes = await fetch(`${baseUrl}/api/companies/COMP_A/drafts/${savedDraftJson.draft.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer valid-token-comp-a' },
    });
    assert.equal(delDraftRes.status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
