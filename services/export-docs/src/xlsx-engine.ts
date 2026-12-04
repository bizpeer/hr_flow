import JSZip from 'jszip';
import {
  calculateTotalsAndChecks,
  normalizeExportBundle,
  roundTo,
} from './document-model.js';
import type {
  BankInfo,
  CompanyBranding,
  ExportBundle,
  ExportLineItem,
  PackingLine,
  PartyInfo,
} from './types.js';

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#10;/g, '\n')
    .replace(/&#13;/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function excelSerialToIsoDate(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const num = Number(trimmed);
  if (Number.isFinite(num) && num >= 25000 && num <= 80000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(num) * 86_400_000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  return trimmed;
}

function parseSheetCells(xml: string, sharedStrings: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const cm of xml.matchAll(/<c\s+([^/>]+)>([\s\S]*?)<\/c>/g)) {
    const attrs = cm[1];
    const body = cm[2];
    const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
    if (!ref) continue;
    const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
    const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
    const isMatch = body.match(/<is>([\s\S]*?)<\/is>/);
    let val = '';
    if (t === 's' && vMatch) {
      val = sharedStrings[Number(vMatch[1])] ?? '';
    } else if (isMatch) {
      const texts = [...isMatch[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x =>
        decodeXmlEntities(x[1]),
      );
      val = texts.join('');
    } else if (vMatch) {
      val = decodeXmlEntities(vMatch[1]);
    }
    if (val !== '') {
      map.set(ref, val);
    }
  }
  return map;
}

export async function parseXtoWorkbook(
  buffer: Buffer,
  companyId = 'DEMO_COMPANY',
): Promise<{
  bundle: ExportBundle;
  extractedSealBase64?: string;
  extractedSignatureBase64?: string;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const wbFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!wbFile || !relsFile) {
    throw new Error('유효한 Excel(.xlsx) 워크북 구조가 아닙니다.');
  }

  const wbXml = await wbFile.async('string');
  const relsXml = await relsFile.async('string');
  const sharedXml = zip.file('xl/sharedStrings.xml')
    ? await zip.file('xl/sharedStrings.xml')!.async('string')
    : '';

  const sharedStrings: string[] = [];
  if (sharedXml) {
    for (const si of sharedXml.matchAll(/<si[\s>][\s\S]*?<\/si>/g)) {
      const parts = [...si[0].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m =>
        decodeXmlEntities(m[1]),
      );
      sharedStrings.push(parts.join(''));
    }
  }

  const relTargets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    relTargets.set(m[1], 'xl/' + m[2].replace(/^\/+/, '').replace(/^xl\//, ''));
  }

  const sheetByName = new Map<string, Map<string, string>>();
  for (const sm of wbXml.matchAll(/<sheet[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const sheetName = decodeXmlEntities(sm[1]);
    const rId = sm[2];
    const target = relTargets.get(rId);
    if (target && zip.file(target)) {
      const xml = await zip.file(target)!.async('string');
      sheetByName.set(sheetName, parseSheetCells(xml, sharedStrings));
    }
  }

  const master = sheetByName.get('00_MASTER_DB') ?? new Map<string, string>();
  const input = sheetByName.get('01_DATA_INPUT');
  if (!input) {
    throw new Error('[01_DATA_INPUT] 시트를 찾을 수 없습니다. XTO 수출 자동화 양식인지 확인해 주세요.');
  }

  const getIn = (ref: string) => (input.get(ref) ?? '').trim();
  const getMaster = (ref: string) => (master.get(ref) ?? '').trim();

  // Resolve Shipper from 00_MASTER_DB rows 7..11
  const shipperKey = getIn('C11');
  let shipper: PartyInfo = {
    companyName: shipperKey || 'Exporter Co., Ltd.',
    addressLine1: '',
    addressLine2: 'Republic of Korea',
    telFax: '',
    signerName: 'Authorized Signatory',
    signerTitle: 'CEO',
    taxId: '',
  };
  for (let r = 7; r <= 11; r++) {
    const key = getMaster(`B${r}`);
    if (key && (key === shipperKey || (!shipperKey && r === 7))) {
      shipper = {
        companyName: getMaster(`C${r}`) || key,
        addressLine1: getMaster(`D${r}`),
        addressLine2: getMaster(`E${r}`),
        telFax: getMaster(`F${r}`),
        signerName: getMaster(`G${r}`),
        signerTitle: getMaster(`H${r}`),
        taxId: getMaster(`I${r}`),
      };
      break;
    }
  }

  // Resolve Consignee from 00_MASTER_DB rows 15..19
  const buyerKey = getIn('C12');
  let consignee: PartyInfo = {
    companyName: buyerKey || 'Overseas Buyer Ltd.',
    addressLine1: '',
    addressLine2: '',
    telFax: '',
    destination: getIn('H9'),
    contactAttn: '',
  };
  for (let r = 15; r <= 19; r++) {
    const key = getMaster(`B${r}`);
    if (key && (key === buyerKey || (!buyerKey && r === 15))) {
      consignee = {
        companyName: getMaster(`C${r}`) || key,
        addressLine1: getMaster(`D${r}`),
        addressLine2: getMaster(`E${r}`),
        telFax: getMaster(`F${r}`),
        destination: getMaster(`G${r}`) || getIn('H9'),
        contactAttn: getMaster(`H${r}`),
      };
      break;
    }
  }

  // Resolve Bank from 00_MASTER_DB rows 23..25
  const bankKey = getIn('C14');
  let bank: BankInfo = {
    bankName: '',
    bankAddress: '',
    swiftCode: '',
    accountNo: '',
    beneficiary: shipper.companyName,
  };
  for (let r = 23; r <= 25; r++) {
    const key = getMaster(`B${r}`);
    if (key && (key === bankKey || (!bankKey && r === 23))) {
      bank = {
        bankName: getMaster(`C${r}`),
        bankAddress: getMaster(`D${r}`),
        swiftCode: getMaster(`E${r}`),
        accountNo: getMaster(`F${r}`),
        beneficiary: getMaster(`G${r}`) || shipper.companyName,
      };
      break;
    }
  }

  // Parse Order Line Items (rows 21..35 or up to 50)
  const items: Partial<ExportLineItem>[] = [];
  for (let r = 21; r <= 35; r++) {
    const desc = getIn(`C${r}`);
    if (!desc) continue;
    const rawType = getIn(`B${r}`);
    const itemType =
      rawType === 'Shipping' || rawType === 'Other' ? rawType : 'Goods';
    const rawMarks = getIn(`I${r}`);
    items.push({
      itemType,
      description: desc,
      hsCode: itemType === 'Goods' ? getIn(`D${r}`) : '',
      unit: getIn(`E${r}`) || 'EA',
      quantity: Number(getIn(`F${r}`)) || 0,
      unitPrice: Number(getIn(`G${r}`)) || 0,
      shippingMarks: rawMarks && !/^\d+$/.test(rawMarks) ? rawMarks : 'N/M',
      notes: getIn(`J${r}`),
    });
  }

  // Parse Packing Plan (rows 40..49)
  const packing: Partial<PackingLine>[] = [];
  for (let r = 40; r <= 49; r++) {
    const preset = getIn(`C${r}`);
    const desc = getIn(`D${r}`);
    if (!preset && !desc) continue;
    packing.push({
      cartonMarks: getIn(`B${r}`) || String(packing.length + 1),
      presetName: preset || desc,
      description: desc || preset,
      hsCode: getIn(`E${r}`),
      cartons: Number(getIn(`F${r}`)) || 0,
      unitNetWeightKg: Number(getIn(`G${r}`)) || 0,
      unitGrossWeightKg: Number(getIn(`H${r}`)) || 0,
      lengthCm: Number(getIn(`I${r}`)) || 0,
      widthCm: Number(getIn(`J${r}`)) || 0,
      heightCm: Number(getIn(`K${r}`)) || 0,
    });
  }

  const bundle = normalizeExportBundle({
    companyId,
    shipper,
    consignee,
    bank,
    terms: {
      offerNo: getIn('C5'),
      offerDate: excelSerialToIsoDate(getIn('C6')),
      proformaNo: getIn('C7'),
      proformaDate: excelSerialToIsoDate(getIn('C8')),
      invoiceNo: getIn('C9'),
      invoiceDate: excelSerialToIsoDate(getIn('C10')),
      notifyParty: getIn('C13') || 'Same as Consignee',
      lcNoAndDate: getIn('C15'),
      lcIssuingBank: getIn('C16'),
      buyerPoNo: getIn('C17'),
      currency: getIn('H5') || 'USD',
      deliveryTerm: getIn('H6') || 'FOB in Korea Port',
      paymentTerm: getIn('H7') || 'US Dollar T/T in Advance',
      portOfLoading: getIn('H8') || 'Incheon, Korea',
      finalDestination: getIn('H9') || consignee.destination || '',
      departureDate: excelSerialToIsoDate(getIn('H10')),
      carrier: getIn('H11'),
      countryOfOrigin: getIn('H12') || 'Republic of Korea',
      shipmentLeadTime: getIn('H13'),
      offerValidity: getIn('H14'),
      packingSpec: getIn('H15'),
      inspectionTerm: getIn('H16'),
      remarks: getIn('H17'),
    },
    items: items as ExportLineItem[],
    packing: packing as PackingLine[],
  });

  const img1 = zip.file('xl/media/image1.png');
  const img2 = zip.file('xl/media/image2.png');
  const extractedSealBase64 = img1 ? (await img1.async('nodebuffer')).toString('base64') : undefined;
  const extractedSignatureBase64 = img2
    ? (await img2.async('nodebuffer')).toString('base64')
    : undefined;

  return { bundle, extractedSealBase64, extractedSignatureBase64 };
}

type CellSpec =
  | { col: string; value: string; style?: number }
  | { col: string; num: number; style?: number; formula?: string }
  | { col: string; strFormula: string; cached: string; style?: number };

function renderRowXml(rowNo: number, cells: CellSpec[]): string {
  const parts = cells.map(c => {
    const ref = `${c.col}${rowNo}`;
    const sAttr = c.style !== undefined ? ` s="${c.style}"` : '';
    if ('num' in c) {
      const fXml = c.formula ? `<f>${escapeXml(c.formula)}</f>` : '';
      return `<c r="${ref}"${sAttr}>${fXml}<v>${Number.isFinite(c.num) ? c.num : 0}</v></c>`;
    }
    if ('strFormula' in c) {
      return `<c r="${ref}" t="str"${sAttr}><f>${escapeXml(c.strFormula)}</f><v>${escapeXml(c.cached)}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${escapeXml(c.value)}</t></is></c>`;
  });
  return `<row r="${rowNo}">${parts.join('')}</row>`;
}

function buildSheetXml(options: {
  rows: { rowNo: number; cells: CellSpec[] }[];
  colWidths?: number[];
  landscape?: boolean;
  hasDrawing?: boolean;
}): string {
  const colsXml = options.colWidths
    ? `<cols>${options.colWidths
        .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
        .join('')}</cols>`
    : '';
  const orientation = options.landscape ? 'landscape' : 'portrait';
  const drawingTag = options.hasDrawing ? '<drawing r:id="rId1"/>' : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  ${colsXml}
  <sheetData>${options.rows.map(r => renderRowXml(r.rowNo, r.cells)).join('')}</sheetData>
  <pageMargins left="0.38" right="0.38" top="0.42" bottom="0.42" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="${orientation}" fitToWidth="1" fitToHeight="0"/>
  ${drawingTag}
</worksheet>`;
}

function buildSignatureDrawingXml(opts: {
  hasSeal: boolean;
  hasSignature: boolean;
  anchorRow: number;
}): string {
  const anchors: string[] = [];
  if (opts.hasSignature) {
    anchors.push(`<xdr:twoCellAnchor editAs="oneCell">
      <xdr:from><xdr:col>4</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>${opts.anchorRow}</xdr:row><xdr:rowOff>45000</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>5</xdr:col><xdr:colOff>520000</xdr:colOff><xdr:row>${opts.anchorRow + 3}</xdr:row><xdr:rowOff>45000</xdr:rowOff></xdr:to>
      <xdr:pic>
        <xdr:nvPicPr><xdr:cNvPr id="2" name="Authorized Signature"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
        <xdr:blipFill><a:blip r:embed="rIdSig"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
        <xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
      </xdr:pic>
      <xdr:clientData/>
    </xdr:twoCellAnchor>`);
  }
  if (opts.hasSeal) {
    anchors.push(`<xdr:twoCellAnchor editAs="oneCell">
      <xdr:from><xdr:col>5</xdr:col><xdr:colOff>580000</xdr:colOff><xdr:row>${opts.anchorRow}</xdr:row><xdr:rowOff>15000</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>6</xdr:col><xdr:colOff>620000</xdr:colOff><xdr:row>${opts.anchorRow + 3}</xdr:row><xdr:rowOff>85000</xdr:rowOff></xdr:to>
      <xdr:pic>
        <xdr:nvPicPr><xdr:cNvPr id="3" name="Company Stamp"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
        <xdr:blipFill><a:blip r:embed="rIdSeal"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
        <xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
      </xdr:pic>
      <xdr:clientData/>
    </xdr:twoCellAnchor>`);
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  ${anchors.join('\n')}
</xdr:wsDr>`;
}

export async function buildExportWorkbook(
  rawBundle: ExportBundle,
  branding?: CompanyBranding | null,
): Promise<Buffer> {
  const bundle = normalizeExportBundle(rawBundle);
  const totals = calculateTotalsAndChecks(bundle);
  const zip = new JSZip();

  const sealExt = branding?.sealMimeType === 'image/jpeg' ? 'jpg' : 'png';
  const sigExt = branding?.signatureMimeType === 'image/jpeg' ? 'jpg' : 'png';
  const hasSeal = Boolean(branding?.sealImageBase64);
  const hasSignature = Boolean(branding?.signatureImageBase64);
  const hasAnyImage = hasSeal || hasSignature;

  // Sheet 1: 00_MASTER_DB
  const masterRows: { rowNo: number; cells: CellSpec[] }[] = [
    { rowNo: 2, cells: [{ col: 'B', value: '00_MASTER_DB — 수출 문서 자동화 마스터 데이터베이스', style: 1 }] },
    { rowNo: 5, cells: [{ col: 'B', value: '1. 수출자 / 발송인 마스터 (Shipper / Exporter Master)', style: 2 }] },
    {
      rowNo: 6,
      cells: [
        { col: 'B', value: 'Shipper Key', style: 3 },
        { col: 'C', value: 'Company Name', style: 3 },
        { col: 'D', value: 'Address Line 1', style: 3 },
        { col: 'E', value: 'Address Line 2', style: 3 },
        { col: 'F', value: 'Tel / Fax', style: 3 },
        { col: 'G', value: 'Signer Name', style: 3 },
        { col: 'H', value: 'Signer Title', style: 3 },
        { col: 'I', value: 'Tax ID / Biz No.', style: 3 },
      ],
    },
    {
      rowNo: 7,
      cells: [
        { col: 'B', value: bundle.shipper.companyName },
        { col: 'C', value: bundle.shipper.companyName },
        { col: 'D', value: bundle.shipper.addressLine1 },
        { col: 'E', value: bundle.shipper.addressLine2 },
        { col: 'F', value: bundle.shipper.telFax },
        { col: 'G', value: bundle.shipper.signerName || '' },
        { col: 'H', value: bundle.shipper.signerTitle || '' },
        { col: 'I', value: bundle.shipper.taxId || '' },
      ],
    },
    { rowNo: 13, cells: [{ col: 'B', value: '2. 수입자 / 바이어 마스터 (Consignee / Buyer Master)', style: 2 }] },
    {
      rowNo: 14,
      cells: [
        { col: 'B', value: 'Buyer Key', style: 3 },
        { col: 'C', value: 'Company Name', style: 3 },
        { col: 'D', value: 'Address Line 1', style: 3 },
        { col: 'E', value: 'Address Line 2', style: 3 },
        { col: 'F', value: 'Tel / Fax', style: 3 },
        { col: 'G', value: 'Default Destination', style: 3 },
        { col: 'H', value: 'Contact / Attn', style: 3 },
      ],
    },
    {
      rowNo: 15,
      cells: [
        { col: 'B', value: bundle.consignee.companyName },
        { col: 'C', value: bundle.consignee.companyName },
        { col: 'D', value: bundle.consignee.addressLine1 },
        { col: 'E', value: bundle.consignee.addressLine2 },
        { col: 'F', value: bundle.consignee.telFax },
        { col: 'G', value: bundle.consignee.destination || '' },
        { col: 'H', value: bundle.consignee.contactAttn || '' },
      ],
    },
    { rowNo: 21, cells: [{ col: 'B', value: '3. 송금 계좌 마스터 (Remittance Bank Details Master)', style: 2 }] },
    {
      rowNo: 22,
      cells: [
        { col: 'B', value: 'Bank Key', style: 3 },
        { col: 'C', value: 'Bank Name', style: 3 },
        { col: 'D', value: 'Bank Address', style: 3 },
        { col: 'E', value: 'SWIFT / BIC Code', style: 3 },
        { col: 'F', value: 'Account Number', style: 3 },
        { col: 'G', value: 'Beneficiary Name', style: 3 },
      ],
    },
    {
      rowNo: 23,
      cells: [
        { col: 'B', value: bundle.bank.bankName || 'Primary Bank' },
        { col: 'C', value: bundle.bank.bankName },
        { col: 'D', value: bundle.bank.bankAddress },
        { col: 'E', value: bundle.bank.swiftCode },
        { col: 'F', value: bundle.bank.accountNo },
        { col: 'G', value: bundle.bank.beneficiary },
      ],
    },
    { rowNo: 26, cells: [{ col: 'B', value: '4. 품목 및 HS Code 마스터', style: 2 }] },
    {
      rowNo: 27,
      cells: [
        { col: 'B', value: 'Product / Item Name', style: 3 },
        { col: 'C', value: 'Item Type', style: 3 },
        { col: 'D', value: 'HS Code (10-digit)', style: 3 },
        { col: 'E', value: 'Default Unit', style: 3 },
        { col: 'F', value: 'Ref Unit Price', style: 3 },
      ],
    },
  ];
  bundle.items.slice(0, 35).forEach((item, idx) => {
    masterRows.push({
      rowNo: 28 + idx,
      cells: [
        { col: 'B', value: item.description },
        { col: 'C', value: item.itemType },
        { col: 'D', value: item.hsCode },
        { col: 'E', value: item.unit },
        { col: 'F', num: item.unitPrice, style: 4 },
      ],
    });
  });

  // Sheet 2: 01_DATA_INPUT (Exact coordinate compatibility with parseXtoWorkbook!)
  const inputRows: { rowNo: number; cells: CellSpec[] }[] = [
    { rowNo: 1, cells: [{ col: 'A', value: 'EXPORT DOCUMENT AUTOMATION SYSTEM — 01. DATA INPUT (통합 입력 시트)', style: 1 }] },
    {
      rowNo: 4,
      cells: [
        { col: 'A', value: 'A. 문서번호 · 일자 · 당사자', style: 2 },
        { col: 'F', value: 'B. 무역조건 · 운송 · 결제 정보', style: 2 },
        { col: 'K', value: 'C. 실시간 선적 요약 & 오류 검증', style: 2 },
      ],
    },
    {
      rowNo: 5,
      cells: [
        { col: 'A', value: 'Offer Sheet No.', style: 3 },
        { col: 'C', value: bundle.terms.offerNo },
        { col: 'F', value: 'Currency', style: 3 },
        { col: 'H', value: bundle.terms.currency },
        { col: 'K', value: 'Merchandise Subtotal (Goods)', style: 3 },
        { col: 'N', num: totals.goodsSubtotal, formula: 'SUMIF(B21:B35,"Goods",H21:H35)', style: 4 },
      ],
    },
    {
      rowNo: 6,
      cells: [
        { col: 'A', value: 'Offer Date', style: 3 },
        { col: 'C', value: bundle.terms.offerDate },
        { col: 'F', value: 'Delivery Term', style: 3 },
        { col: 'H', value: bundle.terms.deliveryTerm },
        { col: 'K', value: 'Shipping / Other Charges', style: 3 },
        { col: 'N', num: totals.shippingAndOtherTotal, formula: 'SUMIF(B21:B35,"<>Goods",H21:H35)', style: 4 },
      ],
    },
    {
      rowNo: 7,
      cells: [
        { col: 'A', value: 'Proforma Inv. No.', style: 3 },
        { col: 'C', value: bundle.terms.proformaNo },
        { col: 'F', value: 'Payment Term', style: 3 },
        { col: 'H', value: bundle.terms.paymentTerm },
        { col: 'K', value: 'GRAND TOTAL INVOICE', style: 3 },
        { col: 'N', num: totals.grandTotal, formula: 'SUM(H21:H35)', style: 4 },
      ],
    },
    {
      rowNo: 8,
      cells: [
        { col: 'A', value: 'Proforma Inv. Date', style: 3 },
        { col: 'C', value: bundle.terms.proformaDate },
        { col: 'F', value: 'Port of Loading', style: 3 },
        { col: 'H', value: bundle.terms.portOfLoading },
        { col: 'K', value: 'Total Goods Quantity (Pcs)', style: 3 },
        { col: 'N', num: totals.totalGoodsQty, formula: 'SUMIF(B21:B35,"Goods",F21:F35)', style: 4 },
      ],
    },
    {
      rowNo: 9,
      cells: [
        { col: 'A', value: 'CI / PL Invoice No.', style: 3 },
        { col: 'C', value: bundle.terms.invoiceNo },
        { col: 'F', value: 'Final Destination', style: 3 },
        { col: 'H', value: bundle.terms.finalDestination },
        { col: 'K', value: 'Total Packages (Cartons)', style: 3 },
        { col: 'N', num: totals.totalCartons, formula: 'SUM(F40:F49)' },
      ],
    },
    {
      rowNo: 10,
      cells: [
        { col: 'A', value: 'CI / PL Date', style: 3 },
        { col: 'C', value: bundle.terms.invoiceDate },
        { col: 'F', value: 'Departure Date', style: 3 },
        { col: 'H', value: bundle.terms.departureDate },
        { col: 'K', value: 'Total Net Weight (kg)', style: 3 },
        { col: 'N', num: totals.totalNetWeightKg, formula: 'SUM(L40:L49)', style: 4 },
      ],
    },
    {
      rowNo: 11,
      cells: [
        { col: 'A', value: 'Shipper', style: 3 },
        { col: 'C', value: bundle.shipper.companyName },
        { col: 'F', value: 'Carrier / Forwarder', style: 3 },
        { col: 'H', value: bundle.terms.carrier },
        { col: 'K', value: 'Total Gross Weight (kg)', style: 3 },
        { col: 'N', num: totals.totalGrossWeightKg, formula: 'SUM(M40:M49)', style: 4 },
      ],
    },
    {
      rowNo: 12,
      cells: [
        { col: 'A', value: 'Consignee', style: 3 },
        { col: 'C', value: bundle.consignee.companyName },
        { col: 'F', value: 'Country of Origin', style: 3 },
        { col: 'H', value: bundle.terms.countryOfOrigin },
        { col: 'K', value: 'Total Measurement (CBM)', style: 3 },
        { col: 'N', num: totals.totalCbm, formula: 'SUM(N40:N49)', style: 4 },
      ],
    },
    {
      rowNo: 13,
      cells: [
        { col: 'A', value: 'Notify Party', style: 3 },
        { col: 'C', value: bundle.terms.notifyParty },
        { col: 'F', value: 'Shipment Lead Time', style: 3 },
        { col: 'H', value: bundle.terms.shipmentLeadTime },
        { col: 'K', value: 'Air Vol. Weight (/5000)', style: 3 },
        { col: 'N', num: totals.totalAirVolWeightKg, formula: 'SUM(O40:O49)', style: 4 },
      ],
    },
    {
      rowNo: 14,
      cells: [
        { col: 'A', value: 'Bank Account', style: 3 },
        { col: 'C', value: bundle.bank.bankName || 'Primary Bank' },
        { col: 'F', value: 'Offer Validity', style: 3 },
        { col: 'H', value: bundle.terms.offerValidity },
        { col: 'K', value: 'Est. Chargeable Weight', style: 3 },
        { col: 'N', num: totals.chargeableWeightKg, formula: 'MAX(N11,N13)', style: 4 },
      ],
    },
    {
      rowNo: 15,
      cells: [
        { col: 'A', value: 'L/C No. & Date', style: 3 },
        { col: 'C', value: bundle.terms.lcNoAndDate },
        { col: 'F', value: 'Packing Specification', style: 3 },
        { col: 'H', value: bundle.terms.packingSpec },
        { col: 'K', value: '[CHECK 1] PI = CI Total', style: 3 },
        { col: 'N', value: totals.check1PiEqualsCi },
      ],
    },
    {
      rowNo: 16,
      cells: [
        { col: 'A', value: 'L/C Issuing Bank', style: 3 },
        { col: 'C', value: bundle.terms.lcIssuingBank },
        { col: 'F', value: 'Inspection Term', style: 3 },
        { col: 'H', value: bundle.terms.inspectionTerm },
        { col: 'K', value: '[CHECK 2] Weight (N.W.<=G.W.)', style: 3 },
        { col: 'N', strFormula: 'IF(N10<=N11,"PASS","CHECK")', cached: totals.check2NetLeGross },
      ],
    },
    {
      rowNo: 17,
      cells: [
        { col: 'A', value: 'Buyer P.O. / Ref No.', style: 3 },
        { col: 'C', value: bundle.terms.buyerPoNo },
        { col: 'F', value: 'General Remarks', style: 3 },
        { col: 'H', value: bundle.terms.remarks },
        { col: 'K', value: '[CHECK 3] Goods HS Code', style: 3 },
        { col: 'N', strFormula: 'IF(COUNTIFS(B21:B35,"Goods",D21:D35,"")=0,"PASS","MISSING HS")', cached: totals.check3GoodsHsCode },
      ],
    },
    { rowNo: 19, cells: [{ col: 'A', value: 'D. 수출 품목 및 금액 입력 (Order Line Items)', style: 2 }] },
    {
      rowNo: 20,
      cells: [
        { col: 'A', value: 'No.', style: 3 },
        { col: 'B', value: 'Item Type', style: 3 },
        { col: 'C', value: 'Product / Description', style: 3 },
        { col: 'D', value: 'HS Code', style: 3 },
        { col: 'E', value: 'Unit', style: 3 },
        { col: 'F', value: 'Qty', style: 3 },
        { col: 'G', value: 'Unit Price', style: 3 },
        { col: 'H', value: 'Amount', style: 3 },
        { col: 'I', value: 'Shipping Marks', style: 3 },
        { col: 'J', value: 'Notes / Spec', style: 3 },
      ],
    },
  ];

  bundle.items.slice(0, 15).forEach((item, idx) => {
    const r = 21 + idx;
    inputRows.push({
      rowNo: r,
      cells: [
        { col: 'A', num: idx + 1 },
        { col: 'B', value: item.itemType },
        { col: 'C', value: item.description },
        { col: 'D', value: item.hsCode },
        { col: 'E', value: item.unit },
        { col: 'F', num: item.quantity },
        { col: 'G', num: item.unitPrice, style: 4 },
        { col: 'H', num: item.amount, formula: `ROUND(F${r}*G${r},2)`, style: 4 },
        { col: 'I', value: item.shippingMarks },
        { col: 'J', value: item.notes },
      ],
    });
  });

  inputRows.push({ rowNo: 38, cells: [{ col: 'A', value: 'E. 패킹 계획 입력 (Packing Plan)', style: 2 }] });
  inputRows.push({
    rowNo: 39,
    cells: [
      { col: 'A', value: 'No.', style: 3 },
      { col: 'B', value: 'C/No. / Marks', style: 3 },
      { col: 'C', value: 'Package Preset', style: 3 },
      { col: 'D', value: 'PL Description', style: 3 },
      { col: 'E', value: 'HS Code', style: 3 },
      { col: 'F', value: 'Cartons', style: 3 },
      { col: 'G', value: 'Unit N.W.(kg)', style: 3 },
      { col: 'H', value: 'Unit G.W.(kg)', style: 3 },
      { col: 'I', value: 'L(cm)', style: 3 },
      { col: 'J', value: 'W(cm)', style: 3 },
      { col: 'K', value: 'H(cm)', style: 3 },
      { col: 'L', value: 'Total N.W.', style: 3 },
      { col: 'M', value: 'Total G.W.', style: 3 },
      { col: 'N', value: 'CBM (m³)', style: 3 },
      { col: 'O', value: 'Vol Wt(kg)', style: 3 },
    ],
  });

  bundle.packing.slice(0, 10).forEach((p, idx) => {
    const r = 40 + idx;
    inputRows.push({
      rowNo: r,
      cells: [
        { col: 'A', num: idx + 1 },
        { col: 'B', value: p.cartonMarks },
        { col: 'C', value: p.presetName },
        { col: 'D', value: p.description },
        { col: 'E', value: p.hsCode },
        { col: 'F', num: p.cartons },
        { col: 'G', num: p.unitNetWeightKg, style: 4 },
        { col: 'H', num: p.unitGrossWeightKg, style: 4 },
        { col: 'I', num: p.lengthCm },
        { col: 'J', num: p.widthCm },
        { col: 'K', num: p.heightCm },
        { col: 'L', num: p.totalNetWeightKg, formula: `ROUND(F${r}*G${r},2)`, style: 4 },
        { col: 'M', num: p.totalGrossWeightKg, formula: `ROUND(F${r}*H${r},2)`, style: 4 },
        { col: 'N', num: p.cbm, formula: `ROUND(F${r}*I${r}*J${r}*K${r}/1000000,4)`, style: 4 },
        { col: 'O', num: p.airVolWeightKg, formula: `ROUND(F${r}*I${r}*J${r}*K${r}/5000,2)`, style: 4 },
      ],
    });
  });

  // Helper for Printable Sheets (Offer, PI, CI)
  function buildInvoiceSheetRows(docTitle: string, docNo: string, docDate: string, includeBank: boolean): {
    rows: { rowNo: number; cells: CellSpec[] }[];
    signRow: number;
  } {
    const rows: { rowNo: number; cells: CellSpec[] }[] = [
      { rowNo: 2, cells: [{ col: 'A', value: docTitle, style: 1 }] },
      {
        rowNo: 4,
        cells: [
          { col: 'A', value: 'Shipper / Exporter', style: 3 },
          { col: 'B', value: bundle.shipper.companyName },
          { col: 'E', value: 'Document No. / Date', style: 3 },
          { col: 'F', value: `${docNo}  /  ${docDate}` },
        ],
      },
      {
        rowNo: 5,
        cells: [
          { col: 'B', value: `${bundle.shipper.addressLine1} ${bundle.shipper.addressLine2}`.trim() },
          { col: 'E', value: 'Buyer P.O. Ref', style: 3 },
          { col: 'F', value: bundle.terms.buyerPoNo },
        ],
      },
      { rowNo: 6, cells: [{ col: 'B', value: bundle.shipper.telFax }] },
      {
        rowNo: 8,
        cells: [
          { col: 'A', value: 'Consignee / Buyer', style: 3 },
          { col: 'B', value: bundle.consignee.companyName },
          { col: 'E', value: 'Terms / Currency', style: 3 },
          { col: 'F', value: `${bundle.terms.deliveryTerm} (${bundle.terms.currency})` },
        ],
      },
      {
        rowNo: 9,
        cells: [
          { col: 'B', value: `${bundle.consignee.addressLine1} ${bundle.consignee.addressLine2}`.trim() },
          { col: 'E', value: 'Payment Term', style: 3 },
          { col: 'F', value: bundle.terms.paymentTerm },
        ],
      },
      {
        rowNo: 10,
        cells: [
          { col: 'B', value: bundle.consignee.telFax },
          { col: 'E', value: 'Loading -> Destination', style: 3 },
          { col: 'F', value: `${bundle.terms.portOfLoading} -> ${bundle.terms.finalDestination}` },
        ],
      },
      {
        rowNo: 11,
        cells: includeBank
          ? [
              { col: 'A', value: 'Remittance Bank', style: 3 },
              {
                col: 'B',
                value: `${bundle.bank.bankName} | SWIFT: ${bundle.bank.swiftCode} | A/C: ${bundle.bank.accountNo} | Beneficiary: ${bundle.bank.beneficiary}`,
              },
            ]
          : [
              { col: 'A', value: 'Packing Summary', style: 3 },
              {
                col: 'B',
                value: `${totals.totalCartons} CTN(S) | N.W. ${totals.totalNetWeightKg} kg | G.W. ${totals.totalGrossWeightKg} kg | ${totals.totalCbm} CBM`,
              },
            ],
      },
      {
        rowNo: 13,
        cells: [
          { col: 'A', value: 'No.', style: 3 },
          { col: 'B', value: 'Goods Description', style: 3 },
          { col: 'C', value: 'HS Code', style: 3 },
          { col: 'D', value: 'Unit', style: 3 },
          { col: 'E', value: 'Quantity', style: 3 },
          { col: 'F', value: `Unit Price (${bundle.terms.currency})`, style: 3 },
          { col: 'G', value: `Amount (${bundle.terms.currency})`, style: 3 },
        ],
      },
    ];

    let r = 14;
    for (const item of bundle.items) {
      rows.push({
        rowNo: r,
        cells: [
          { col: 'A', num: item.lineNo },
          { col: 'B', value: item.description },
          { col: 'C', value: item.hsCode },
          { col: 'D', value: item.unit },
          { col: 'E', num: item.quantity },
          { col: 'F', num: item.unitPrice, style: 4 },
          { col: 'G', num: item.amount, style: 4 },
        ],
      });
      r++;
    }
    const endLineRow = Math.max(14, r - 1);
    rows.push({
      rowNo: r + 1,
      cells: [
        { col: 'A', value: `TOTAL (${bundle.terms.currency})`, style: 2 },
        { col: 'E', num: roundTo(bundle.items.reduce((s, x) => s + x.quantity, 0), 4), formula: `SUM(E14:E${endLineRow})` },
        { col: 'G', num: totals.grandTotal, formula: `SUM(G14:G${endLineRow})`, style: 4 },
      ],
    });
    rows.push({ rowNo: r + 3, cells: [{ col: 'A', value: `Remarks: ${bundle.terms.remarks}` }] });
    const signRow = r + 5;
    rows.push({ rowNo: signRow, cells: [{ col: 'E', value: 'Signed by (Authorized Signature / Stamp)', style: 3 }] });
    rows.push({ rowNo: signRow + 4, cells: [{ col: 'E', value: bundle.shipper.signerName || '' }] });
    rows.push({ rowNo: signRow + 5, cells: [{ col: 'E', value: bundle.shipper.signerTitle || '' }] });

    return { rows, signRow };
  }

  // Sheet 5: Packing List
  const plRows: { rowNo: number; cells: CellSpec[] }[] = [
    { rowNo: 2, cells: [{ col: 'A', value: 'PACKING LIST', style: 1 }] },
    {
      rowNo: 4,
      cells: [
        { col: 'A', value: 'Shipper / Exporter', style: 3 },
        { col: 'B', value: bundle.shipper.companyName },
        { col: 'E', value: 'Invoice No. / Date', style: 3 },
        { col: 'F', value: `${bundle.terms.invoiceNo}  /  ${bundle.terms.invoiceDate}` },
      ],
    },
    {
      rowNo: 5,
      cells: [
        { col: 'B', value: `${bundle.shipper.addressLine1} ${bundle.shipper.addressLine2}`.trim() },
        { col: 'E', value: 'Consignee', style: 3 },
        { col: 'F', value: bundle.consignee.companyName },
      ],
    },
    {
      rowNo: 7,
      cells: [
        { col: 'A', value: 'Marks & C/No.', style: 3 },
        { col: 'B', value: 'Description of Goods & Dimensions', style: 3 },
        { col: 'C', value: 'HS Code', style: 3 },
        { col: 'D', value: 'Qty (CTNS)', style: 3 },
        { col: 'E', value: 'N-Weight (kg)', style: 3 },
        { col: 'F', value: 'G-Weight (kg)', style: 3 },
        { col: 'G', value: 'Meas. (CBM)', style: 3 },
      ],
    },
  ];
  let plRowNo = 8;
  for (const p of bundle.packing) {
    plRows.push({
      rowNo: plRowNo,
      cells: [
        { col: 'A', value: p.cartonMarks },
        { col: 'B', value: p.description },
        { col: 'C', value: p.hsCode },
        { col: 'D', num: p.cartons },
        { col: 'E', num: p.totalNetWeightKg, style: 4 },
        { col: 'F', num: p.totalGrossWeightKg, style: 4 },
        { col: 'G', num: p.cbm, style: 4 },
      ],
    });
    plRowNo++;
  }
  const plEnd = Math.max(8, plRowNo - 1);
  plRows.push({
    rowNo: plRowNo + 1,
    cells: [
      { col: 'A', value: 'TOTAL PACKING SUMMARY', style: 2 },
      { col: 'D', num: totals.totalCartons, formula: `SUM(D8:D${plEnd})` },
      { col: 'E', num: totals.totalNetWeightKg, formula: `SUM(E8:E${plEnd})`, style: 4 },
      { col: 'F', num: totals.totalGrossWeightKg, formula: `SUM(F8:F${plEnd})`, style: 4 },
      { col: 'G', num: totals.totalCbm, formula: `SUM(G8:G${plEnd})`, style: 4 },
    ],
  });
  const plSignRow = plRowNo + 3;
  plRows.push({ rowNo: plSignRow, cells: [{ col: 'E', value: 'Signed by (Authorized Signature / Stamp)', style: 3 }] });
  plRows.push({ rowNo: plSignRow + 4, cells: [{ col: 'E', value: bundle.shipper.signerName || '' }] });
  plRows.push({ rowNo: plSignRow + 5, cells: [{ col: 'E', value: bundle.shipper.signerTitle || '' }] });

  // Sheet 6: Shipping Summary
  const summaryRows: { rowNo: number; cells: CellSpec[] }[] = [
    { rowNo: 2, cells: [{ col: 'B', value: '06_SHIPPING_SUMMARY — 선적 요약 · 운임 분석 · 문서 정합성 대시보드', style: 1 }] },
    { rowNo: 5, cells: [{ col: 'B', value: '수출자 (Shipper)', style: 3 }, { col: 'C', value: bundle.shipper.companyName }, { col: 'E', value: '[CHECK 1] PI = CI Total', style: 3 }, { col: 'F', value: totals.check1PiEqualsCi }] },
    { rowNo: 6, cells: [{ col: 'B', value: '수입자 (Consignee)', style: 3 }, { col: 'C', value: bundle.consignee.companyName }, { col: 'E', value: '[CHECK 2] N.W. <= G.W.', style: 3 }, { col: 'F', value: totals.check2NetLeGross }] },
    { rowNo: 7, cells: [{ col: 'B', value: 'CI / PL 문서번호', style: 3 }, { col: 'C', value: bundle.terms.invoiceNo }, { col: 'E', value: '[CHECK 3] Goods HS Code', style: 3 }, { col: 'F', value: totals.check3GoodsHsCode }] },
    { rowNo: 8, cells: [{ col: 'B', value: '상품 공급가액 (Goods)', style: 3 }, { col: 'C', num: totals.goodsSubtotal, style: 4 }] },
    { rowNo: 9, cells: [{ col: 'B', value: '운송·부대비용 (Shipping)', style: 3 }, { col: 'C', num: totals.shippingAndOtherTotal, style: 4 }] },
    { rowNo: 10, cells: [{ col: 'B', value: '총 청구금액 (Grand Total)', style: 3 }, { col: 'C', num: totals.grandTotal, style: 4 }] },
    { rowNo: 11, cells: [{ col: 'B', value: '운임 비중 (Freight Ratio)', style: 3 }, { col: 'C', num: totals.freightShareRatio, style: 4 }] },
  ];

  const offerBuilt = buildInvoiceSheetRows('OFFER SHEET', bundle.terms.offerNo, bundle.terms.offerDate, true);
  const piBuilt = buildInvoiceSheetRows('PROFORMA INVOICE', bundle.terms.proformaNo, bundle.terms.proformaDate, true);
  const ciBuilt = buildInvoiceSheetRows('COMMERCIAL INVOICE', bundle.terms.invoiceNo, bundle.terms.invoiceDate, false);

  zip.file('xl/worksheets/sheet1.xml', buildSheetXml({ rows: masterRows, colWidths: [6, 28, 24, 34, 34, 24, 22, 20, 18] }));
  zip.file('xl/worksheets/sheet2.xml', buildSheetXml({ rows: inputRows, colWidths: [18, 12, 28, 16, 10, 14, 14, 24, 14, 22, 24, 12, 12, 16, 14], landscape: true }));
  zip.file('xl/worksheets/sheet3.xml', buildSheetXml({ rows: offerBuilt.rows, colWidths: [14, 34, 16, 10, 14, 18, 18], hasDrawing: hasAnyImage }));
  zip.file('xl/worksheets/sheet4.xml', buildSheetXml({ rows: piBuilt.rows, colWidths: [14, 34, 16, 10, 14, 18, 18], hasDrawing: hasAnyImage }));
  zip.file('xl/worksheets/sheet5.xml', buildSheetXml({ rows: ciBuilt.rows, colWidths: [14, 34, 16, 10, 14, 18, 18], hasDrawing: hasAnyImage }));
  zip.file('xl/worksheets/sheet6.xml', buildSheetXml({ rows: plRows, colWidths: [14, 36, 16, 12, 14, 14, 14], hasDrawing: hasAnyImage }));
  zip.file('xl/worksheets/sheet7.xml', buildSheetXml({ rows: summaryRows, colWidths: [6, 26, 26, 8, 26, 16], landscape: true }));

  if (hasSeal && branding?.sealImageBase64) {
    zip.file(`xl/media/image1.${sealExt}`, Buffer.from(branding.sealImageBase64, 'base64'));
  }
  if (hasSignature && branding?.signatureImageBase64) {
    zip.file(`xl/media/image2.${sigExt}`, Buffer.from(branding.signatureImageBase64, 'base64'));
  }

  if (hasAnyImage) {
    const signRows = [offerBuilt.signRow, piBuilt.signRow, ciBuilt.signRow, plSignRow];
    signRows.forEach((anchorRow, idx) => {
      const dNum = idx + 1;
      const sNum = idx + 3;
      zip.file(
        `xl/drawings/drawing${dNum}.xml`,
        buildSignatureDrawingXml({ hasSeal, hasSignature, anchorRow }),
      );
      const relEntries: string[] = [];
      if (hasSeal) {
        relEntries.push(
          `<Relationship Id="rIdSeal" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.${sealExt}"/>`,
        );
      }
      if (hasSignature) {
        relEntries.push(
          `<Relationship Id="rIdSig" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image2.${sigExt}"/>`,
        );
      }
      zip.file(
        `xl/drawings/_rels/drawing${dNum}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relEntries.join('')}</Relationships>`,
      );
      zip.file(
        `xl/worksheets/_rels/sheet${sNum}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${dNum}.xml"/></Relationships>`,
      );
    });
  }

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
  <fonts count="4">
    <font><sz val="10"/><name val="Malgun Gothic"/></font>
    <font><b/><sz val="14"/><color rgb="FF4F1D45"/><name val="Malgun Gothic"/></font>
    <font><b/><sz val="11"/><color rgb="FF8F357C"/><name val="Malgun Gothic"/></font>
    <font><b/><sz val="10"/><color rgb="FF1F2326"/><name val="Malgun Gothic"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEEEFA"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`,
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="00_MASTER_DB" sheetId="1" r:id="rId1"/>
    <sheet name="01_DATA_INPUT" sheetId="2" r:id="rId2"/>
    <sheet name="02_OFFER_SHEET" sheetId="3" r:id="rId3"/>
    <sheet name="03_PROFORMA_INVOICE" sheetId="4" r:id="rId4"/>
    <sheet name="04_COMMERCIAL_INVOICE" sheetId="5" r:id="rId5"/>
    <sheet name="05_PACKING_LIST" sheetId="6" r:id="rId6"/>
    <sheet name="06_SHIPPING_SUMMARY" sheetId="7" r:id="rId7"/>
  </sheets>
  <calcPr fullCalcOnLoad="1"/>
</workbook>`,
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet5.xml"/>
  <Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet6.xml"/>
  <Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet7.xml"/>
  <Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );

  const drawingOverrides = hasAnyImage
    ? [1, 2, 3, 4]
        .map(
          n =>
            `<Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`,
        )
        .join('')
    : '';

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${[1, 2, 3, 4, 5, 6, 7]
    .map(
      n =>
        `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('')}
  ${drawingOverrides}
</Types>`,
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
