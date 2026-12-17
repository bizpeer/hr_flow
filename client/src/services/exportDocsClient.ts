import { auth } from '../firebase';
import { useAuthStore } from '../store/authStore';

export interface ExportHsSuggestion {
  hsCode: string;
  hs6: string;
  chapter: string;
  heading: string;
  category: string;
  nameKo: string;
  nameEn: string;
  defaultUnit: string;
  checkPoint: string;
  reasoning?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'REVIEW';
  clipUrl: string;
  source: 'LOCAL_HSK_CATALOG' | 'CUSTOMS_OPEN_API' | 'GEMINI_AI_ASSIST';
}

export interface ExportErpItemEntry {
  item: {
    id: string;
    code: string;
    name: string;
    specification?: string;
    unit?: string;
    salePrice?: number;
    group?: string;
  };
  savedMapping: {
    hsCode: string;
    exportDescriptionEn: string;
    defaultUnit: string;
    defaultUnitPriceUsd: number;
  } | null;
  recommendedHsCode: string;
  recommendedUnit: string;
  confidence: 'CONFIRMED' | 'HIGH' | 'MEDIUM' | 'REVIEW';
}

export interface ExportErpPartner {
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

export interface ExportLineItem {
  lineNo?: number;
  itemType: 'Goods' | 'Shipping' | 'Other';
  description: string;
  hsCode: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount?: number;
  shippingMarks: string;
  notes: string;
  erpItemId?: string;
}

export interface ExportPackingLine {
  lineNo?: number;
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
  totalNetWeightKg?: number;
  totalGrossWeightKg?: number;
  cbm?: number;
  airVolWeightKg?: number;
}

export interface ExportBundle {
  companyId: string;
  shipper: {
    companyName: string;
    addressLine1: string;
    addressLine2: string;
    telFax: string;
    signerName?: string;
    signerTitle?: string;
    taxId?: string;
  };
  consignee: {
    companyName: string;
    addressLine1: string;
    addressLine2: string;
    telFax: string;
    destination?: string;
    contactAttn?: string;
  };
  bank: {
    bankName: string;
    bankAddress: string;
    swiftCode: string;
    accountNo: string;
    beneficiary: string;
  };
  terms: {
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
  };
  items: ExportLineItem[];
  packing: ExportPackingLine[];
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
  creatorName: string;
  updatedAt: string;
}

export type ExportDocType = 'OFFER' | 'PI' | 'CI' | 'PL' | 'ALL';

const DEFAULT_EXPORT_SERVICE_URL =
  'https://asia-northeast3-weberp-8f25f.cloudfunctions.net/exportDocs';

function serviceBaseUrl(): string {
  const configured = String(import.meta.env.VITE_EXPORT_DOCS_URL || '').trim();
  return (configured || DEFAULT_EXPORT_SERVICE_URL).replace(/\/+$/, '');
}

async function authHeaders(companyId: string): Promise<Record<string, string>> {
  const current = auth.currentUser;
  const activeProfile = useAuthStore.getState().userData;
  if (!current || !activeProfile || activeProfile.companyId !== companyId) {
    throw new Error('로그인 세션과 소속 회사를 다시 확인해 주세요.');
  }
  const idToken = await current.getIdToken();
  return {
    Authorization: `Bearer ${idToken}`,
    'X-Company-Id': companyId,
    'Content-Type': 'application/json',
  };
}

async function callJson<T>(
  companyId: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = await authHeaders(companyId);
  const res = await fetch(`${serviceBaseUrl()}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `수출서류 서비스 요청 실패 (HTTP ${res.status})`);
  }
  return data;
}

export interface ExportSavedDefaults {
  shipper?: Partial<ExportBundle['shipper']>;
  bank?: Partial<ExportBundle['bank']>;
  terms?: Partial<
    Pick<
      ExportBundle['terms'],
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

export interface ExportBrandingMeta {
  hasSeal: boolean;
  hasSignature: boolean;
  inheritedOfficialSeal: boolean;
  sealWidthMm: number;
  sealHeightMm: number;
  signatureWidthMm: number;
  signatureHeightMm: number;
  signatureDataUrl?: string;
  savedDefaults?: ExportSavedDefaults | null;
}

export const exportDocsApi = {
  searchHs(companyId: string, query: string, category = 'ALL', ai = false) {
    const params = new URLSearchParams({
      q: query,
      category,
      limit: '8',
      ai: ai ? '1' : '0',
    });
    return callJson<{ results: ExportHsSuggestion[]; aiAssisted: boolean }>(
      companyId,
      `/api/hs/search?${params}`,
      { method: 'GET' },
    );
  },

  recommendHsAi(
    companyId: string,
    payload: { query: string; specification?: string; material?: string; usage?: string },
  ) {
    return callJson<{
      aiEnabled: boolean;
      model: string;
      results: ExportHsSuggestion[];
    }>(companyId, '/api/hs/ai-recommend', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  loadErpBootstrap(companyId: string) {
    return callJson<{
      companyProfile: {
        companyNameKo: string;
        companyNameEn: string;
        address: string;
        addressEn: string;
        representative: string;
        representativeEn: string;
        phone: string;
        email: string;
        registrationNumber: string;
        bankDetails: string;
        hasOfficialSeal: boolean;
      };
      items: ExportErpItemEntry[];
      partners: ExportErpPartner[];
    }>(companyId, `/api/companies/${encodeURIComponent(companyId)}/erp-bootstrap`, {
      method: 'GET',
    });
  },

  saveErpHsMapping(
    companyId: string,
    mapping: {
      itemId: string;
      itemCode: string;
      itemName: string;
      hsCode: string;
      exportDescriptionEn: string;
      defaultUnit: string;
      defaultUnitPriceUsd: number;
    },
  ) {
    return callJson<{ ok: boolean }>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/erp-mappings`,
      {
        method: 'PUT',
        body: JSON.stringify(mapping),
      },
    );
  },

