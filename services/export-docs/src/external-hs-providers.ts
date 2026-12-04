import { GoogleGenAI } from '@google/genai';
import { formatHskCode, isValidHsCode, normalizeHsDigits } from './hs-catalog.js';
import type { HsCategory, HsSuggestion } from './types.js';

const CLIP_BASE_URL = 'https://unipass.customs.go.kr/clip/index.do';
const DEFAULT_CUSTOMS_API_URL =
  'https://apis.data.go.kr/1220000/retrieveHsSgn/getHsSgn';

export interface ExternalHsConfig {
  customsApiKey?: string;
  customsApiUrl?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  openRouterApiKey?: string;
  openRouterModel?: string;
  fetchImpl?: typeof fetch;
  geminiRunner?: (prompt: string, schema: Record<string, unknown>) => Promise<string>;
}

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  if (!m) return '';
  return m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function inferCategoryFromChapter(chapter: string): Exclude<HsCategory, 'ALL'> {
  const ch = Number(chapter);
  if (ch === 33 || ch === 34) return 'COSMETICS';
  if ((ch >= 61 && ch <= 65) || ch === 42) return 'FOOTWEAR_APPAREL';
  if (ch === 30 || ch === 90) return 'MEDICAL_AESTHETIC';
  if (ch === 85) return 'ELECTRONIC_PARTS_IT';
  if (ch === 84) return 'CONSTRUCTION_MACHINERY';
  return 'HOME_APPLIANCES';
}

/**
 * Tier 2: Korea Customs Service Public Data Portal (data.go.kr) OpenAPI Connector.
 * Supports both XML (<item><hsSgn>...</hsSgn><korePrnm>...</korePrnm>...) and JSON responses.
 */
export async function searchCustomsOpenApi(
  query: string,
  config: ExternalHsConfig = {},
): Promise<HsSuggestion[]> {
  const apiKey = (config.customsApiKey ?? process.env.CUSTOMS_HS_API_KEY ?? '').trim();
  const trimmed = String(query || '').trim();
  if (!apiKey || !trimmed) return [];

  const fetchFn = config.fetchImpl ?? fetch;
  const baseUrl = (config.customsApiUrl ?? process.env.CUSTOMS_HS_API_URL ?? DEFAULT_CUSTOMS_API_URL).trim();
  const digits = normalizeHsDigits(trimmed);

  const url = new URL(baseUrl);
  url.searchParams.set('serviceKey', apiKey);
  if (digits.length >= 2) {
    url.searchParams.set('hsSgn', digits.slice(0, 10));
  } else {
    url.searchParams.set('korePrnm', trimmed);
  }
  url.searchParams.set('numOfRows', '8');
  url.searchParams.set('pageNo', '1');

  try {
    const res = await fetchFn(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json, application/xml, text/xml' },
    });
    if (!res.ok) return [];
    const text = await res.text();

    const rawItems: Array<{
      hsSgn: string;
      korePrnm: string;
      englPrnm: string;
      qtyUt: string;
    }> = [];

    if (text.trim().startsWith('{')) {
      const json = JSON.parse(text) as Record<string, unknown>;
      const list =
        ((json.response as Record<string, unknown>)?.body as Record<string, unknown>)?.items ??
        json.items ??
        json.data;
      const arr = Array.isArray(list)
        ? list
        : Array.isArray((list as Record<string, unknown>)?.item)
          ? ((list as Record<string, unknown>).item as unknown[])
          : [];
      for (const row of arr) {
        const r = row as Record<string, unknown>;
        rawItems.push({
          hsSgn: String(r.hsSgn ?? r.hsCode ?? ''),
          korePrnm: String(r.korePrnm ?? r.nameKo ?? ''),
          englPrnm: String(r.englPrnm ?? r.nameEn ?? ''),
          qtyUt: String(r.qtyUt ?? r.unit ?? 'EA'),
        });
      }
    } else {
      for (const m of text.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
        const block = m[1];
        rawItems.push({
          hsSgn: extractXmlTag(block, 'hsSgn'),
          korePrnm: extractXmlTag(block, 'korePrnm'),
          englPrnm: extractXmlTag(block, 'englPrnm'),
          qtyUt: extractXmlTag(block, 'qtyUt') || 'EA',
        });
      }
    }

    const suggestions: HsSuggestion[] = [];
    for (const item of rawItems) {
      if (!isValidHsCode(item.hsSgn)) continue;
      const cleanDigits = normalizeHsDigits(item.hsSgn);
      const formatted = formatHskCode(cleanDigits);
      const chapter = cleanDigits.slice(0, 2);
      suggestions.push({
        hsCode: formatted,
        hs6: cleanDigits.slice(0, 6),
        chapter,
        heading: cleanDigits.slice(0, 4),
        category: inferCategoryFromChapter(chapter),
        nameKo: item.korePrnm || formatted,
        nameEn: item.englPrnm || item.korePrnm || formatted,
        defaultUnit: (item.qtyUt || 'EA').toUpperCase(),
        keywords: [trimmed],
        checkPoint: '관세청 공공데이터포털 OpenAPI 실시간 조회 세번 (수출신고 전 요건·세율 최종 확인)',
        score: 95,
        confidence: 'HIGH',
        matchedTerms: [trimmed],
        clipUrl: CLIP_BASE_URL,
        source: 'CUSTOMS_OPEN_API',
      });
    }
    return suggestions;
  } catch {
    return [];
  }
}

