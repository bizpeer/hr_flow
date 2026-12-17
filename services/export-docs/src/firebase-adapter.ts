import { createHash, randomUUID } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  calculateTotalsAndChecks,
  clampDimensionMm,
  normalizeExportBundle,
  sanitizeSavedDefaults,
  validateImageBuffer,
} from './document-model.js';
import { formatHskCode, isValidHsCode, searchHsCatalog } from './hs-catalog.js';
import { assertValidCompanyId } from './inventory-bridge.js';
import type {
  CompanyBranding,
  ErpHsMapping,
  ErpInventoryItemInput,
  ErpPartnerSummary,
  ExportBundle,
  ExportDraftRecord,
  ExportDraftSummary,
  ExportSavedDefaults,
} from './types.js';

export interface AuthenticatedTenantUser {
  uid: string;
  companyId: string;
  role: string;
  name: string;
  companyNameKo: string;
}

export interface ExportPersistenceBackend {
  verifyBearerToken?: (
    bearerToken: string,
    requestedCompanyId: string,
  ) => Promise<AuthenticatedTenantUser>;
  loadErpBootstrap: (companyId: string) => Promise<{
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
    items: Array<{
      item: ErpInventoryItemInput;
      savedMapping: ErpHsMapping | null;
      recommendedHsCode: string;
      recommendedUnit: string;
      confidence: 'CONFIRMED' | 'HIGH' | 'MEDIUM' | 'REVIEW';
    }>;
    partners: ErpPartnerSummary[];
  }>;
  getBranding: (companyId: string) => Promise<CompanyBranding | null>;
  saveBranding: (
    companyId: string,
    input: {
      sealImageBase64?: string;
      sealWidthMm?: number;
      sealHeightMm?: number;
      signatureImageBase64?: string;
      signatureWidthMm?: number;
      signatureHeightMm?: number;
      savedDefaults?: ExportSavedDefaults;
    },
  ) => Promise<CompanyBranding>;
  listMappings: (companyId: string) => Promise<ErpHsMapping[]>;
  saveMapping: (input: Omit<ErpHsMapping, 'updatedAt'>) => Promise<ErpHsMapping>;
  listDrafts: (companyId: string) => Promise<ExportDraftSummary[]>;
  getDraft: (companyId: string, draftId: string) => Promise<ExportDraftRecord | null>;
  saveDraft: (params: {
    companyId: string;
    draftId?: string;
    title?: string;
    bundle: ExportBundle;
    actor: { uid: string; name: string };
  }) => Promise<ExportDraftRecord>;
  deleteDraft: (companyId: string, draftId: string) => Promise<boolean>;
}

function httpError(status: number, message: string): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

const DEFAULT_STORAGE_BUCKET =
  process.env.FIREBASE_STORAGE_BUCKET || 'weberp-8f25f-seoul';
const DEFAULT_FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'hrflow-seoul';

