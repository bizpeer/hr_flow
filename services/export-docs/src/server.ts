import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CompanyBrandingStore,
  calculateTotalsAndChecks,
  normalizeExportBundle,
} from './document-model.js';
import {
  type ExternalHsConfig,
  recommendHsWithGemini,
  searchCustomsOpenApi,
} from './external-hs-providers.js';
import type {
  AuthenticatedTenantUser,
  ExportPersistenceBackend,
} from './firebase-adapter.js';
import { lookupHsByCode, searchHsCatalog } from './hs-catalog.js';
import { CompanyInventoryHsStore, assertValidCompanyId } from './inventory-bridge.js';
import { renderExportPdf } from './pdf-engine.js';
import type {
  ErpInventoryItemInput,
  ExportBundle,
  ExportDocType,
  ExportDraftRecord,
  HsCategory,
  HsSuggestion,
} from './types.js';
import { buildExportWorkbook, parseXtoWorkbook } from './xlsx-engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024; // 8 MB

export interface ExportServiceOptions {
  allowedOrigins?: string[];
  sharedSecret?: string;
  verifyAuthToken?: (
    bearerToken: string,
    requestedCompanyId: string,
  ) => Promise<{ uid: string; companyId: string; name?: string; role?: string }>;
  backend?: ExportPersistenceBackend;
  externalHs?: ExternalHsConfig;
  publicDir?: string;
}

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const cloudReq = req as http.IncomingMessage & { body?: unknown; rawBody?: Buffer };
  if (
    cloudReq.body &&
    typeof cloudReq.body === 'object' &&
    !Buffer.isBuffer(cloudReq.body) &&
    !Array.isArray(cloudReq.body)
  ) {
    return Promise.resolve(cloudReq.body as Record<string, unknown>);
  }
  if (Buffer.isBuffer(cloudReq.rawBody)) {
    try {
      const str = cloudReq.rawBody.toString('utf8');
      return Promise.resolve(str ? (JSON.parse(str) as Record<string, unknown>) : {});
    } catch {
      return Promise.reject(new Error('유효한 JSON 요청 형식이 아닙니다.'));
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        req.destroy();
        reject(new Error('요청 본문 크기가 허용 한도(8MB)를 초과했습니다.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('유효한 JSON 요청 형식이 아닙니다.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function createInMemoryBackend(
  brandingStore: CompanyBrandingStore,
  inventoryStore: CompanyInventoryHsStore,
): ExportPersistenceBackend {
  const draftsByCompany = new Map<string, Map<string, ExportDraftRecord>>();

  return {
    async loadErpBootstrap(companyId: string) {
      const validId = assertValidCompanyId(companyId);
      const mappings = inventoryStore.listMappings(validId);
      return {
        companyProfile: {
          companyNameKo: '',
          companyNameEn: '',
          address: '',
          addressEn: '',
          representative: '',
          representativeEn: '',
          phone: '',
          email: '',
          registrationNumber: '',
          bankDetails: '',
          hasOfficialSeal: false,
        },
        items: mappings.map(m => ({
          item: {
            id: m.itemId,
            code: m.itemCode,
            name: m.itemName,
            unit: m.defaultUnit,
            salePrice: m.defaultUnitPriceUsd,
          },
          savedMapping: m,
          recommendedHsCode: m.hsCode,
          recommendedUnit: m.defaultUnit,
          confidence: 'CONFIRMED' as const,
        })),
        partners: [],
      };
    },
    async getBranding(companyId: string) {
      return brandingStore.get(companyId);
    },
    async saveBranding(companyId, input) {
      return brandingStore.upsert({ companyId, ...input });
    },
    async listMappings(companyId: string) {
      return inventoryStore.listMappings(companyId);
    },
    async saveMapping(input) {
      return inventoryStore.saveMapping(input);
    },
    async listDrafts(companyId: string) {
      const validId = assertValidCompanyId(companyId);
      const map = draftsByCompany.get(validId);
      if (!map) return [];
      return [...map.values()]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(({ bundle: _b, ...summary }) => summary);
    },
    async getDraft(companyId: string, draftId: string) {
      const validId = assertValidCompanyId(companyId);
      return draftsByCompany.get(validId)?.get(draftId) ?? null;
    },
    async saveDraft({ companyId, draftId, title, bundle, actor }) {
      const validId = assertValidCompanyId(companyId);
      let map = draftsByCompany.get(validId);
      if (!map) {
        map = new Map();
        draftsByCompany.set(validId, map);
      }
      const id = draftId && /^[A-Za-z0-9_-]{1,100}$/.test(draftId) ? draftId : randomUUID();
      const normalized = normalizeExportBundle({ ...bundle, companyId: validId });
      const totals = calculateTotalsAndChecks(normalized);
      const nowIso = new Date().toISOString();
      const prev = map.get(id);
      const record: ExportDraftRecord = {
        id,
        companyId: validId,
        title:
          String(title || '').trim().slice(0, 140) ||
          `${normalized.consignee.companyName} · ${normalized.terms.invoiceNo}`,
        invoiceNo: normalized.terms.invoiceNo,
        invoiceDate: normalized.terms.invoiceDate,
        consigneeName: normalized.consignee.companyName,
        currency: normalized.terms.currency,
        grandTotal: totals.grandTotal,
        itemCount: normalized.items.length,
        checkStatus:
          totals.check1PiEqualsCi === 'PASS' &&
          totals.check2NetLeGross === 'PASS' &&
          totals.check3GoodsHsCode === 'PASS'
            ? 'PASS'
            : 'CHECK_REQUIRED',
        creatorId: prev?.creatorId || actor.uid,
        creatorName: prev?.creatorName || actor.name,
        createdAt: prev?.createdAt || nowIso,
        updatedAt: nowIso,
        bundle: normalized,
      };
      map.set(id, record);
      return record;
    },
    async deleteDraft(companyId: string, draftId: string) {
      const validId = assertValidCompanyId(companyId);
      return draftsByCompany.get(validId)?.delete(draftId) ?? false;
    },
  };
}

function mergeHsSuggestions(...lists: HsSuggestion[][]): HsSuggestion[] {
  const seen = new Set<string>();
  const merged: HsSuggestion[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = `${item.hsCode}:${item.source}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }
  return merged;
}

export function createExportDocsService(options: ExportServiceOptions = {}) {
  const brandingStore = new CompanyBrandingStore();
  const inventoryStore = new CompanyInventoryHsStore();
  const backend = options.backend ?? createInMemoryBackend(brandingStore, inventoryStore);
  const externalHs = options.externalHs ?? {};

  const allowedOrigins = new Set(
    (
      options.allowedOrigins ?? [
        'https://hr-flow-chj.pages.dev',
        'https://hr-flow.pages.dev',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
      ]
    ).filter(Boolean),
  );

  const publicDir =
    options.publicDir ??
    ([
      path.resolve(__dirname, '../../public'),
      path.resolve(__dirname, '../public'),
      path.resolve(process.cwd(), 'public'),
    ].find(dir => fs.existsSync(path.join(dir, 'index.html'))) ||
      path.resolve(__dirname, '../../public'));

  async function authorizeCompanyAccess(
    req: http.IncomingMessage,
    companyId: string,
  ): Promise<AuthenticatedTenantUser> {
    const validCompanyId = assertValidCompanyId(companyId);

    if (options.sharedSecret) {
      const providedSecret = String(req.headers['x-export-service-key'] || '');
      if (providedSecret !== options.sharedSecret) {
        const err = new Error('인증되지 않은 서비스 호출입니다.') as Error & { status?: number };
        err.status = 401;
        throw err;
      }
    }

    const tokenVerifier = options.verifyAuthToken ?? backend.verifyBearerToken;
    if (tokenVerifier) {
      const authHeader = String(req.headers.authorization || '');
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        const err = new Error('Bearer 인증 토큰이 필요합니다.') as Error & { status?: number };
        err.status = 401;
        throw err;
      }
      const verified = await tokenVerifier(token, validCompanyId);
      if (verified.companyId !== validCompanyId) {
        const err = new Error('타사(companyId) 리소스에 접근할 수 없습니다.') as Error & {
          status?: number;
        };
        err.status = 403;
        throw err;
      }
      return {
        uid: verified.uid,
        companyId: validCompanyId,
        role: String(verified.role || 'MEMBER'),
        name: String(verified.name || '담당자'),
        companyNameKo: '',
      };
    }

    return {
      uid: 'local-operator',
      companyId: validCompanyId,
      role: 'ADMIN',
      name: 'Local Operator',
      companyNameKo: '',
    };
  }

  function applyCors(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.has(origin) || origin.endsWith('.hr-flow.pages.dev') || origin.endsWith('.hr-flow-chj.pages.dev'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Company-Id, X-Export-Service-Key',
      );
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }
    return false;
  }

  async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      if (applyCors(req, res)) return;
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      // Strip optional /exportDocs function prefix if invoked via cloudfunctions.net/exportDocs/...
      const pathname = url.pathname.replace(/^\/exportDocs(?=\/|$)/, '') || '/';

      if (req.method === 'GET' && pathname === '/api/health') {
        const geminiConfigured = Boolean(
          externalHs.geminiApiKey ||
            externalHs.openRouterApiKey ||
            externalHs.geminiRunner ||
            process.env.GEMINI_API_KEY ||
            process.env.Gemini_API_Key ||
            process.env.OPENROUTER_API_KEY ||
            process.env.OpenRouter_API_Key,
        );
        const customsConfigured = Boolean(
          externalHs.customsApiKey || process.env.CUSTOMS_HS_API_KEY,
        );
        sendJson(res, 200, {
          ok: true,
          service: 'hr-flow-export-docs',
          version: '1.1.0',
          geminiAiEnabled: geminiConfigured,
          customsOpenApiEnabled: customsConfigured,
          capabilities: [
            'HSK_10_SEARCH',
            'CUSTOMS_OPEN_API',
            'GEMINI_AI_ASSIST',
            'FIREBASE_ERP_BRIDGE',
            'UNCONFIRMED_DRAFTS',
            'XTO_XLSX_IO',
            'A4_PDF_STAMP_SIGN',
          ],
        });
        return;
      }

      // 1. Hybrid HS Code Search (Tier 1 Local + Tier 2 Customs OpenAPI + optional Tier 3 Gemini AI)
      if (req.method === 'GET' && pathname === '/api/hs/search') {
        const q = url.searchParams.get('q') || '';
        const category = (url.searchParams.get('category') || 'ALL') as HsCategory;
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 8), 1), 25);
        const useExternal = url.searchParams.get('external') !== '0';
        const useAi = url.searchParams.get('ai') === '1';

        const localResults = searchHsCatalog(q, { category, limit });
        const customsResults =
          useExternal && q.trim().length >= 2 ? await searchCustomsOpenApi(q, externalHs) : [];
        const aiResult =
          useAi && q.trim().length >= 2
            ? await recommendHsWithGemini({ query: q, category }, externalHs)
            : { enabled: false, model: '', suggestions: [] };

        const results = mergeHsSuggestions(
          customsResults,
          aiResult.suggestions,
          localResults,
        ).slice(0, limit);

        sendJson(res, 200, {
          query: q,
          category,
          count: results.length,
          aiAssisted: aiResult.suggestions.length > 0,
          results,
        });
        return;
      }

      // 1b. Dedicated Gemini AI + Customs + Local Assisted HS Recommendation
      if (req.method === 'POST' && pathname === '/api/hs/ai-recommend') {
        const body = await readJsonBody(req);
        const query = String(body.query || '').trim();
        const specification = body.specification ? String(body.specification) : undefined;
        const material = body.material ? String(body.material) : undefined;
        const usage = body.usage ? String(body.usage) : undefined;
        const category = (body.category || 'ALL') as HsCategory;

        if (!query) {
          sendJson(res, 400, { error: '추천할 상품명(query)을 입력해 주세요.' });
          return;
        }

        const [localHits, customsHits, aiRes] = await Promise.all([
          Promise.resolve(
            searchHsCatalog([query, specification, material].filter(Boolean).join(' '), {
              category,
              limit: 4,
            }),
          ),
          searchCustomsOpenApi(query, externalHs),
          recommendHsWithGemini({ query, specification, material, usage, category }, externalHs),
        ]);

        const results = mergeHsSuggestions(aiRes.suggestions, customsHits, localHits).slice(0, 8);
        sendJson(res, 200, {
          ok: true,
          query,
          aiEnabled: aiRes.enabled,
          model: aiRes.model,
          count: results.length,
          results,
        });
        return;
      }

      // 2. Exact HS Code Validation
      if (req.method === 'GET' && pathname.startsWith('/api/hs/code/')) {
        const rawCode = decodeURIComponent(pathname.slice('/api/hs/code/'.length));
        sendJson(res, 200, lookupHsByCode(rawCode));
        return;
      }

      // 3. Company ERP Inventory + Partners + Official Seal Bootstrap
      if (
        req.method === 'GET' &&
        pathname.startsWith('/api/companies/') &&
        pathname.endsWith('/erp-bootstrap')
      ) {
        const rawCompanyId = decodeURIComponent(
          pathname.slice('/api/companies/'.length, -'/erp-bootstrap'.length),
        );
        const actor = await authorizeCompanyAccess(req, rawCompanyId);
        const data = await backend.loadErpBootstrap(actor.companyId);
        sendJson(res, 200, { ok: true, companyId: actor.companyId, ...data });
        return;
      }

      // 4. Company ERP Inventory -> HS Code Batch Suggestion
      if (req.method === 'POST' && pathname === '/api/erp/items/suggest-hs') {
        const body = await readJsonBody(req);
        const actor = await authorizeCompanyAccess(
          req,
          String(body.companyId || req.headers['x-company-id'] || ''),
        );
        const items = Array.isArray(body.items) ? (body.items as ErpInventoryItemInput[]) : [];
        const savedList = await backend.listMappings(actor.companyId);
        const savedMap = new Map(savedList.map(m => [m.itemId, m]));

        const recommendations = items.slice(0, 200).map(item => {
          const savedMapping = savedMap.get(item.id) ?? null;
          const queryText = [item.name, item.specification, item.group, item.code]
            .filter(Boolean)
            .join(' ');
          const candidates = searchHsCatalog(queryText, { limit: 4 });
          const top = candidates[0];
          return {
            item,
            savedMapping,
            recommendedHsCode: savedMapping?.hsCode ?? top?.hsCode ?? '',
            recommendedUnit:
              savedMapping?.defaultUnit ?? item.unit?.toUpperCase() ?? top?.defaultUnit ?? 'EA',
            confidence: savedMapping ? 'CONFIRMED' : (top?.confidence ?? 'REVIEW'),
            candidates,
          };
        });
        sendJson(res, 200, {
          companyId: actor.companyId,
          count: recommendations.length,
          recommendations,
        });
        return;
      }

      // 5. Save/List Confirmed Company ERP Item -> HS Mapping
      if (pathname.startsWith('/api/companies/') && pathname.endsWith('/erp-mappings')) {
        const rawCompanyId = decodeURIComponent(
          pathname.slice('/api/companies/'.length, -'/erp-mappings'.length),
        );
        const actor = await authorizeCompanyAccess(req, rawCompanyId);
        if (req.method === 'GET') {
          sendJson(res, 200, {
            companyId: actor.companyId,
            mappings: await backend.listMappings(actor.companyId),
          });
          return;
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody(req);
          const saved = await backend.saveMapping({
            companyId: actor.companyId,
            itemId: String(body.itemId || ''),
            itemCode: String(body.itemCode || ''),
            itemName: String(body.itemName || ''),
            hsCode: String(body.hsCode || ''),
            exportDescriptionEn: String(body.exportDescriptionEn || ''),
            defaultUnit: String(body.defaultUnit || 'EA'),
            defaultUnitPriceUsd: Number(body.defaultUnitPriceUsd) || 0,
            pcsPerBox: body.pcsPerBox ? Number(body.pcsPerBox) : undefined,
            unitNetWeightKg: body.unitNetWeightKg ? Number(body.unitNetWeightKg) : undefined,
            unitGrossWeightKg: body.unitGrossWeightKg ? Number(body.unitGrossWeightKg) : undefined,
            lengthCm: body.lengthCm ? Number(body.lengthCm) : undefined,
            widthCm: body.widthCm ? Number(body.widthCm) : undefined,
            heightCm: body.heightCm ? Number(body.heightCm) : undefined,
          });
          sendJson(res, 200, { ok: true, mapping: saved });
          return;
        }
      }

      // 6. Company Stamp & Signature Registration
      if (pathname.startsWith('/api/companies/') && pathname.endsWith('/branding')) {
        const rawCompanyId = decodeURIComponent(
          pathname.slice('/api/companies/'.length, -'/branding'.length),
        );
        const actor = await authorizeCompanyAccess(req, rawCompanyId);
        if (req.method === 'GET') {
          const b = await backend.getBranding(actor.companyId);
          sendJson(res, 200, {
            companyId: actor.companyId,
            hasSeal: Boolean(b?.sealImageBase64),
            hasSignature: Boolean(b?.signatureImageBase64),
            inheritedOfficialSeal: Boolean(b?.inheritedOfficialSeal),
            sealWidthMm: b?.sealWidthMm ?? 24,
            sealHeightMm: b?.sealHeightMm ?? 24,
            signatureWidthMm: b?.signatureWidthMm ?? 42,
            signatureHeightMm: b?.signatureHeightMm ?? 16,
          });
          return;
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody(req);
          const saved = await backend.saveBranding(actor.companyId, {
            sealImageBase64:
              typeof body.sealImageBase64 === 'string' ? body.sealImageBase64 : undefined,
            sealWidthMm: body.sealWidthMm !== undefined ? Number(body.sealWidthMm) : undefined,
            sealHeightMm: body.sealHeightMm !== undefined ? Number(body.sealHeightMm) : undefined,
            signatureImageBase64:
              typeof body.signatureImageBase64 === 'string'
                ? body.signatureImageBase64
                : undefined,
            signatureWidthMm:
              body.signatureWidthMm !== undefined ? Number(body.signatureWidthMm) : undefined,
            signatureHeightMm:
              body.signatureHeightMm !== undefined ? Number(body.signatureHeightMm) : undefined,
          });
          sendJson(res, 200, {
            ok: true,
            hasSeal: Boolean(saved.sealImageBase64),
            hasSignature: Boolean(saved.signatureImageBase64),
            inheritedOfficialSeal: Boolean(saved.inheritedOfficialSeal),
            sealWidthMm: saved.sealWidthMm,
            sealHeightMm: saved.sealHeightMm,
            signatureWidthMm: saved.signatureWidthMm,
            signatureHeightMm: saved.signatureHeightMm,
            updatedAt: saved.updatedAt,
          });
          return;
        }
      }

      // 7. Unconfirmed Export Document Drafts CRUD
      const draftsListMatch = pathname.match(/^\/api\/companies\/([^/]+)\/drafts$/);
      if (draftsListMatch) {
        const actor = await authorizeCompanyAccess(req, decodeURIComponent(draftsListMatch[1]));
        if (req.method === 'GET') {
          const drafts = await backend.listDrafts(actor.companyId);
          sendJson(res, 200, { ok: true, companyId: actor.companyId, drafts });
          return;
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          const rawBundle = (body.bundle || {}) as Partial<ExportBundle>;
          const normalized = normalizeExportBundle({ ...rawBundle, companyId: actor.companyId });
          const saved = await backend.saveDraft({
            companyId: actor.companyId,
            draftId: typeof body.id === 'string' ? body.id : undefined,
            title: typeof body.title === 'string' ? body.title : undefined,
            bundle: normalized,
            actor: { uid: actor.uid, name: actor.name },
          });
          sendJson(res, 200, {
            ok: true,
            draft: saved,
            totals: calculateTotalsAndChecks(saved.bundle),
          });
          return;
        }
      }

      const draftItemMatch = pathname.match(/^\/api\/companies\/([^/]+)\/drafts\/([^/]+)$/);
      if (draftItemMatch) {
        const actor = await authorizeCompanyAccess(req, decodeURIComponent(draftItemMatch[1]));
        const draftId = decodeURIComponent(draftItemMatch[2]);
        if (req.method === 'GET') {
          const draft = await backend.getDraft(actor.companyId, draftId);
          if (!draft) {
            sendJson(res, 404, { error: '미확정 수출서류 초안을 찾을 수 없습니다.' });
            return;
          }
          sendJson(res, 200, {
            ok: true,
            draft,
            totals: calculateTotalsAndChecks(draft.bundle),
          });
          return;
        }
        if (req.method === 'DELETE') {
          const deleted = await backend.deleteDraft(actor.companyId, draftId);
          sendJson(res, 200, { ok: true, deleted });
          return;
        }
      }

      // 8. Parse Uploaded XTO_Export_자동화 Excel (.xlsx base64)
      if (req.method === 'POST' && pathname === '/api/xlsx/parse') {
        const body = await readJsonBody(req);
        const actor = await authorizeCompanyAccess(
          req,
          String(body.companyId || req.headers['x-company-id'] || 'DEMO_COMPANY'),
        );
        const base64 = String(body.fileBase64 || '')
          .replace(/^data:[^;]+;base64,/i, '')
          .trim();
        if (!base64) {
          sendJson(res, 400, { error: '업로드할 Excel 파일(fileBase64)이 필요합니다.' });
          return;
        }
        const parsed = await parseXtoWorkbook(Buffer.from(base64, 'base64'), actor.companyId);
        if (parsed.extractedSealBase64 || parsed.extractedSignatureBase64) {
          await backend.saveBranding(actor.companyId, {
            sealImageBase64: parsed.extractedSealBase64,
            signatureImageBase64: parsed.extractedSignatureBase64,
          });
        }
        const totals = calculateTotalsAndChecks(parsed.bundle);
        sendJson(res, 200, {
          ok: true,
          bundle: parsed.bundle,
          totals,
          extractedBranding: {
            hasSeal: Boolean(parsed.extractedSealBase64),
            hasSignature: Boolean(parsed.extractedSignatureBase64),
          },
        });
        return;
      }

      // 9. Generate 7-Sheet XTO Export Automation .xlsx
      if (req.method === 'POST' && pathname === '/api/documents/xlsx') {
        const body = await readJsonBody(req);
        const rawBundle = (body.bundle || body) as Partial<ExportBundle>;
        const actor = await authorizeCompanyAccess(
          req,
          String(rawBundle.companyId || req.headers['x-company-id'] || 'DEMO_COMPANY'),
        );
        const bundle = normalizeExportBundle({ ...rawBundle, companyId: actor.companyId });
        const branding = await backend.getBranding(actor.companyId);
        const xlsxBuf = await buildExportWorkbook(bundle, branding);
        const fileName = `Export_${bundle.terms.invoiceNo.replace(/[^A-Za-z0-9_-]/g, '_')}.xlsx`;
        if (body.responseFormat === 'base64') {
          sendJson(res, 200, {
            ok: true,
            filename: fileName,
            base64: xlsxBuf.toString('base64'),
          });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(xlsxBuf);
        return;
      }

      // 10. Generate A4 Export PDF (OFFER | PI | CI | PL | ALL)
      if (req.method === 'POST' && pathname === '/api/documents/pdf') {
        const body = await readJsonBody(req);
        const rawBundle = (body.bundle || {}) as Partial<ExportBundle>;
        const actor = await authorizeCompanyAccess(
          req,
          String(rawBundle.companyId || req.headers['x-company-id'] || 'DEMO_COMPANY'),
        );
        const rawDocType = String(body.docType || 'CI').toUpperCase();
        const docType: ExportDocType = ['OFFER', 'PI', 'CI', 'PL', 'ALL'].includes(rawDocType)
          ? (rawDocType as ExportDocType)
          : 'CI';
        const bundle = normalizeExportBundle({ ...rawBundle, companyId: actor.companyId });
        const branding = await backend.getBranding(actor.companyId);
        const pdfBuf = await renderExportPdf(bundle, docType, branding);
        const fileName = `${docType}_${bundle.terms.invoiceNo.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
        if (body.responseFormat === 'base64') {
          sendJson(res, 200, {
            ok: true,
            filename: fileName,
            base64: pdfBuf.toString('base64'),
          });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(pdfBuf);
        return;
      }

      // Static Web Studio UI
      if (req.method === 'GET') {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const resolved = path.resolve(publicDir, relPath);
        if (
          resolved.startsWith(path.resolve(publicDir)) &&
          fs.existsSync(resolved) &&
          fs.statSync(resolved).isFile()
        ) {
          const ext = path.extname(resolved).toLowerCase();
          res.writeHead(200, {
            'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'SAMEORIGIN',
          });
          fs.createReadStream(resolved).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { error: '요청한 경로를 찾을 수 없습니다.' });
    } catch (error) {
      const status =
        typeof (error as { status?: number })?.status === 'number'
          ? (error as { status: number }).status
          : 400;
      const message =
        error instanceof Error ? error.message : '요청 처리 중 오류가 발생했습니다.';
      sendJson(res, status, { error: message });
    }
  }

  const server = http.createServer((req, res) => {
    void handleRequest(req, res);
  });

  return { server, handleRequest, brandingStore, inventoryStore };
}