const HS_ASSIST_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      description: 'Top 1 to 3 Korean HSK 10-digit tariff code recommendations.',
      items: {
        type: 'object',
        properties: {
          hsCode: {
            type: 'string',
            description: '10-digit Korean HSK code formatted as XXXX.XX.XXXX (WCO 6-digit + 4-digit Korea extension).',
          },
          nameKo: {
            type: 'string',
            description: 'Official-style Korean tariff description.',
          },
          nameEn: {
            type: 'string',
            description: 'English commercial/tariff description suitable for Commercial Invoice.',
          },
          defaultUnit: {
            type: 'string',
            description: 'Standard export unit such as EA, PCS, PR, SET, KG, UNIT, BOX, VIAL.',
          },
          confidence: {
            type: 'string',
            enum: ['HIGH', 'MEDIUM', 'REVIEW'],
          },
          reasoning: {
            type: 'string',
            description: 'Concise Korean explanation of why this chapter/heading/subheading applies.',
          },
          checkPoint: {
            type: 'string',
            description: 'Key material, function, or regulatory verification point in Korean.',
          },
        },
        required: [
          'hsCode',
          'nameKo',
          'nameEn',
          'defaultUnit',
          'confidence',
          'reasoning',
          'checkPoint',
        ],
      },
    },
  },
  required: ['candidates'],
};

/**
 * Tier 3: Gemini AI Assisted HS Code Recommendation (Structured JSON Output via @google/genai >= 3.5).
 */
