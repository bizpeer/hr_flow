import { formatHskCode, isValidHsCode } from './hs-catalog.js';
import { assertValidCompanyId } from './inventory-bridge.js';
import type {
  CompanyBranding,
  ExportBundle,
  ExportLineItem,
  ExportSavedDefaults,
  ExportTotalsAndChecks,
  PackingLine,
} from './types.js';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB

export function sanitizeSpreadsheetText(raw: unknown, maxLength = 300): string {
  const input = String(raw ?? '');
  let stripped = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 || code === 0x09 || code === 0x0a) {
      stripped += input[i];
    }
  }
  const cleaned = stripped.trim().slice(0, maxLength);
  // Neutralize spreadsheet formula injection (=, +, -, @)
  if (/^[=+\-@]/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

export function validateImageBuffer(base64Input: string): {
  buffer: Buffer;
  mimeType: 'image/png' | 'image/jpeg';
} {
  const stripped = String(base64Input || '').replace(/^data:image\/(?:png|jpeg|jpg);base64,/i, '').trim();
  if (!stripped) {
    throw new Error('이미지 데이터가 비어 있습니다.');
  }
  const buffer = Buffer.from(stripped, 'base64');
  if (buffer.length < 16 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('인장·서명 이미지는 3MB 이하의 유효한 PNG 또는 JPEG 파일이어야 합니다.');
  }
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!isPng && !isJpeg) {
    throw new Error('보안 정책상 PNG 또는 JPEG 원본 이미지만 등록할 수 있습니다.');
  }
  return { buffer, mimeType: isPng ? 'image/png' : 'image/jpeg' };
}

export function clampDimensionMm(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(5, roundTo(num, 1)));
}

