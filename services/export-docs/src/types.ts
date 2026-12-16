export type HsCategory =
  | 'ALL'
  | 'COSMETICS'
  | 'FOOTWEAR_APPAREL'
  | 'AUDIO_CONSUMER_TECH'
  | 'ELECTRONIC_PARTS_IT'
  | 'HOME_APPLIANCES'
  | 'MEDICAL_AESTHETIC'
  | 'CONSTRUCTION_MACHINERY';

export interface HsEntry {
  hsCode: string; // 10-digit HSK formatted XXXX.XX.XXXX
  hs6: string; // 6-digit WCO international subheading
  chapter: string; // 2-digit chapter
  heading: string; // 4-digit heading
  category: Exclude<HsCategory, 'ALL'>;
  nameKo: string;
  nameEn: string;
  defaultUnit: string;
  keywords: string[];
  checkPoint: string;
}

export interface HsSuggestion extends HsEntry {
  score: number;
  confidence: 'HIGH' | 'MEDIUM' | 'REVIEW';
  matchedTerms: string[];
  clipUrl: string;
  source: 'LOCAL_HSK_CATALOG' | 'CUSTOMS_OPEN_API' | 'GEMINI_AI_ASSIST';
  reasoning?: string;
}

export interface ErpInventoryItemInput {
  id: string;
  code: string;
  name: string;
  specification?: string;
  unit?: string;
  salePrice?: number;
  group?: string;
  itemType?: string;
}

export interface ErpPartnerSummary {
  id: string;
  code: string;
  name: string;
  type: string;
  country: string;
  registrationNumber?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  address?: string;
}

export interface ErpHsMapping {
  companyId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  hsCode: string;
  exportDescriptionEn: string;
  defaultUnit: string;
  defaultUnitPriceUsd: number;
  pcsPerBox?: number;
  unitNetWeightKg?: number;
  unitGrossWeightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  updatedAt: string;
}

export interface PartyInfo {
  companyName: string;
  addressLine1: string;
  addressLine2: string;
  telFax: string;
  signerName?: string;
  signerTitle?: string;
  taxId?: string;
  destination?: string;
  contactAttn?: string;
}

export interface BankInfo {
  bankName: string;
  bankAddress: string;
  swiftCode: string;
  accountNo: string;
  beneficiary: string;
}

export interface TradeTerms {
  offerNo: string;
  offerDate: string;
  proformaNo: string;
  proformaDate: string;
  invoiceNo: string;
  invoiceDate: string;
  notifyParty: string;
  lcNoAndDate: string;
  lcIssuingBank: string;
  buyerPoNo: string;
  currency: string;
  deliveryTerm: string;
  paymentTerm: string;
  portOfLoading: string;
  finalDestination: string;
  departureDate: string;
  carrier: string;
  countryOfOrigin: string;
  shipmentLeadTime: string;
  offerValidity: string;
  packingSpec: string;
  inspectionTerm: string;
  remarks: string;
}

export type LineItemType = 'Goods' | 'Shipping' | 'Other';

export interface ExportLineItem {
  lineNo: number;
  itemType: LineItemType;
  description: string;
  hsCode: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  shippingMarks: string;
  notes: string;
  erpItemId?: string;
}

export interface PackingLine {
  lineNo: number;
  cartonMarks: string;
  presetName: string;
  description: string;
  hsCode: string;
  cartons: number;
  unitNetWeightKg: number;
  unitGrossWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  totalNetWeightKg: number;
  totalGrossWeightKg: number;
  cbm: number;
  airVolWeightKg: number;
}

export interface ExportSavedDefaults {
  shipper?: Partial<PartyInfo>;
  bank?: Partial<BankInfo>;
  terms?: Partial<
    Pick<
      TradeTerms,
      | 'countryOfOrigin'
      | 'deliveryTerm'
      | 'paymentTerm'
      | 'portOfLoading'
      | 'departureDate'
      | 'carrier'
      | 'currency'
      | 'remarks'
    >
  >;
}

export interface CompanyBranding {
  companyId: string;
  sealImageBase64?: string;
  sealMimeType?: 'image/png' | 'image/jpeg';
  sealWidthMm: number;
  sealHeightMm: number;
  signatureImageBase64?: string;
  signatureMimeType?: 'image/png' | 'image/jpeg';
  signatureWidthMm: number;
  signatureHeightMm: number;
  inheritedOfficialSeal?: boolean;
  savedDefaults?: ExportSavedDefaults;
  updatedAt: string;
}

export interface ExportTotalsAndChecks {
  goodsSubtotal: number;
  shippingAndOtherTotal: number;
  grandTotal: number;
  totalGoodsQty: number;
  totalCartons: number;
  totalNetWeightKg: number;
  totalGrossWeightKg: number;
  totalCbm: number;
  totalAirVolWeightKg: number;
  chargeableWeightKg: number;
  freightShareRatio: number;
  check1PiEqualsCi: 'PASS' | 'CHECK';
  check2NetLeGross: 'PASS' | 'CHECK';
  check3GoodsHsCode: 'PASS' | 'MISSING HS';
  missingHsDescriptions: string[];
}

export interface ExportBundle {
  companyId: string;
  shipper: PartyInfo;
  consignee: PartyInfo;
  bank: BankInfo;
  terms: TradeTerms;
  items: ExportLineItem[];
  packing: PackingLine[];
}

export interface ExportDraftSummary {
  id: string;
  companyId: string;
  title: string;
  invoiceNo: string;
  invoiceDate: string;
  consigneeName: string;
  currency: string;
  grandTotal: number;
  itemCount: number;
  checkStatus: 'PASS' | 'CHECK_REQUIRED';
  creatorId: string;
  creatorName: string;
  updatedAt: string;
  createdAt: string;
}

export interface ExportDraftRecord extends ExportDraftSummary {
  bundle: ExportBundle;
}

export type ExportDocType = 'OFFER' | 'PI' | 'CI' | 'PL' | 'ALL';