export async function recommendHsWithGemini(
  params: {
    query: string;
    specification?: string;
    material?: string;
    usage?: string;
    category?: HsCategory;
  },
  config: ExternalHsConfig = {},
): Promise<{ enabled: boolean; model: string; suggestions: HsSuggestion[] }> {
  const query = String(params.query || '').trim().slice(0, 200);
  const geminiModel = (
    config.geminiModel ??
    process.env.GEMINI_HS_MODEL ??
    'gemini-4-hydrogen'
  ).trim();
  const apiKey = (
    config.geminiApiKey ??
    process.env.GEMINI_API_KEY ??
    process.env.Gemini_API_Key ??
    ''
  ).trim();
  const openRouterKey = (
    config.openRouterApiKey ??
    process.env.OPENROUTER_API_KEY ??
    process.env.OpenRouter_API_Key ??
    ''
  ).trim();
  const openRouterModel = (
    config.openRouterModel ??
    process.env.OPENROUTER_HS_MODEL ??
    'openai/gpt-4o-mini'
  ).trim();

  const anyConfigured = Boolean(apiKey || openRouterKey || config.geminiRunner);
  if (!query || !anyConfigured) {
    return { enabled: anyConfigured, model: geminiModel, suggestions: [] };
  }

  const prompt = [
    '당신은 대한민국 관세사 및 WCO HS 2022 / 한국 HSK 10단위 품목분류 전문가입니다.',
    '아래 수출 상품 정보를 분석하여 가장 적합한 대한민국 HSK 10자리 세번(XXXX.XX.XXXX) 후보를 정확도 순으로 최대 3개 추천하세요.',
    '반드시 WCO 국제공통 6단위(류·호·소호) 원칙(재질·용도·작동원리·가공도)을 준수하고, 실무자가 수출신고 전 확인해야 할 분기 기준(checkPoint)을 명시하세요.',
    '응답은 반드시 {"candidates":[{"hsCode":"XXXX.XX.XXXX","nameKo":"...","nameEn":"...","defaultUnit":"EA","confidence":"HIGH","reasoning":"...","checkPoint":"..."}]} 형태의 JSON 객체만 출력하세요.',
    `상품명: ${query}`,
    params.specification ? `규격/모델: ${String(params.specification).slice(0, 160)}` : '',
    params.material ? `주요 재질/성분: ${String(params.material).slice(0, 140)}` : '',
    params.usage ? `용도/기능: ${String(params.usage).slice(0, 140)}` : '',
    params.category && params.category !== 'ALL' ? `산업군 힌트: ${params.category}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  let rawJson = '';
  let activeModel = geminiModel;

  if (config.geminiRunner) {
    try {
      rawJson = await config.geminiRunner(prompt, HS_ASSIST_JSON_SCHEMA);
    } catch {
      rawJson = '';
    }
  } else {
    if (apiKey) {
      try {
        const client = apiKey.startsWith('AQ.')
          ? new GoogleGenAI({ vertexai: true, apiKey })
          : new GoogleGenAI({ apiKey });
        const interaction = await client.interactions.create({
          model: geminiModel,
          input: prompt,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: HS_ASSIST_JSON_SCHEMA,
          },
        });
        rawJson = interaction.output_text ?? '';
      } catch {
        rawJson = '';
      }
    }

    if (!rawJson && openRouterKey) {
      try {
        const fetchFn = config.fetchImpl ?? fetch;
        const orRes = await fetchFn('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(12000),
          headers: {
            Authorization: `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: openRouterModel,
            response_format: { type: 'json_object' },
            messages: [{ role: 'user', content: prompt }],
          }),
        });
        if (orRes.ok) {
          const orJson = (await orRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          rawJson = orJson.choices?.[0]?.message?.content ?? '';
          activeModel = openRouterModel;
        }
      } catch {
        rawJson = '';
      }
    }
  }

  if (!rawJson) {
    return { enabled: false, model: activeModel, suggestions: [] };
  }

  let parsed: {
    candidates?: Array<{
      hsCode: string;
      nameKo: string;
      nameEn: string;
      defaultUnit: string;
      confidence: 'HIGH' | 'MEDIUM' | 'REVIEW';
      reasoning: string;
      checkPoint: string;
    }>;
  } = {};
  try {
    parsed = JSON.parse(rawJson) as typeof parsed;
  } catch {
    return { enabled: false, model: activeModel, suggestions: [] };
  }

  const suggestions: HsSuggestion[] = [];
  for (const [idx, cand] of (parsed.candidates || []).slice(0, 3).entries()) {
    const digits = normalizeHsDigits(cand.hsCode);
    const padded =
      digits.length >= 6 && digits.length < 10 ? digits.padEnd(10, '0') : digits.slice(0, 10);
    if (!isValidHsCode(padded)) continue;
    const chapter = padded.slice(0, 2);
    suggestions.push({
      hsCode: formatHskCode(padded),
      hs6: padded.slice(0, 6),
      chapter,
      heading: padded.slice(0, 4),
      category: inferCategoryFromChapter(chapter),
      nameKo: String(cand.nameKo || '').slice(0, 200),
      nameEn: String(cand.nameEn || '').slice(0, 200),
      defaultUnit: String(cand.defaultUnit || 'EA').trim().toUpperCase().slice(0, 12),
      keywords: [query],
      checkPoint: String(cand.checkPoint || '').slice(0, 240),
      reasoning: String(cand.reasoning || '').slice(0, 300),
      score: 92 - idx * 6,
      confidence: ['HIGH', 'MEDIUM', 'REVIEW'].includes(cand.confidence)
        ? cand.confidence
        : 'MEDIUM',
      matchedTerms: [query],
      clipUrl: CLIP_BASE_URL,
      source: 'GEMINI_AI_ASSIST',
    });
  }

  return { enabled: true, model: activeModel, suggestions };
}