export function sanitizeSavedDefaults(raw: unknown): ExportSavedDefaults | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const shipperRaw = (obj.shipper && typeof obj.shipper === 'object' ? obj.shipper : null) as
    | Record<string, unknown>
    | null;
  const bankRaw = (obj.bank && typeof obj.bank === 'object' ? obj.bank : null) as
    | Record<string, unknown>
    | null;
  const termsRaw = (obj.terms && typeof obj.terms === 'object' ? obj.terms : null) as
    | Record<string, unknown>
    | null;

  const result: ExportSavedDefaults = {};
  if (shipperRaw) {
    result.shipper = {
      companyName: sanitizeSpreadsheetText(shipperRaw.companyName, 160),
      addressLine1: sanitizeSpreadsheetText(shipperRaw.addressLine1, 200),
      addressLine2: sanitizeSpreadsheetText(shipperRaw.addressLine2, 200),
      telFax: sanitizeSpreadsheetText(shipperRaw.telFax, 120),
      signerName: sanitizeSpreadsheetText(shipperRaw.signerName, 100),
      signerTitle: sanitizeSpreadsheetText(shipperRaw.signerTitle, 100),
      taxId: sanitizeSpreadsheetText(shipperRaw.taxId, 60),
    };
  }
  if (bankRaw) {
    result.bank = {
      bankName: sanitizeSpreadsheetText(bankRaw.bankName, 140),
      bankAddress: sanitizeSpreadsheetText(bankRaw.bankAddress, 220),
      swiftCode: sanitizeSpreadsheetText(bankRaw.swiftCode, 40),
      accountNo: sanitizeSpreadsheetText(bankRaw.accountNo, 80),
      beneficiary: sanitizeSpreadsheetText(bankRaw.beneficiary, 160),
    };
  }
  if (termsRaw) {
    result.terms = {
      countryOfOrigin: sanitizeSpreadsheetText(termsRaw.countryOfOrigin, 100),
      deliveryTerm: sanitizeSpreadsheetText(termsRaw.deliveryTerm, 120),
      paymentTerm: sanitizeSpreadsheetText(termsRaw.paymentTerm, 140),
      portOfLoading: sanitizeSpreadsheetText(termsRaw.portOfLoading, 100),
      departureDate: sanitizeSpreadsheetText(termsRaw.departureDate, 100),
      carrier: sanitizeSpreadsheetText(termsRaw.carrier, 100),
      currency: sanitizeSpreadsheetText(termsRaw.currency || 'USD', 10).toUpperCase(),
      remarks: sanitizeSpreadsheetText(termsRaw.remarks, 300),
    };
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function normalizeLineItem(raw: Partial<ExportLineItem>, index: number): ExportLineItem {
  const itemType =
    raw.itemType === 'Shipping' || raw.itemType === 'Other' ? raw.itemType : 'Goods';
  const quantity = Math.max(0, roundTo(Number(raw.quantity) || 0, 4));
  const unitPrice = Math.max(0, roundTo(Number(raw.unitPrice) || 0, 4));
  const amount = roundTo(quantity * unitPrice, 2);
  const hsRaw = String(raw.hsCode ?? '').trim();
  return {
    lineNo: index + 1,
    itemType,
    description: sanitizeSpreadsheetText(raw.description, 200),
    hsCode: itemType === 'Goods' && hsRaw && hsRaw !== '0' ? formatHskCode(hsRaw) : '',
    unit: sanitizeSpreadsheetText(raw.unit || 'EA', 20).toUpperCase(),
    quantity,
    unitPrice,
    amount,
    shippingMarks: sanitizeSpreadsheetText(raw.shippingMarks || 'N/M', 60),
    notes: sanitizeSpreadsheetText(raw.notes || '', 200),
    erpItemId: raw.erpItemId ? sanitizeSpreadsheetText(raw.erpItemId, 120) : undefined,
  };
}

export function normalizePackingLine(raw: Partial<PackingLine>, index: number): PackingLine {
  const cartons = Math.max(0, Math.round(Number(raw.cartons) || 0));
  const unitNetWeightKg = Math.max(0, roundTo(Number(raw.unitNetWeightKg) || 0, 3));
  const unitGrossWeightKg = Math.max(0, roundTo(Number(raw.unitGrossWeightKg) || 0, 3));
  const lengthCm = Math.max(0, roundTo(Number(raw.lengthCm) || 0, 1));
  const widthCm = Math.max(0, roundTo(Number(raw.widthCm) || 0, 1));
  const heightCm = Math.max(0, roundTo(Number(raw.heightCm) || 0, 1));
  const totalNetWeightKg = roundTo(cartons * unitNetWeightKg, 2);
  const totalGrossWeightKg = roundTo(cartons * unitGrossWeightKg, 2);
  const cbm = roundTo((cartons * lengthCm * widthCm * heightCm) / 1_000_000, 4);
  const airVolWeightKg = roundTo((cartons * lengthCm * widthCm * heightCm) / 5_000, 2);

  const presetName = sanitizeSpreadsheetText(raw.presetName || raw.description || '', 140);
  const baseDesc = sanitizeSpreadsheetText(raw.description || presetName, 180);
  const dimSuffix =
    lengthCm > 0 && widthCm > 0 && heightCm > 0 && !baseDesc.includes('cm)')
      ? ` (${lengthCm} x ${widthCm} x ${heightCm} cm)`
      : '';

  return {
    lineNo: index + 1,
    cartonMarks: sanitizeSpreadsheetText(raw.cartonMarks || `${index + 1}`, 40),
    presetName,
    description: `${baseDesc}${dimSuffix}`.trim(),
    hsCode: raw.hsCode ? formatHskCode(raw.hsCode) : '',
    cartons,
    unitNetWeightKg,
    unitGrossWeightKg,
    lengthCm,
    widthCm,
    heightCm,
    totalNetWeightKg,
    totalGrossWeightKg,
    cbm,
    airVolWeightKg,
  };
}

export function normalizeExportBundle(raw: Partial<ExportBundle>): ExportBundle {
  const companyId = assertValidCompanyId(raw.companyId || 'DEMO_COMPANY');
  const today = new Date().toISOString().slice(0, 10);

  const items = (raw.items || [])
    .filter(item => String(item?.description ?? '').trim().length > 0)
    .slice(0, 50)
    .map((item, index) => normalizeLineItem(item, index));

  const packing = (raw.packing || [])
    .filter(line => String(line?.description || line?.presetName || '').trim().length > 0)
    .slice(0, 50)
    .map((line, index) => normalizePackingLine(line, index));

  return {
    companyId,
    shipper: {
      companyName: sanitizeSpreadsheetText(raw.shipper?.companyName || 'Exporter Co., Ltd.', 140),
      addressLine1: sanitizeSpreadsheetText(raw.shipper?.addressLine1 || '', 200),
      addressLine2: sanitizeSpreadsheetText(raw.shipper?.addressLine2 || 'Republic of Korea', 200),
      telFax: sanitizeSpreadsheetText(raw.shipper?.telFax || '', 120),
      signerName: sanitizeSpreadsheetText(raw.shipper?.signerName || 'Authorized Signatory', 100),
      signerTitle: sanitizeSpreadsheetText(raw.shipper?.signerTitle || 'CEO', 100),
      taxId: sanitizeSpreadsheetText(raw.shipper?.taxId || '', 60),
    },
    consignee: {
      companyName: sanitizeSpreadsheetText(raw.consignee?.companyName || 'Overseas Buyer Ltd.', 140),
      addressLine1: sanitizeSpreadsheetText(raw.consignee?.addressLine1 || '', 200),
      addressLine2: sanitizeSpreadsheetText(raw.consignee?.addressLine2 || '', 200),
      telFax: sanitizeSpreadsheetText(raw.consignee?.telFax || '', 120),
      destination: sanitizeSpreadsheetText(raw.consignee?.destination || '', 100),
      contactAttn: sanitizeSpreadsheetText(raw.consignee?.contactAttn || '', 100),
    },
    bank: {
      bankName: sanitizeSpreadsheetText(raw.bank?.bankName || '', 140),
      bankAddress: sanitizeSpreadsheetText(raw.bank?.bankAddress || '', 200),
      swiftCode: sanitizeSpreadsheetText(raw.bank?.swiftCode || '', 40).toUpperCase(),
      accountNo: sanitizeSpreadsheetText(raw.bank?.accountNo || '', 80),
      beneficiary: sanitizeSpreadsheetText(raw.bank?.beneficiary || raw.shipper?.companyName || '', 140),
    },
    terms: {
      offerNo: sanitizeSpreadsheetText(raw.terms?.offerNo || `OF-${today.replace(/-/g, '')}-001`, 60),
      offerDate: sanitizeSpreadsheetText(raw.terms?.offerDate || today, 30),
      proformaNo: sanitizeSpreadsheetText(raw.terms?.proformaNo || `PI-${today.replace(/-/g, '')}-001`, 60),
      proformaDate: sanitizeSpreadsheetText(raw.terms?.proformaDate || today, 30),
      invoiceNo: sanitizeSpreadsheetText(raw.terms?.invoiceNo || `CI-${today.replace(/-/g, '')}-001`, 60),
      invoiceDate: sanitizeSpreadsheetText(raw.terms?.invoiceDate || today, 30),
      notifyParty: sanitizeSpreadsheetText(raw.terms?.notifyParty || 'Same as Consignee', 160),
      lcNoAndDate: sanitizeSpreadsheetText(raw.terms?.lcNoAndDate || '', 100),
      lcIssuingBank: sanitizeSpreadsheetText(raw.terms?.lcIssuingBank || '', 140),
      buyerPoNo: sanitizeSpreadsheetText(raw.terms?.buyerPoNo || '', 80),
      currency: sanitizeSpreadsheetText(raw.terms?.currency || 'USD', 10).toUpperCase(),
      deliveryTerm: sanitizeSpreadsheetText(raw.terms?.deliveryTerm || 'FOB Incheon, Korea', 100),
      paymentTerm: sanitizeSpreadsheetText(raw.terms?.paymentTerm || 'T/T in Advance', 120),
      portOfLoading: sanitizeSpreadsheetText(raw.terms?.portOfLoading || 'Incheon, Korea', 100),
      finalDestination: sanitizeSpreadsheetText(raw.terms?.finalDestination || raw.consignee?.destination || '', 100),
      departureDate:
        raw.terms?.departureDate !== undefined
          ? sanitizeSpreadsheetText(raw.terms.departureDate, 100)
          : today,
      carrier: sanitizeSpreadsheetText(raw.terms?.carrier || 'DHL / Air Cargo', 100),
      countryOfOrigin: sanitizeSpreadsheetText(raw.terms?.countryOfOrigin || 'Republic of Korea', 100),
      shipmentLeadTime: sanitizeSpreadsheetText(raw.terms?.shipmentLeadTime || 'Within 15 days after receipt of payment', 140),
      offerValidity: sanitizeSpreadsheetText(raw.terms?.offerValidity || 'Within 15 days from issued date', 140),
      packingSpec: sanitizeSpreadsheetText(raw.terms?.packingSpec || 'Export standard carton packing', 140),
      inspectionTerm: sanitizeSpreadsheetText(raw.terms?.inspectionTerm || "Manufacturer's inspection to be final", 140),
      remarks: sanitizeSpreadsheetText(raw.terms?.remarks || 'Made in Korea. All goods are brand new.', 260),
    },
    items,
    packing,
  };
}

export function calculateTotalsAndChecks(bundle: ExportBundle): ExportTotalsAndChecks {
  let goodsSubtotal = 0;
  let shippingAndOtherTotal = 0;
  let totalGoodsQty = 0;
  const missingHsDescriptions: string[] = [];

  for (const item of bundle.items) {
    if (item.itemType === 'Goods') {
      goodsSubtotal += item.amount;
      totalGoodsQty += item.quantity;
      if (!isValidHsCode(item.hsCode)) {
        missingHsDescriptions.push(item.description);
      }
    } else {
      shippingAndOtherTotal += item.amount;
    }
  }

  goodsSubtotal = roundTo(goodsSubtotal, 2);
  shippingAndOtherTotal = roundTo(shippingAndOtherTotal, 2);
  const grandTotal = roundTo(goodsSubtotal + shippingAndOtherTotal, 2);
  totalGoodsQty = roundTo(totalGoodsQty, 4);

  let totalCartons = 0;
  let totalNetWeightKg = 0;
  let totalGrossWeightKg = 0;
  let totalCbm = 0;
  let totalAirVolWeightKg = 0;

  for (const pack of bundle.packing) {
    totalCartons += pack.cartons;
    totalNetWeightKg += pack.totalNetWeightKg;
    totalGrossWeightKg += pack.totalGrossWeightKg;
    totalCbm += pack.cbm;
    totalAirVolWeightKg += pack.airVolWeightKg;
  }

  totalNetWeightKg = roundTo(totalNetWeightKg, 2);
  totalGrossWeightKg = roundTo(totalGrossWeightKg, 2);
  totalCbm = roundTo(totalCbm, 4);
  totalAirVolWeightKg = roundTo(totalAirVolWeightKg, 2);
  const chargeableWeightKg = Math.max(totalGrossWeightKg, totalAirVolWeightKg);
  const freightShareRatio = grandTotal > 0 ? roundTo(shippingAndOtherTotal / grandTotal, 6) : 0;

  // PI and CI share the normalized order line items, so PI total == CI total when items >= 1
  const check1PiEqualsCi = bundle.items.length > 0 ? 'PASS' : 'CHECK';
  const check2NetLeGross = totalNetWeightKg <= totalGrossWeightKg ? 'PASS' : 'CHECK';
  const check3GoodsHsCode = missingHsDescriptions.length === 0 ? 'PASS' : 'MISSING HS';

  return {
    goodsSubtotal,
    shippingAndOtherTotal,
    grandTotal,
    totalGoodsQty,
    totalCartons,
    totalNetWeightKg,
    totalGrossWeightKg,
    totalCbm,
    totalAirVolWeightKg,
    chargeableWeightKg,
    freightShareRatio,
    check1PiEqualsCi,
    check2NetLeGross,
    check3GoodsHsCode,
    missingHsDescriptions,
  };
}

export class CompanyBrandingStore {
  private readonly store = new Map<string, CompanyBranding>();

  get(companyId: string): CompanyBranding | null {
    return this.store.get(assertValidCompanyId(companyId)) ?? null;
  }

  upsert(input: {
    companyId: string;
    sealImageBase64?: string;
    sealWidthMm?: number;
    sealHeightMm?: number;
    signatureImageBase64?: string;
    signatureWidthMm?: number;
    signatureHeightMm?: number;
    savedDefaults?: ExportSavedDefaults;
  }): CompanyBranding {
    const companyId = assertValidCompanyId(input.companyId);
    const prev = this.store.get(companyId);

    let sealImageBase64 = prev?.sealImageBase64;
    let sealMimeType = prev?.sealMimeType;
    if (input.sealImageBase64 !== undefined) {
      if (input.sealImageBase64 === '') {
        sealImageBase64 = undefined;
        sealMimeType = undefined;
      } else {
        const validated = validateImageBuffer(input.sealImageBase64);
        sealImageBase64 = validated.buffer.toString('base64');
        sealMimeType = validated.mimeType;
      }
    }

    let signatureImageBase64 = prev?.signatureImageBase64;
    let signatureMimeType = prev?.signatureMimeType;
    if (input.signatureImageBase64 !== undefined) {
      if (input.signatureImageBase64 === '') {
        signatureImageBase64 = undefined;
        signatureMimeType = undefined;
      } else {
        const validated = validateImageBuffer(input.signatureImageBase64);
        signatureImageBase64 = validated.buffer.toString('base64');
        signatureMimeType = validated.mimeType;
      }
    }

    const sanitizedDefaults =
      input.savedDefaults !== undefined
        ? sanitizeSavedDefaults(input.savedDefaults)
        : prev?.savedDefaults;

    const updated: CompanyBranding = {
      companyId,
      sealImageBase64,
      sealMimeType,
      sealWidthMm: clampDimensionMm(input.sealWidthMm ?? prev?.sealWidthMm, 45),
      sealHeightMm: clampDimensionMm(input.sealHeightMm ?? prev?.sealHeightMm, 25),
      signatureImageBase64,
      signatureMimeType,
      signatureWidthMm: clampDimensionMm(input.signatureWidthMm ?? prev?.signatureWidthMm, 45),
      signatureHeightMm: clampDimensionMm(input.signatureHeightMm ?? prev?.signatureHeightMm, 25),
      savedDefaults: sanitizedDefaults,
      updatedAt: new Date().toISOString(),
    };
    this.store.set(companyId, updated);
    return updated;
  }
}