export function createFirebaseExportBackend(): ExportPersistenceBackend {
  if (getApps().length === 0) {
    initializeApp();
  }
  const db = getFirestore(DEFAULT_FIRESTORE_DATABASE_ID);
  const auth = getAuth();
  const bucket = getStorage().bucket(DEFAULT_STORAGE_BUCKET);

  async function verifyBearerToken(
    bearerToken: string,
    requestedCompanyId: string,
  ): Promise<AuthenticatedTenantUser> {
    const validCompanyId = assertValidCompanyId(requestedCompanyId);
    let decoded;
    try {
      decoded = await auth.verifyIdToken(bearerToken, true);
    } catch {
      throw httpError(401, '로그인 인증이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.');
    }

    const profileSnap = await db.collection('UserProfile').doc(decoded.uid).get();
    const profile = profileSnap.data();
    if (
      !profileSnap.exists ||
      !profile ||
      !['ADMIN', 'SUB_ADMIN', 'MEMBER'].includes(String(profile.role || '')) ||
      (profile.status || 'ACTIVE') !== 'ACTIVE'
    ) {
      throw httpError(403, '활성 회사 계정의 권한이 필요합니다.');
    }
    if (
      typeof profile.sessionValidAfter === 'number' &&
      (!decoded.auth_time || decoded.auth_time < profile.sessionValidAfter)
    ) {
      throw httpError(401, '비밀번호가 변경되었습니다. 다시 로그인해 주세요.');
    }
    if (profile.mustChangePassword === true) {
      throw httpError(403, '최초 비밀번호를 변경한 후 이용해 주세요.');
    }
    if (profile.companyId !== validCompanyId || profile.companyId === 'PLATFORM') {
      throw httpError(403, '소속 회사(companyId)의 자료에만 접근할 수 있습니다.');
    }

    const companySnap = await db.collection('companies').doc(validCompanyId).get();
    const company = companySnap.data();
    if (!companySnap.exists || !company || company.status !== 'ACTIVE') {
      throw httpError(403, '이용 가능한 활성 회사가 아닙니다.');
    }
    const accessUntilMs =
      company.accessUntil && typeof company.accessUntil.toMillis === 'function'
        ? company.accessUntil.toMillis()
        : 0;
    if (accessUntilMs <= Date.now()) {
      throw httpError(403, '회사 구독 기간이 만료되었습니다.');
    }

    return {
      uid: decoded.uid,
      companyId: validCompanyId,
      role: String(profile.role),
      name: String(profile.name || decoded.email || '작성자'),
      companyNameKo: String(company.nameKo || ''),
    };
  }

  async function downloadStorageBase64(storagePath: string): Promise<{
    base64: string;
    mimeType: 'image/png' | 'image/jpeg';
  } | null> {
    if (!storagePath) return null;
    try {
      const [bytes] = await bucket.file(storagePath).download();
      return {
        base64: bytes.toString('base64'),
        mimeType: storagePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg',
      };
    } catch {
      return null;
    }
  }

  async function uploadAssetBytes(
    companyId: string,
    base64Input: string,
    kind: 'seal' | 'signature',
  ): Promise<{ storagePath: string; mimeType: 'image/png' | 'image/jpeg' }> {
    const { buffer, mimeType } = validateImageBuffer(base64Input);
    const ext = mimeType === 'image/png' ? 'png' : 'jpg';
    const digest = createHash('sha256').update(buffer).digest('hex');
    const storagePath = `companies/${companyId}/export-assets/${kind}-${digest}.${ext}`;
    await bucket.file(storagePath).save(buffer, {
      resumable: false,
      metadata: { contentType: mimeType, cacheControl: 'private, no-store' },
    });
    return { storagePath, mimeType };
  }

  async function listMappings(companyId: string): Promise<ErpHsMapping[]> {
    const validId = assertValidCompanyId(companyId);
    const snap = await db
      .collection('companies')
      .doc(validId)
      .collection('exportErpHsMappings')
      .limit(300)
      .get();
    return snap.docs
      .map(d => d.data() as ErpHsMapping)
      .filter(row => row.companyId === validId);
  }

  async function saveMapping(input: Omit<ErpHsMapping, 'updatedAt'>): Promise<ErpHsMapping> {
    const companyId = assertValidCompanyId(input.companyId);
    const itemId = String(input.itemId || '').trim();
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(itemId)) {
      throw httpError(400, '유효한 ERP 품목 ID가 필요합니다.');
    }
    if (!isValidHsCode(input.hsCode)) {
      throw httpError(400, '유효한 6자리 또는 HSK 10자리 세번을 입력해 주세요.');
    }
    const record: ErpHsMapping = {
      companyId,
      itemId,
      itemCode: String(input.itemCode || '').trim().slice(0, 60),
      itemName: String(input.itemName || '').trim().slice(0, 140),
      hsCode: formatHskCode(input.hsCode),
      exportDescriptionEn: String(input.exportDescriptionEn || input.itemName || '')
        .trim()
        .slice(0, 200),
      defaultUnit: String(input.defaultUnit || 'EA').trim().toUpperCase().slice(0, 20),
      defaultUnitPriceUsd: Math.max(0, Number(input.defaultUnitPriceUsd) || 0),
      pcsPerBox: input.pcsPerBox && input.pcsPerBox > 0 ? Number(input.pcsPerBox) : undefined,
      unitNetWeightKg:
        input.unitNetWeightKg && input.unitNetWeightKg >= 0
          ? Number(input.unitNetWeightKg)
          : undefined,
      unitGrossWeightKg:
        input.unitGrossWeightKg && input.unitGrossWeightKg >= 0
          ? Number(input.unitGrossWeightKg)
          : undefined,
      lengthCm: input.lengthCm && input.lengthCm > 0 ? Number(input.lengthCm) : undefined,
      widthCm: input.widthCm && input.widthCm > 0 ? Number(input.widthCm) : undefined,
      heightCm: input.heightCm && input.heightCm > 0 ? Number(input.heightCm) : undefined,
      updatedAt: new Date().toISOString(),
    };
    const sanitized = Object.fromEntries(
      Object.entries(record).filter(([, v]) => v !== undefined),
    );
    await db
      .collection('companies')
      .doc(companyId)
      .collection('exportErpHsMappings')
      .doc(itemId)
      .set(sanitized);
    return record;
  }

  async function getBranding(companyId: string): Promise<CompanyBranding | null> {
    const validId = assertValidCompanyId(companyId);
    const exportSnap = await db
      .collection('companies')
      .doc(validId)
      .collection('exportBranding')
      .doc('default')
      .get();

    const expData = exportSnap.exists ? exportSnap.data() : null;
    if (!expData) return null;

    // Unified single signature+stamp image (no automatic Korean official seal inheritance)
    const sigAsset = expData.signaturePath
      ? await downloadStorageBase64(String(expData.signaturePath))
      : expData.sealPath
        ? await downloadStorageBase64(String(expData.sealPath))
        : null;

    const savedDefaults = sanitizeSavedDefaults(expData.savedDefaults);

    return {
      companyId: validId,
      sealImageBase64: undefined,
      sealMimeType: undefined,
      sealWidthMm: clampDimensionMm(expData.signatureWidthMm ?? expData.sealWidthMm, 45),
      sealHeightMm: clampDimensionMm(expData.signatureHeightMm ?? expData.sealHeightMm, 25),
      signatureImageBase64: sigAsset?.base64,
      signatureMimeType: sigAsset?.mimeType,
      signatureWidthMm: clampDimensionMm(expData.signatureWidthMm, 45),
      signatureHeightMm: clampDimensionMm(expData.signatureHeightMm, 25),
      inheritedOfficialSeal: false,
      savedDefaults,
      updatedAt: String(expData.updatedAt || new Date().toISOString()),
    };
  }

  async function saveBranding(
    companyId: string,
    input: {
      sealImageBase64?: string;
      sealWidthMm?: number;
      sealHeightMm?: number;
      signatureImageBase64?: string;
      signatureWidthMm?: number;
      signatureHeightMm?: number;
      savedDefaults?: ExportSavedDefaults;
    },
  ): Promise<CompanyBranding> {
    const validId = assertValidCompanyId(companyId);
    const docRef = db.collection('companies').doc(validId).collection('exportBranding').doc('default');
    const prevSnap = await docRef.get();
    const prev = prevSnap.exists ? prevSnap.data() : {};

    let sealPath = String(prev?.sealPath || '');
    if (input.sealImageBase64 !== undefined) {
      if (input.sealImageBase64 === '') {
        sealPath = '';
      } else {
        const uploaded = await uploadAssetBytes(validId, input.sealImageBase64, 'seal');
        sealPath = uploaded.storagePath;
      }
    }

    let signaturePath = String(prev?.signaturePath || '');
    if (input.signatureImageBase64 !== undefined) {
      if (input.signatureImageBase64 === '') {
        signaturePath = '';
      } else {
        const uploaded = await uploadAssetBytes(validId, input.signatureImageBase64, 'signature');
        signaturePath = uploaded.storagePath;
        // Clear legacy separate seal so only the single unified file renders
        sealPath = '';
      }
    }

    const nextDefaults =
      input.savedDefaults !== undefined
        ? sanitizeSavedDefaults(input.savedDefaults)
        : sanitizeSavedDefaults(prev?.savedDefaults);

    const updatedAt = new Date().toISOString();
    const payload: Record<string, unknown> = {
      companyId: validId,
      sealPath,
      sealWidthMm: clampDimensionMm(input.sealWidthMm ?? prev?.sealWidthMm, 45),
      sealHeightMm: clampDimensionMm(input.sealHeightMm ?? prev?.sealHeightMm, 25),
      signaturePath,
      signatureWidthMm: clampDimensionMm(input.signatureWidthMm ?? prev?.signatureWidthMm, 45),
      signatureHeightMm: clampDimensionMm(input.signatureHeightMm ?? prev?.signatureHeightMm, 25),
      updatedAt,
    };
    if (nextDefaults) {
      payload.savedDefaults = nextDefaults;
    }
    await docRef.set(payload);

    const loaded = await getBranding(validId);
    return (
      loaded ?? {
        companyId: validId,
        sealWidthMm: 45,
        sealHeightMm: 25,
        signatureWidthMm: 45,
        signatureHeightMm: 25,
        savedDefaults: nextDefaults,
        updatedAt,
      }
    );
  }

  async function loadErpBootstrap(companyId: string) {
    const validId = assertValidCompanyId(companyId);
    const companyRef = db.collection('companies').doc(validId);

    const [companySnap, officialSnap, erpDocProfileSnap, itemsSnap, partnersSnap, mappings] =
      await Promise.all([
        companyRef.get(),
        db.collection('officialLetterSettings').doc(validId).get(),
        companyRef.collection('erpSettings').doc('documentProfile').get(),
        companyRef.collection('erpItems').limit(300).get(),
        companyRef.collection('erpPartners').limit(200).get(),
        listMappings(validId),
      ]);

    const companyData = companySnap.data() || {};
    const official = officialSnap.data() || {};
    const erpProfile = erpDocProfileSnap.data() || {};
    const mappingById = new Map(mappings.map(m => [m.itemId, m]));

    interface RawErpItemDoc {
      companyId?: string;
      active?: boolean;
      code?: string;
      name?: string;
      specification?: string;
      unit?: string;
      salePrice?: number;
      group?: string;
      itemType?: string;
    }
    interface RawErpPartnerDoc {
      companyId?: string;
      active?: boolean;
      code?: string;
      name?: string;
      type?: string;
      country?: string;
      registrationNumber?: string;
      contactName?: string;
      email?: string;
      phone?: string;
      address?: string;
    }

    const items = itemsSnap.docs
      .map(d => ({ ...(d.data() as RawErpItemDoc), id: d.id }))
      .filter(row => row.companyId === validId && row.active !== false)
      .map(row => {
        const item: ErpInventoryItemInput = {
          id: String(row.id),
          code: String(row.code || ''),
          name: String(row.name || ''),
          specification: String(row.specification || ''),
          unit: String(row.unit || 'EA'),
          salePrice: Number(row.salePrice) || 0,
          group: String(row.group || ''),
          itemType: String(row.itemType || 'STOCK'),
        };
        const savedMapping = mappingById.get(item.id) ?? null;
        const queryText = [item.name, item.specification, item.group, item.code]
          .filter(Boolean)
          .join(' ');
        const top = searchHsCatalog(queryText, { limit: 1 })[0];
        return {
          item,
          savedMapping,
          recommendedHsCode: savedMapping?.hsCode ?? top?.hsCode ?? '',
          recommendedUnit:
            savedMapping?.defaultUnit ?? item.unit?.toUpperCase() ?? top?.defaultUnit ?? 'EA',
          confidence: savedMapping ? ('CONFIRMED' as const) : (top?.confidence ?? 'REVIEW'),
        };
      })
      .sort((a, b) => a.item.code.localeCompare(b.item.code));

    const partners: ErpPartnerSummary[] = partnersSnap.docs
      .map(d => ({ ...(d.data() as RawErpPartnerDoc), id: d.id }))
      .filter(
        row =>
          row.companyId === validId &&
          row.active !== false &&
          String(row.type || 'BOTH') !== 'SUPPLIER',
      )
      .map(row => ({
        id: String(row.id),
        code: String(row.code || ''),
        name: String(row.name || ''),
        type: String(row.type || 'CUSTOMER'),
        country: String(row.country || 'KR'),
        registrationNumber: String(row.registrationNumber || ''),
        contactName: String(row.contactName || ''),
        email: String(row.email || ''),
        phone: String(row.phone || ''),
        address: String(row.address || ''),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      companyProfile: {
        companyNameKo: String(official.companyName || companyData.nameKo || ''),
        companyNameEn: String(
          erpProfile.companyNameEn || official.companyNameEn || companyData.nameEn || '',
        ),
        address: String(official.address || ''),
        addressEn: String(erpProfile.addressEn || ''),
        representative: String(official.representative || ''),
        representativeEn: String(erpProfile.representativeEn || ''),
        phone: String(official.phone || ''),
        email: String(official.email || ''),
        registrationNumber: String(erpProfile.registrationNumber || ''),
        bankDetails: String(erpProfile.bankDetails || ''),
        hasOfficialSeal: Boolean(official.sealPath),
      },
      items,
      partners,
    };
  }

  async function listDrafts(companyId: string): Promise<ExportDraftSummary[]> {
    const validId = assertValidCompanyId(companyId);
    const snap = await db
      .collection('companies')
      .doc(validId)
      .collection('exportDocDrafts')
      .orderBy('updatedAt', 'desc')
      .limit(100)
      .get();

    return snap.docs
      .map(d => d.data() as ExportDraftRecord)
      .filter(row => row.companyId === validId)
      .map(({ bundle: _bundle, ...summary }) => summary);
  }

  async function getDraft(
    companyId: string,
    draftId: string,
  ): Promise<ExportDraftRecord | null> {
    const validId = assertValidCompanyId(companyId);
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(draftId)) return null;
    const snap = await db
      .collection('companies')
      .doc(validId)
      .collection('exportDocDrafts')
      .doc(draftId)
      .get();
    if (!snap.exists) return null;
    const data = snap.data() as ExportDraftRecord;
    if (data.companyId !== validId) return null;
    return data;
  }

  async function saveDraft(params: {
    companyId: string;
    draftId?: string;
    title?: string;
    bundle: ExportBundle;
    actor: { uid: string; name: string };
  }): Promise<ExportDraftRecord> {
    const companyId = assertValidCompanyId(params.companyId);
    const id =
      params.draftId && /^[A-Za-z0-9_-]{1,100}$/.test(params.draftId)
        ? params.draftId
        : randomUUID();
    const docRef = db
      .collection('companies')
      .doc(companyId)
      .collection('exportDocDrafts')
      .doc(id);
    const existing = await docRef.get();
    if (existing.exists && existing.data()?.companyId !== companyId) {
      throw httpError(403, '타사 수출 초안에 접근할 수 없습니다.');
    }

    const bundle = normalizeExportBundle({ ...params.bundle, companyId });
    const totals = calculateTotalsAndChecks(bundle);
    const nowIso = new Date().toISOString();
    const checkStatus: ExportDraftSummary['checkStatus'] =
      totals.check1PiEqualsCi === 'PASS' &&
      totals.check2NetLeGross === 'PASS' &&
      totals.check3GoodsHsCode === 'PASS'
        ? 'PASS'
        : 'CHECK_REQUIRED';

    const record: ExportDraftRecord = {
      id,
      companyId,
      title:
        String(params.title || '').trim().slice(0, 140) ||
        `${bundle.consignee.companyName} · ${bundle.terms.invoiceNo}`,
      invoiceNo: bundle.terms.invoiceNo,
      invoiceDate: bundle.terms.invoiceDate,
      consigneeName: bundle.consignee.companyName,
      currency: bundle.terms.currency,
      grandTotal: totals.grandTotal,
      itemCount: bundle.items.length,
      checkStatus,
      creatorId: existing.exists ? String(existing.data()?.creatorId || params.actor.uid) : params.actor.uid,
      creatorName: existing.exists
        ? String(existing.data()?.creatorName || params.actor.name)
        : params.actor.name,
      createdAt: existing.exists ? String(existing.data()?.createdAt || nowIso) : nowIso,
      updatedAt: nowIso,
      bundle: JSON.parse(JSON.stringify(bundle)) as ExportBundle,
    };

    await docRef.set(record);
    return record;
  }

  async function deleteDraft(companyId: string, draftId: string): Promise<boolean> {
    const validId = assertValidCompanyId(companyId);
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(draftId)) return false;
    const docRef = db
      .collection('companies')
      .doc(validId)
      .collection('exportDocDrafts')
      .doc(draftId);
    const snap = await docRef.get();
    if (!snap.exists || snap.data()?.companyId !== validId) return false;
    await docRef.delete();
    return true;
  }

  return {
    verifyBearerToken,
    loadErpBootstrap,
    getBranding,
    saveBranding,
    listMappings,
    saveMapping,
    listDrafts,
    getDraft,
    saveDraft,
    deleteDraft,
  };
}
