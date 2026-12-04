import { formatHskCode, isValidHsCode, searchHsCatalog } from './hs-catalog.js';
import type { ErpHsMapping, ErpInventoryItemInput, HsSuggestion } from './types.js';

const COMPANY_ID_PATTERN = /^[A-Za-z0-9_-]{2,64}$/;

export function assertValidCompanyId(companyId: string): string {
  const trimmed = String(companyId || '').trim();
  if (!COMPANY_ID_PATTERN.test(trimmed)) {
    throw new Error('유효하지 않은 companyId 형식입니다.');
  }
  return trimmed;
}

export interface InventoryHsRecommendation {
  item: ErpInventoryItemInput;
  savedMapping: ErpHsMapping | null;
  recommendedHsCode: string;
  recommendedUnit: string;
  confidence: HsSuggestion['confidence'] | 'CONFIRMED';
  candidates: HsSuggestion[];
}

export class CompanyInventoryHsStore {
  private readonly store = new Map<string, Map<string, ErpHsMapping>>();

  private bucket(companyId: string): Map<string, ErpHsMapping> {
    const validId = assertValidCompanyId(companyId);
    let companyMap = this.store.get(validId);
    if (!companyMap) {
      companyMap = new Map<string, ErpHsMapping>();
      this.store.set(validId, companyMap);
    }
    return companyMap;
  }

  saveMapping(input: Omit<ErpHsMapping, 'updatedAt'>): ErpHsMapping {
    const companyId = assertValidCompanyId(input.companyId);
    const itemId = String(input.itemId || '').trim();
    if (!itemId || itemId.length > 120) {
      throw new Error('유효한 재고 품목 식별자(itemId)가 필요합니다.');
    }
    if (!isValidHsCode(input.hsCode)) {
      throw new Error('HS Code는 유효한 6자리 또는 HSK 10자리 숫자여야 합니다.');
    }
    const record: ErpHsMapping = {
      companyId,
      itemId,
      itemCode: String(input.itemCode || '').trim().slice(0, 60),
      itemName: String(input.itemName || '').trim().slice(0, 140),
      hsCode: formatHskCode(input.hsCode),
      exportDescriptionEn: String(input.exportDescriptionEn || input.itemName || '').trim().slice(0, 200),
      defaultUnit: String(input.defaultUnit || 'EA').trim().toUpperCase().slice(0, 20),
      defaultUnitPriceUsd: Math.max(0, Number(input.defaultUnitPriceUsd) || 0),
      pcsPerBox: input.pcsPerBox && input.pcsPerBox > 0 ? Number(input.pcsPerBox) : undefined,
      unitNetWeightKg: input.unitNetWeightKg && input.unitNetWeightKg >= 0 ? Number(input.unitNetWeightKg) : undefined,
      unitGrossWeightKg: input.unitGrossWeightKg && input.unitGrossWeightKg >= 0 ? Number(input.unitGrossWeightKg) : undefined,
      lengthCm: input.lengthCm && input.lengthCm > 0 ? Number(input.lengthCm) : undefined,
      widthCm: input.widthCm && input.widthCm > 0 ? Number(input.widthCm) : undefined,
      heightCm: input.heightCm && input.heightCm > 0 ? Number(input.heightCm) : undefined,
      updatedAt: new Date().toISOString(),
    };
    this.bucket(companyId).set(itemId, record);
    return record;
  }

  listMappings(companyId: string): ErpHsMapping[] {
    const validId = assertValidCompanyId(companyId);
    const map = this.store.get(validId);
    return map ? [...map.values()] : [];
  }

  suggestForItems(companyId: string, items: ErpInventoryItemInput[]): InventoryHsRecommendation[] {
    const validId = assertValidCompanyId(companyId);
    const map = this.store.get(validId);

    return items.slice(0, 200).map(item => {
      const savedMapping = map?.get(item.id) ?? null;
      const queryText = [item.name, item.specification, item.group, item.code].filter(Boolean).join(' ');
      const candidates = searchHsCatalog(queryText, { limit: 4 });
      const top = candidates[0];
      return {
        item,
        savedMapping,
        recommendedHsCode: savedMapping?.hsCode ?? top?.hsCode ?? '',
        recommendedUnit: savedMapping?.defaultUnit ?? item.unit?.toUpperCase() ?? top?.defaultUnit ?? 'EA',
        confidence: savedMapping ? 'CONFIRMED' : (top?.confidence ?? 'REVIEW'),
        candidates,
      };
    });
  }
}