  getBranding(companyId: string) {
    return callJson<ExportBrandingMeta>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/branding`,
      { method: 'GET' },
    );
  },

  saveBranding(
    companyId: string,
    payload: {
      sealImageBase64?: string;
      sealWidthMm?: number;
      sealHeightMm?: number;
      signatureImageBase64?: string;
      signatureWidthMm?: number;
      signatureHeightMm?: number;
      savedDefaults?: ExportSavedDefaults;
    },
  ) {
    return callJson<ExportBrandingMeta>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/branding`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
  },

  listDrafts(companyId: string) {
    return callJson<{ drafts: ExportDraftSummary[] }>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/drafts`,
      { method: 'GET' },
    );
  },

  getDraft(companyId: string, draftId: string) {
    return callJson<{ draft: { id: string; title: string; bundle: ExportBundle } }>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/drafts/${encodeURIComponent(draftId)}`,
      { method: 'GET' },
    );
  },

  saveDraft(companyId: string, payload: { id?: string; title?: string; bundle: ExportBundle }) {
    return callJson<{ draft: ExportDraftSummary & { bundle: ExportBundle } }>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/drafts`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  deleteDraft(companyId: string, draftId: string) {
    return callJson<{ deleted: boolean }>(
      companyId,
      `/api/companies/${encodeURIComponent(companyId)}/drafts/${encodeURIComponent(draftId)}`,
      { method: 'DELETE' },
    );
  },

  generatePdf(companyId: string, docType: ExportDocType, bundle: ExportBundle) {
    return callJson<{ filename: string; base64: string }>(companyId, '/api/documents/pdf', {
      method: 'POST',
      body: JSON.stringify({ docType, bundle, responseFormat: 'base64' }),
    });
  },

  generateXlsx(companyId: string, bundle: ExportBundle) {
    return callJson<{ filename: string; base64: string }>(companyId, '/api/documents/xlsx', {
      method: 'POST',
      body: JSON.stringify({ bundle, responseFormat: 'base64' }),
    });
  },
};
