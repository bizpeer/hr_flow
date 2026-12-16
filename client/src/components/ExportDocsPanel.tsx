import {ExportPriceInput} from './ErpDecimalInput';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Boxes, CheckCircle2, Download, ExternalLink, Eye, FileSpreadsheet,
  FileText, Plus, RefreshCw, Save, Search, Sparkles, Stamp, Trash2, X,
} from 'lucide-react';
import {
  exportDocsApi,
  type ExportBrandingMeta,
  type ExportBundle,
  type ExportDocType,
  type ExportDraftSummary,
  type ExportErpItemEntry,
  type ExportErpPartner,
  type ExportHsSuggestion,
  type ExportSavedDefaults,
} from '../services/exportDocsClient';

function todayIso(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function emptyBundle(companyId: string, companyName = ''): ExportBundle {
  const date = todayIso();
  const compact = date.replace(/-/g, '');
  return {
    companyId,
    shipper: {
      companyName: companyName || '',
      addressLine1: '',
      addressLine2: 'Republic of Korea',
      telFax: '',
      signerName: '',
      signerTitle: 'CEO',
      taxId: '',
    },
    consignee: {
      companyName: '',
      addressLine1: '',
      addressLine2: '',
      telFax: '',
      destination: '',
      contactAttn: '',
    },
    bank: {
      bankName: '',
      bankAddress: 'SEOUL, REPUBLIC OF KOREA',
      swiftCode: '',
      accountNo: '',
      beneficiary: companyName || '',
    },
    terms: {
      offerNo: `OF-${compact}-001`,
      offerDate: date,
      proformaNo: `PI-${compact}-001`,
      proformaDate: date,
      invoiceNo: `CI-${compact}-001`,
      invoiceDate: date,
      notifyParty: 'Same as Consignee',
      lcNoAndDate: '',
      lcIssuingBank: '',
      buyerPoNo: '',
      currency: 'USD',
      deliveryTerm: 'FOB Incheon, Korea',
      paymentTerm: 'US Dollar T/T in Advance',
      portOfLoading: 'Incheon, Korea',
      finalDestination: '',
      departureDate: date,
      carrier: 'DHL / Air Cargo',
      countryOfOrigin: 'Republic of Korea',
      shipmentLeadTime: 'Within 15 days after receipt of payment',
      offerValidity: 'Within 15 days from issued date',
      packingSpec: 'Export standard carton packing',
      inspectionTerm: "Manufacturer's inspection to be final",
      remarks: 'All goods are brand new.',
    },
    items: [
      {
        itemType: 'Goods',
        description: '',
        hsCode: '',
        unit: 'EA',
        quantity: 1,
        unitPrice: 0,
        shippingMarks: 'N/M',
        notes: '',
      },
    ],
    packing: [
      {
        cartonMarks: '1',
        presetName: 'Export Carton',
        description: 'Export Carton',
        hsCode: '',
        cartons: 1,
        unitNetWeightKg: 5,
        unitGrossWeightKg: 6,
        lengthCm: 40,
        widthCm: 35,
        heightCm: 30,
      },
    ],
  };
}

function triggerBase64Download(base64: string, filename: string, mimeType: string) {
  const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 3 * 1024 * 1024) {
      reject(new Error('이미지 크기는 3MB 이하여야 합니다.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

export function ExportDocsPanel({
  companyId,
  companyName,
}: {
  companyId: string;
  companyName: string;
}) {
  const [drafts, setDrafts] = useState<ExportDraftSummary[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string>('');
  const [draftTitle, setDraftTitle] = useState('');
  const [bundle, setBundle] = useState<ExportBundle>(() => emptyBundle(companyId, companyName));
  const [erpItems, setErpItems] = useState<ExportErpItemEntry[]>([]);
  const [erpPartners, setErpPartners] = useState<ExportErpPartner[]>([]);
  const [erpSearch, setErpSearch] = useState('');
  const [erpOpen, setErpOpen] = useState(false);

  const [hsQuery, setHsQuery] = useState('');
  const [hsMaterial, setHsMaterial] = useState('');
  const [hsCategory, setHsCategory] = useState('ALL');
  const [hsSuggestions, setHsSuggestions] = useState<ExportHsSuggestion[]>([]);
  const [hsBusy, setHsBusy] = useState(false);

  const [brandingOpen, setBrandingOpen] = useState(false);
  const [brandingMeta, setBrandingMeta] = useState<ExportBrandingMeta>({
    hasSeal: false,
    hasSignature: false,
    inheritedOfficialSeal: false,
    sealWidthMm: 45,
    sealHeightMm: 25,
    signatureWidthMm: 45,
    signatureHeightMm: 25,
    signatureDataUrl: undefined,
    savedDefaults: null,
  });
  const [pendingSigData, setPendingSigData] = useState<string | undefined>(undefined);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDocType, setPreviewDocType] = useState<Exclude<ExportDocType, 'ALL'>>('CI');
  const previewDialogRef = useRef<HTMLDialogElement | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previewTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mountedRef = useRef(true);

  const previewTabs: Array<{ id: Exclude<ExportDocType, 'ALL'>; label: string; heading: string }> = [
    { id: 'CI', label: 'Commercial Invoice', heading: 'COMMERCIAL INVOICE' },
    { id: 'PL', label: 'Packing List', heading: 'PACKING LIST' },
    { id: 'PI', label: 'Proforma Invoice', heading: 'PROFORMA INVOICE' },
    { id: 'OFFER', label: 'Offer Sheet', heading: 'OFFER SHEET' },
  ];

  function openPreview(docType: Exclude<ExportDocType, 'ALL'>, trigger?: HTMLButtonElement | null) {
    if (trigger) previewTriggerRef.current = trigger;
    setPreviewDocType(docType);
    setPreviewOpen(true);
  }

  function closePreview() {
    const dlg = previewDialogRef.current;
    if (dlg?.open) dlg.close();
    setPreviewOpen(false);
    previewTriggerRef.current?.focus();
  }

  useEffect(() => {
    const dlg = previewDialogRef.current;
    if (!dlg) return;
    if (previewOpen && !dlg.open) {
      dlg.showModal();
    } else if (!previewOpen && dlg.open) {
      dlg.close();
    }
  }, [previewOpen]);

  function handlePreviewTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % previewTabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + previewTabs.length) % previewTabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = previewTabs.length - 1;
    else return;
    e.preventDefault();
    setPreviewDocType(previewTabs[next].id);
    previewTabRefs.current[next]?.focus();
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [draftRes, erpRes, brandRes] = await Promise.all([
        exportDocsApi.listDrafts(companyId),
        exportDocsApi.loadErpBootstrap(companyId),
        exportDocsApi.getBranding(companyId),
      ]);
      if (!mountedRef.current) return;
      setDrafts(draftRes.drafts);
      setErpItems(erpRes.items);
      setErpPartners(erpRes.partners);
      setBrandingMeta(brandRes);

      // Populate default shipper, bank, and terms from saved export defaults first, then company profile
      const prof = erpRes.companyProfile;
      const saved = brandRes.savedDefaults;
      setBundle(prev => {
        if (prev.shipper.addressLine1 || prev.items[0]?.description) return prev;
        return {
          ...prev,
          shipper: {
            ...prev.shipper,
            companyName:
              saved?.shipper?.companyName ||
              prof.companyNameEn ||
              prof.companyNameKo ||
              prev.shipper.companyName,
            addressLine1:
              saved?.shipper?.addressLine1 ||
              prof.addressEn ||
              prof.address ||
              prev.shipper.addressLine1,
            addressLine2: saved?.shipper?.addressLine2 || prev.shipper.addressLine2,
            telFax: saved?.shipper?.telFax || prof.phone || prev.shipper.telFax,
            signerName:
              saved?.shipper?.signerName ||
              prof.representativeEn ||
              prof.representative ||
              prev.shipper.signerName,
            signerTitle: saved?.shipper?.signerTitle || prev.shipper.signerTitle,
            taxId: saved?.shipper?.taxId || prof.registrationNumber || prev.shipper.taxId,
          },
          bank: {
            ...prev.bank,
            bankName:
              saved?.bank?.bankName ||
              (prof.bankDetails ? prof.bankDetails.split('\n')[0].slice(0, 120) : '') ||
              prev.bank.bankName,
            bankAddress: saved?.bank?.bankAddress || prev.bank.bankAddress,
            swiftCode: saved?.bank?.swiftCode || prev.bank.swiftCode,
            accountNo: saved?.bank?.accountNo || prev.bank.accountNo,
            beneficiary:
              saved?.bank?.beneficiary ||
              saved?.shipper?.companyName ||
              prof.companyNameEn ||
              prof.companyNameKo ||
              prev.bank.beneficiary,
          },
          terms: {
            ...prev.terms,
            countryOfOrigin: saved?.terms?.countryOfOrigin || prev.terms.countryOfOrigin,
            deliveryTerm: saved?.terms?.deliveryTerm || prev.terms.deliveryTerm,
            paymentTerm: saved?.terms?.paymentTerm || prev.terms.paymentTerm,
            portOfLoading: saved?.terms?.portOfLoading || prev.terms.portOfLoading,
            departureDate: saved?.terms?.departureDate || prev.terms.departureDate,
            carrier: saved?.terms?.carrier || prev.terms.carrier,
            currency: saved?.terms?.currency || prev.terms.currency,
            remarks: saved?.terms?.remarks || prev.terms.remarks,
          },
        };
      });
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : '수출서류 서비스를 불러오지 못했습니다.');
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  async function runHsSearch(useAi: boolean) {
    if (!hsQuery.trim()) return;
    setHsBusy(true);
    setError('');
    try {
      if (useAi) {
        const res = await exportDocsApi.recommendHsAi(companyId, {
          query: hsQuery.trim(),
          material: hsMaterial.trim() || undefined,
        });
        if (mountedRef.current) {
          setHsSuggestions(res.results);
          setNotice(
            res.aiEnabled
              ? `Gemini AI(${res.model}) 및 관세청 HSK 통합 세번 추천 결과를 불러왔습니다.`
              : '내장 HSK 10단위 세번 추천 결과를 불러왔습니다.',
          );
        }
      } else {
        const res = await exportDocsApi.searchHs(companyId, hsQuery.trim(), hsCategory, false);
        if (mountedRef.current) setHsSuggestions(res.results);
      }
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : 'HS Code 조회 실패');
    } finally {
      if (mountedRef.current) setHsBusy(false);
    }
  }

  async function askAiForErpItem(entry: ExportErpItemEntry) {
    setHsBusy(true);
    setError('');
    try {
      const res = await exportDocsApi.recommendHsAi(companyId, {
        query: entry.item.name,
        specification: entry.item.specification,
      });
      const top = res.results[0];
      if (!top) {
        setNotice('추천 후보를 찾지 못했습니다. 품명을 구체적으로 검색해 주세요.');
        return;
      }
      await exportDocsApi.saveErpHsMapping(companyId, {
        itemId: entry.item.id,
        itemCode: entry.item.code,
        itemName: entry.item.name,
        hsCode: top.hsCode,
        exportDescriptionEn: top.nameEn.split('(')[0].trim() || entry.item.name,
        defaultUnit: entry.item.unit || top.defaultUnit,
        defaultUnitPriceUsd: entry.item.salePrice || 0,
      });
      if (!mountedRef.current) return;
      setErpItems(prev =>
        prev.map(row =>
          row.item.id === entry.item.id
            ? {
                ...row,
                recommendedHsCode: top.hsCode,
                confidence: 'CONFIRMED',
                savedMapping: {
                  hsCode: top.hsCode,
                  exportDescriptionEn: top.nameEn.split('(')[0].trim() || entry.item.name,
                  defaultUnit: entry.item.unit || top.defaultUnit,
                  defaultUnitPriceUsd: entry.item.salePrice || 0,
                },
              }
            : row,
        ),
      );
      setNotice(`[${entry.item.name}] 품목에 추천 HS Code(${top.hsCode})를 매핑·저장했습니다.`);
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : 'AI HS 추천 중 오류가 발생했습니다.');
    } finally {
      if (mountedRef.current) setHsBusy(false);
    }
  }

  function addItemToBundle(item: {
    description: string;
    hsCode: string;
    unit: string;
    unitPrice: number;
    erpItemId?: string;
    notes?: string;
  }) {
    setBundle(prev => {
      const nonBlank = prev.items.filter(row => row.description.trim().length > 0);
      return {
        ...prev,
        items: [
          ...nonBlank,
          {
            itemType: 'Goods',
            description: item.description,
            hsCode: item.hsCode,
            unit: item.unit || 'EA',
            quantity: 1,
            unitPrice: item.unitPrice || 0,
            shippingMarks: 'N/M',
            notes: item.notes || '',
            erpItemId: item.erpItemId,
          },
        ],
      };
    });
    setNotice(`수출 품목 행에 [${item.description}] 항목을 추가했습니다.`);
  }

  function applyErpPartner(partnerId: string) {
    const found = erpPartners.find(p => p.id === partnerId);
    if (!found) return;
    setBundle(prev => ({
      ...prev,
      consignee: {
        ...prev.consignee,
        companyName: found.name,
        addressLine1: found.address || '',
        addressLine2: found.country || '',
        telFax: found.phone || '',
        destination: found.country || '',
        contactAttn: found.contactName || '',
      },
      terms: {
        ...prev.terms,
        finalDestination: found.country || prev.terms.finalDestination,
      },
    }));
  }

  async function handleSaveDraft() {
    setBusy(true);
    setError('');
    try {
      const res = await exportDocsApi.saveDraft(companyId, {
        id: activeDraftId || undefined,
        title: draftTitle.trim() || undefined,
        bundle,
      });
      if (!mountedRef.current) return;
      setActiveDraftId(res.draft.id);
      setDraftTitle(res.draft.title);
      const list = await exportDocsApi.listDrafts(companyId);
      if (mountedRef.current) setDrafts(list.drafts);
      setNotice('미확정 수출서류 초안을 회사 보관함에 저장했습니다. (ERP 실물 재고 및 공문 번호에는 영향을 주지 않습니다.)');
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : '초안 저장 실패');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleOpenDraft(id: string) {
    setBusy(true);
    setError('');
    try {
      const res = await exportDocsApi.getDraft(companyId, id);
      if (!mountedRef.current) return;
      setActiveDraftId(res.draft.id);
      setDraftTitle(res.draft.title);
      setBundle(res.draft.bundle);
      setNotice(`[${res.draft.title}] 미확정 수출서류를 불러왔습니다.`);
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : '초안을 불러오지 못했습니다.');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleDeleteDraft(id: string, title: string) {
    if (!window.confirm(`[${title}] 미확정 수출서류를 삭제할까요?`)) return;
    setBusy(true);
    setError('');
    try {
      await exportDocsApi.deleteDraft(companyId, id);
      if (!mountedRef.current) return;
      if (activeDraftId === id) {
        setActiveDraftId('');
        setDraftTitle('');
        setBundle(emptyBundle(companyId, companyName));
      }
      setDrafts(prev => prev.filter(d => d.id !== id));
      setNotice('미확정 수출서류를 삭제했습니다.');
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : '삭제 실패');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  function createBundleWithSavedDefaults(): ExportBundle {
    const base = emptyBundle(companyId, companyName);
    const saved = brandingMeta.savedDefaults;
    if (!saved) return base;
    return {
      ...base,
      shipper: {
        ...base.shipper,
        ...(saved.shipper || {}),
      },
      bank: {
        ...base.bank,
        ...(saved.bank || {}),
      },
      terms: {
        ...base.terms,
        ...(saved.terms || {}),
      },
    };
  }

  async function handleSaveBranding() {
    setBusy(true);
    setError('');
    try {
      const updated = await exportDocsApi.saveBranding(companyId, {
        sealImageBase64: '',
        sealWidthMm: brandingMeta.signatureWidthMm,
        sealHeightMm: brandingMeta.signatureHeightMm,
        signatureImageBase64: pendingSigData,
        signatureWidthMm: brandingMeta.signatureWidthMm,
        signatureHeightMm: brandingMeta.signatureHeightMm,
      });
      if (!mountedRef.current) return;
      setBrandingMeta(updated);
      setPendingSigData(undefined);
      setNotice('수출서류 통합 서명·인장 파일 및 출력 크기 설정을 저장했습니다.');
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : '서명·인장 저장 실패');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleSaveDefaults() {
    setBusy(true);
    setError('');
    try {
      const defaultsPayload: ExportSavedDefaults = {
        shipper: { ...bundle.shipper },
        bank: { ...bundle.bank },
        terms: {
          countryOfOrigin: bundle.terms.countryOfOrigin,
          deliveryTerm: bundle.terms.deliveryTerm,
          paymentTerm: bundle.terms.paymentTerm,
          portOfLoading: bundle.terms.portOfLoading,
          departureDate: bundle.terms.departureDate,
          carrier: bundle.terms.carrier,
          currency: bundle.terms.currency,
          remarks: bundle.terms.remarks,
        },
      };
      const updated = await exportDocsApi.saveBranding(companyId, {
        savedDefaults: defaultsPayload,
      });
      if (!mountedRef.current) return;
      setBrandingMeta(updated);
      setNotice('수출자·송금은행·원산지 기본정보를 저장했습니다. 다음 문서 작성·추가 발급 시 자동으로 불러옵니다.');
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : '기본정보 저장 실패');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  function handleApplySavedDefaults() {
    const saved = brandingMeta.savedDefaults;
    if (!saved) {
      setError('저장된 회사 수출 기본정보가 없습니다. 먼저 아래 정보를 입력하고 [기본정보 저장]을 눌러 주세요.');
      return;
    }
    setError('');
    setBundle(prev => ({
      ...prev,
      shipper: {
        ...prev.shipper,
        ...(saved.shipper || {}),
      },
      bank: {
        ...prev.bank,
        ...(saved.bank || {}),
      },
      terms: {
        ...prev.terms,
        ...(saved.terms || {}),
      },
    }));
    setNotice('저장된 수출자·송금은행·원산지 기본정보를 현재 문서에 불러왔습니다.');
  }

  async function handleDownloadPdf(docType: ExportDocType, targetBundle = bundle) {
    setBusy(true);
    setError('');
    try {
      const res = await exportDocsApi.generatePdf(companyId, docType, targetBundle);
      triggerBase64Download(res.base64, res.filename, 'application/pdf');
      if (mountedRef.current) {
        setNotice(`${res.filename} A4 PDF를 다운로드했습니다. 실제 인장·서명 치수를 유지하려면 100% 실제 크기로 인쇄해 주세요.`);
      }
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : 'PDF 생성 실패');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleDownloadXlsx() {
    setBusy(true);
    setError('');
    try {
      const res = await exportDocsApi.generateXlsx(companyId, bundle);
      triggerBase64Download(
        res.base64,
        res.filename,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      if (mountedRef.current) setNotice(`${res.filename} (7개 시트 수식·인장/서명 포함) 파일을 다운로드했습니다.`);
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : 'Excel 생성 실패');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  // Live summary & validation checks
  const goodsSubtotal = bundle.items
    .filter(i => i.itemType === 'Goods')
    .reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);
  const shippingSubtotal = bundle.items
    .filter(i => i.itemType !== 'Goods')
    .reduce((sum, i) => sum + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);
  const grandTotal = goodsSubtotal + shippingSubtotal;
  const missingHsCount = bundle.items.filter(
    i => i.itemType === 'Goods' && i.description.trim() && i.hsCode.replace(/[^0-9]/g, '').length < 6,
  ).length;
  const totalNw = bundle.packing.reduce(
    (s, p) => s + (Number(p.cartons) || 0) * (Number(p.unitNetWeightKg) || 0),
    0,
  );
  const totalGw = bundle.packing.reduce(
    (s, p) => s + (Number(p.cartons) || 0) * (Number(p.unitGrossWeightKg) || 0),
    0,
  );
  const totalCbm = bundle.packing.reduce(
    (s, p) =>
      s +
      ((Number(p.cartons) || 0) *
        (Number(p.lengthCm) || 0) *
        (Number(p.widthCm) || 0) *
        (Number(p.heightCm) || 0)) /
        1_000_000,
    0,
  );

  const filteredErpItems = erpItems.filter(row =>
    `${row.item.code} ${row.item.name} ${row.item.specification || ''} ${row.recommendedHsCode}`
      .toLowerCase()
      .includes(erpSearch.trim().toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4 text-sm text-slate-700">
        <strong className="text-slate-900">미확정 수출서류(Offer · PI · CI · PL) 독립 생성 워크스페이스</strong>
        <p className="mt-1">
          이곳에서 생성·보관하는 수출서류는 <strong>미확정(Unconfirmed)</strong> 상태로 관리되며, 공문 발행번호를 소비하거나 ERP 실물 재고를 차감하지 않습니다. 회사 ERP 재고 목록과 거래처를 불러와 HS Code 추천·인장/서명 날인 A4 PDF 및 7시트 Excel을 즉시 출력할 수 있습니다.
        </p>
      </div>

      <div
        role="alert"
        aria-live="assertive"
        className={error ? 'rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800' : 'sr-only'}
      >
        {error}
      </div>
      <div
        role="status"
        aria-live="polite"
        className={notice ? 'rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800' : 'sr-only'}
      >
        {notice}
      </div>

      {/* 1. SAVED UNCONFIRMED EXPORT DRAFTS LIST */}
      <section className="ol-card space-y-4" aria-label="미확정 수출서류 목록">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900">미확정 수출서류 보관 목록 ({drafts.length})</h2>
            <p className="text-xs text-slate-600">저장된 수출 견적·송장·포장명세서 초안을 열거나 A4 미리보기 후 즉시 PDF로 출력합니다.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ol-primary min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              onClick={() => {
                setActiveDraftId('');
                setDraftTitle('');
                setBundle(createBundleWithSavedDefaults());
              }}
            >
              <Plus size={16} aria-hidden="true" />새 미확정 수출서류
            </button>
            <button
              type="button"
              className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              onClick={e => openPreview('CI', e.currentTarget)}
            >
              <Eye size={16} aria-hidden="true" />A4 서류 미리보기
            </button>
            <button
              type="button"
              className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              aria-expanded={erpOpen}
              onClick={() => setErpOpen(v => !v)}
            >
              <Boxes size={16} aria-hidden="true" />ERP 회사 재고 연동 ({erpItems.length})
            </button>
            <button
              type="button"
              className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              aria-expanded={brandingOpen}
              onClick={() => setBrandingOpen(v => !v)}
            >
              <Stamp size={16} aria-hidden="true" />인장·서명 설정
            </button>
            <button
              type="button"
              className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              onClick={() => void loadWorkspace()}
            >
              <RefreshCw size={16} aria-hidden="true" />새로고침
            </button>
          </div>
        </div>

        {drafts.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="p-3">상태</th>
                  <th className="p-3">문서 제목 · 번호</th>
                  <th className="p-3">바이어 (Consignee)</th>
                  <th className="p-3">총 청구액</th>
                  <th className="p-3">작성자 · 수정일</th>
                  <th className="p-3">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {drafts.map(d => (
                  <tr key={d.id} className={activeDraftId === d.id ? 'bg-indigo-50/60' : ''}>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          d.checkStatus === 'PASS'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        미확정 · {d.checkStatus === 'PASS' ? '검증완료' : 'HS확인'}
                      </span>
                    </td>
                    <td className="p-3">
                      <strong className="text-slate-900">{d.title}</strong>
                      <div className="text-xs text-slate-500">
                        {d.invoiceNo} · {d.invoiceDate} · 품목 {d.itemCount}건
                      </div>
                    </td>
                    <td className="p-3">{d.consigneeName}</td>
                    <td className="p-3 font-semibold whitespace-nowrap">
                      {d.currency} {d.grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-xs text-slate-500 whitespace-nowrap">
                      {d.creatorName} · {new Date(d.updatedAt).toLocaleDateString('ko-KR')}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="ol-button"
                          disabled={busy}
                          onClick={() => void handleOpenDraft(d.id)}
                        >
                          열기
                        </button>
                        <button
                          type="button"
                          className="ol-button text-red-700"
                          disabled={busy}
                          onClick={() => void handleDeleteDraft(d.id, d.title)}
                          aria-label={`${d.title} 삭제`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600">
            저장된 미확정 수출서류가 없습니다. 아래 양식에서 작성하거나 회사 ERP 재고를 연동해 저장하세요.
          </p>
        )}
      </section>

      {/* 2. UNIFIED STAMP & SIGNATURE SETTINGS DRAWER */}
      {brandingOpen && (
        <section className="ol-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                수출서류 통합 서명·인장 파일 등록 (단일 이미지)
              </h3>
              <p className="text-xs text-slate-600">
                영문 서명과 인장이 함께 들어 있는 <strong>하나의 이미지 파일</strong>을 등록합니다. 기본 출력 크기는{' '}
                <strong>45mm × 25mm</strong>이며 가로·세로를 자유롭게 조정할 수 있습니다. (현재 상태:{' '}
                <strong>{brandingMeta.hasSignature ? '등록됨' : '미등록'}</strong>)
              </p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <label className="ol-label">
                서명·인장 통합 이미지 (PNG/JPEG, 3MB 이하)
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  className="ol-input"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void fileToDataUrl(f)
                        .then(url => setPendingSigData(url))
                        .catch(err => setError(err instanceof Error ? err.message : '오류'));
                    }
                  }}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="ol-label">
                  가로 (mm, 기본 45)
                  <input
                    type="number"
                    min={5}
                    max={100}
                    step={0.5}
                    className="ol-input"
                    value={brandingMeta.signatureWidthMm}
                    onChange={e =>
                      setBrandingMeta(p => ({ ...p, signatureWidthMm: Number(e.target.value) || 45 }))
                    }
                  />
                </label>
                <label className="ol-label">
                  세로 (mm, 기본 25)
                  <input
                    type="number"
                    min={5}
                    max={100}
                    step={0.5}
                    className="ol-input"
                    value={brandingMeta.signatureHeightMm}
                    onChange={e =>
                      setBrandingMeta(p => ({ ...p, signatureHeightMm: Number(e.target.value) || 25 }))
                    }
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  className="ol-button text-xs"
                  onClick={() =>
                    setBrandingMeta(p => ({ ...p, signatureWidthMm: 45, signatureHeightMm: 25 }))
                  }
                >
                  기본 크기(45×25mm) 복원
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
              <p className="mb-2 text-xs font-semibold text-slate-600">
                출력 미리보기 ({brandingMeta.signatureWidthMm}mm × {brandingMeta.signatureHeightMm}mm)
              </p>
              {pendingSigData || brandingMeta.signatureDataUrl ? (
                <div className="flex min-h-[96px] items-center justify-center rounded-lg border border-slate-200 bg-white p-3">
                  <img
                    src={pendingSigData || brandingMeta.signatureDataUrl}
                    alt="등록된 수출 서명·인장 미리보기"
                    style={{
                      width: `${brandingMeta.signatureWidthMm}mm`,
                      height: `${brandingMeta.signatureHeightMm}mm`,
                      objectFit: 'contain',
                      maxWidth: '100%',
                    }}
                  />
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-slate-500">
                  서명·인장 통합 PNG 또는 JPEG 파일을 선택하면 이곳에 비율 미리보기가 표시됩니다.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ol-primary min-h-[40px]"
              disabled={busy}
              onClick={() => void handleSaveBranding()}
            >
              <Save size={16} aria-hidden="true" />통합 서명·인장 설정 저장
            </button>
            <button
              type="button"
              className="ol-button min-h-[40px]"
              onClick={() => setBrandingOpen(false)}
            >
              닫기
            </button>
          </div>
        </section>
      )}

      {/* 3. COMPANY ERP INVENTORY BRIDGE */}
      {erpOpen && (
        <section className="ol-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                회사 ERP 재고자산 목록 연계 ({erpItems.length}개 품목)
              </h3>
              <p className="text-xs text-slate-500">
                우리 회사의 ERP 품목을 선택해 추천 HSK 세번을 확인하거나 AI 정밀 추천으로 매핑한 뒤 수출서류 품목에 바로 반영합니다.
              </p>
            </div>
            <input
              type="search"
              placeholder="품목코드, 품목명, 규격, HS Code 검색..."
              className="ol-input max-w-xs"
              value={erpSearch}
              onChange={e => setErpSearch(e.target.value)}
            />
          </div>
          {filteredErpItems.length > 0 ? (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="p-2.5">품목코드</th>
                    <th className="p-2.5">품목명 · 규격</th>
                    <th className="p-2.5">추천/확정 HSK 10자리</th>
                    <th className="p-2.5">단위</th>
                    <th className="p-2.5">연계 작업</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredErpItems.slice(0, 60).map(entry => (
                    <tr key={entry.item.id}>
                      <td className="p-2.5 font-mono text-xs">{entry.item.code}</td>
                      <td className="p-2.5">
                        <strong>{entry.item.name}</strong>
                        {entry.item.specification && (
                          <span className="ml-1.5 text-xs text-slate-500">
                            ({entry.item.specification})
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-semibold text-indigo-700">
                        {entry.recommendedHsCode || '미지정'}{' '}
                        <span className="text-xs text-slate-500">({entry.confidence})</span>
                      </td>
                      <td className="p-2.5">{entry.recommendedUnit}</td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            className="ol-button"
                            disabled={hsBusy}
                            onClick={() => void askAiForErpItem(entry)}
                          >
                            <Sparkles size={14} />AI 세번매핑
                          </button>
                          <button
                            type="button"
                            className="ol-primary"
                            onClick={() =>
                              addItemToBundle({
                                description:
                                  entry.savedMapping?.exportDescriptionEn || entry.item.name,
                                hsCode: entry.recommendedHsCode,
                                unit: entry.recommendedUnit,
                                unitPrice:
                                  entry.savedMapping?.defaultUnitPriceUsd ||
                                  entry.item.salePrice ||
                                  0,
                                erpItemId: entry.item.id,
                                notes: entry.item.specification || '',
                              })
                            }
                          >
                            <Plus size={14} />품목 추가
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
              표시할 ERP 재고 품목이 없습니다.
            </p>
          )}
        </section>
      )}

      {/* 4. PRODUCT NAME -> HS CODE SEARCH + GEMINI AI ASSIST */}
      <section className="ol-card space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            상품명 기반 HS Code(HSK 10단위) 조회 및 Gemini AI 보조추천
          </h3>
          <p className="text-xs text-slate-500">
            화장품, 신발, 의류, 이어폰, 전자부품, 가전기기, 건설장비 등 국·영문 상품명과 재질/용도를 입력하면 적합한 HSK 10자리 세번을 제시합니다.
          </p>
        </div>
        <div className="grid gap-2 md:grid-cols-12">
          <select
            aria-label="산업군 분류"
            className="ol-input md:col-span-3"
            value={hsCategory}
            onChange={e => setHsCategory(e.target.value)}
          >
            <option value="ALL">전체 산업군</option>
            <option value="COSMETICS">화장품·뷰티</option>
            <option value="FOOTWEAR_APPAREL">신발·의류·잡화</option>
            <option value="AUDIO_CONSUMER_TECH">이어폰·음향·스마트기기</option>
            <option value="ELECTRONIC_PARTS_IT">전자부품·반도체·IT</option>
            <option value="HOME_APPLIANCES">가전·미용기기</option>
            <option value="MEDICAL_AESTHETIC">의료기기·소모품</option>
            <option value="CONSTRUCTION_MACHINERY">건설장비·산업기계</option>
          </select>
          <input
            type="search"
            placeholder="상품/제품명 (예: 스킨부스터, 런닝화, 면티셔츠, 무선이어폰, DRAM, 냉장고, 유압굴착기)"
            className="ol-input md:col-span-4"
            value={hsQuery}
            onChange={e => setHsQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runHsSearch(false);
              }
            }}
          />
          <input
            type="text"
            placeholder="재질·용도 힌트(선택, 예: 합성섬유 갑피 / 360도 회전)"
            className="ol-input md:col-span-3"
            value={hsMaterial}
            onChange={e => setHsMaterial(e.target.value)}
          />
          <div className="flex gap-1.5 md:col-span-2">
            <button
              type="button"
              className="ol-button flex-1 justify-center"
              disabled={hsBusy || !hsQuery.trim()}
              onClick={() => void runHsSearch(false)}
            >
              <Search size={15} />검색
            </button>
            <button
              type="button"
              className="ol-primary flex-1 justify-center"
              disabled={hsBusy || !hsQuery.trim()}
              onClick={() => void runHsSearch(true)}
            >
              <Sparkles size={15} />AI 추천
            </button>
          </div>
        </div>

        {hsSuggestions.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {hsSuggestions.map(item => (
              <article
                key={`${item.hsCode}-${item.source}`}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 text-sm flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-base text-indigo-700">{item.hsCode}</strong>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 border border-slate-200">
                    {item.source === 'GEMINI_AI_ASSIST'
                      ? 'AI 보조추천'
                      : item.source === 'CUSTOMS_OPEN_API'
                        ? '관세청 API'
                        : '표준 HSK'}{' '}
                    · {item.defaultUnit}
                  </span>
                </div>
                <p className="font-semibold text-slate-900">{item.nameKo}</p>
                <p className="text-xs text-slate-500">{item.nameEn}</p>
                {item.reasoning && (
                  <p className="rounded bg-indigo-50 p-2 text-xs text-indigo-900">{item.reasoning}</p>
                )}
                <p className="rounded bg-white p-2 text-xs text-slate-600 border border-slate-100">
                  확인사항: {item.checkPoint}
                </p>
                <div className="mt-auto flex gap-2 pt-2">
                  <button
                    type="button"
                    className="ol-primary flex-1 justify-center text-xs"
                    onClick={() =>
                      addItemToBundle({
                        description: item.nameEn.split('(')[0].trim() || item.nameKo,
                        hsCode: item.hsCode,
                        unit: item.defaultUnit,
                        unitPrice: 0,
                      })
                    }
                  >
                    <Plus size={14} />수출 품목에 선택 반영
                  </button>
                  <a
                    href={item.clipUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ol-button text-xs"
                  >
                    CLIP 확인<ExternalLink size={13} />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 5. EXPORT DOCUMENT EDITOR & A4 PDF / EXCEL GENERATOR */}
      <section className="ol-card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex-1 min-w-60">
            <label className="ol-label">
              미확정 수출서류 관리 제목 (내부 식별용)
              <input
                type="text"
                className="ol-input"
                placeholder="예: 2026-12 홍콩 바이어 스킨부스터 초도 견적"
                value={draftTitle}
                onChange={e => setDraftTitle(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
              총 청구액: {bundle.terms.currency}{' '}
              {grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
            <span
              className={`rounded-lg px-3 py-2 ${
                totalNw <= totalGw ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
              }`}
            >
              중량검증(N.W.≤G.W.): {totalNw <= totalGw ? 'PASS' : '확인필요'}
            </span>
            <span
              className={`rounded-lg px-3 py-2 ${
                missingHsCount === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
              }`}
            >
              HS Code: {missingHsCount === 0 ? 'PASS' : `누락 ${missingHsCount}건`}
            </span>
          </div>
        </div>

        {/* Saved Company Export Defaults Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="min-w-0 text-xs text-slate-600">
            <strong className="text-slate-900">수출자 · 송금은행 · 원산지 기본정보 관리</strong>
            <span className="ms-2">
              한 번 저장해 두면 새 문서 작성·수정·추가 발급 시 자동으로 불러옵니다.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ol-button min-h-[38px] text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              onClick={() => void handleSaveDefaults()}
            >
              <Save size={15} aria-hidden="true" />기본정보 저장
            </button>
            <button
              type="button"
              className="ol-button min-h-[38px] text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy || !brandingMeta.savedDefaults}
              onClick={handleApplySavedDefaults}
            >
              <RefreshCw size={15} aria-hidden="true" />저장된 기본정보 불러오기
            </button>
          </div>
        </div>

        {/* Parties & Terms */}
        <div className="grid gap-4 lg:grid-cols-3">
          <fieldset className="rounded-xl border border-slate-200 p-4 space-y-2.5">
            <legend className="px-2 text-sm font-bold text-slate-900">1. 수출자 (Shipper / Exporter)</legend>
            <label className="ol-label">
              영문 회사명
              <input
                className="ol-input"
                value={bundle.shipper.companyName}
                onChange={e =>
                  setBundle(p => ({ ...p, shipper: { ...p.shipper, companyName: e.target.value } }))
                }
              />
            </label>
            <label className="ol-label">
              영문 주소 1
              <input
                className="ol-input"
                value={bundle.shipper.addressLine1}
                onChange={e =>
                  setBundle(p => ({ ...p, shipper: { ...p.shipper, addressLine1: e.target.value } }))
                }
              />
            </label>
            <label className="ol-label">
              영문 주소 2
              <input
                className="ol-input"
                value={bundle.shipper.addressLine2}
                onChange={e =>
                  setBundle(p => ({ ...p, shipper: { ...p.shipper, addressLine2: e.target.value } }))
                }
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                서명권자 성명
                <input
                  className="ol-input"
                  value={bundle.shipper.signerName || ''}
                  onChange={e =>
                    setBundle(p => ({ ...p, shipper: { ...p.shipper, signerName: e.target.value } }))
                  }
                />
              </label>
              <label className="ol-label">
                직책 (Title)
                <input
                  className="ol-input"
                  value={bundle.shipper.signerTitle || ''}
                  onChange={e =>
                    setBundle(p => ({ ...p, shipper: { ...p.shipper, signerTitle: e.target.value } }))
                  }
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-slate-200 p-4 space-y-2.5">
            <legend className="px-2 text-sm font-bold text-slate-900">2. 수입자 (Consignee / Buyer)</legend>
            {erpPartners.length > 0 && (
              <label className="ol-label">
                ERP 등록 거래처에서 자동 채우기
                <select
                  className="ol-input"
                  defaultValue=""
                  onChange={e => applyErpPartner(e.target.value)}
                >
                  <option value="">거래처 선택 (선택사항)</option>
                  {erpPartners.map(pt => (
                    <option key={pt.id} value={pt.id}>
                      [{pt.country}] {pt.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="ol-label">
              바이어 회사명
              <input
                className="ol-input"
                value={bundle.consignee.companyName}
                onChange={e =>
                  setBundle(p => ({
                    ...p,
                    consignee: { ...p.consignee, companyName: e.target.value },
                  }))
                }
              />
            </label>
            <label className="ol-label">
              바이어 주소 1
              <input
                className="ol-input"
                value={bundle.consignee.addressLine1}
                onChange={e =>
                  setBundle(p => ({
                    ...p,
                    consignee: { ...p.consignee, addressLine1: e.target.value },
                  }))
                }
              />
            </label>
            <label className="ol-label">
              바이어 주소 2 · 연락처
              <input
                className="ol-input"
                value={bundle.consignee.addressLine2}
                onChange={e =>
                  setBundle(p => ({
                    ...p,
                    consignee: { ...p.consignee, addressLine2: e.target.value },
                  }))
                }
              />
            </label>
          </fieldset>

          <fieldset className="rounded-xl border border-slate-200 p-4 space-y-2.5">
            <legend className="px-2 text-sm font-bold text-slate-900">
              3. 문서번호 · 무역조건 · 외화계좌
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                CI / PL 문서번호
                <input
                  className="ol-input"
                  value={bundle.terms.invoiceNo}
                  onChange={e =>
                    setBundle(p => ({
                      ...p,
                      terms: {
                        ...p.terms,
                        invoiceNo: e.target.value,
                        proformaNo: `PI_${e.target.value}`,
                        offerNo: `OF_${e.target.value}`,
                      },
                    }))
                  }
                />
              </label>
              <label className="ol-label">
                발행일
                <input
                  type="date"
                  className="ol-input"
                  value={bundle.terms.invoiceDate}
                  onChange={e =>
                    setBundle(p => ({
                      ...p,
                      terms: {
                        ...p.terms,
                        invoiceDate: e.target.value,
                        proformaDate: e.target.value,
                        offerDate: e.target.value,
                      },
                    }))
                  }
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                통화
                <select
                  className="ol-input"
                  value={bundle.terms.currency}
                  onChange={e =>
                    setBundle(p => ({ ...p, terms: { ...p.terms, currency: e.target.value } }))
                  }
                >
                  {['USD', 'EUR', 'KRW', 'JPY', 'CNY', 'HKD'].map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ol-label">
                도착지 (Destination)
                <input
                  className="ol-input"
                  value={bundle.terms.finalDestination}
                  onChange={e =>
                    setBundle(p => ({
                      ...p,
                      terms: { ...p.terms, finalDestination: e.target.value },
                    }))
                  }
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                운송수단 (해상물류 / Air Cargo)
                <input
                  className="ol-input"
                  list="export-carrier-presets"
                  placeholder="예: Sea Freight / Air Cargo"
                  value={bundle.terms.carrier}
                  onChange={e =>
                    setBundle(p => ({
                      ...p,
                      terms: { ...p.terms, carrier: e.target.value },
                    }))
                  }
                />
                <datalist id="export-carrier-presets">
                  <option value="Sea Freight (Ocean Vessel)" />
                  <option value="Sea Freight (FCL)" />
                  <option value="Sea Freight (LCL)" />
                  <option value="Air Cargo" />
                  <option value="DHL / Air Cargo" />
                  <option value="FedEx / Air Cargo" />
                  <option value="UPS / Air Cargo" />
                  <option value="Sea & Air Combined" />
                </datalist>
              </label>
              <label className="ol-label">
                선적항 (Port of Loading)
                <input
                  className="ol-input"
                  list="export-pol-presets"
                  placeholder="예: Busan, Korea / Incheon, Korea"
                  value={bundle.terms.portOfLoading}
                  onChange={e =>
                    setBundle(p => ({
                      ...p,
                      terms: { ...p.terms, portOfLoading: e.target.value },
                    }))
                  }
                />
                <datalist id="export-pol-presets">
                  <option value="Busan, Korea" />
                  <option value="Incheon, Korea" />
                  <option value="Incheon Airport, Korea" />
                  <option value="Shanghai, China" />
                  <option value="Shenzhen, China" />
                </datalist>
              </label>
            </div>
            <div className="space-y-1.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                <label className="ol-label">
                  출발일 / 선적조건 (Departure · 날짜 또는 조건문)
                  <input
                    type="text"
                    className="ol-input"
                    list="export-departure-presets"
                    placeholder="예: Within 3 business days after L/C issuance"
                    value={bundle.terms.departureDate}
                    onChange={e =>
                      setBundle(p => ({
                        ...p,
                        terms: { ...p.terms, departureDate: e.target.value },
                      }))
                    }
                  />
                  <datalist id="export-departure-presets">
                    <option value="Within 3 business days after L/C issuance" />
                    <option value="Within 2 business days after payment receipt" />
                    <option value="Within 5 business days after payment receipt" />
                    <option value="Within 7 business days after L/C issuance" />
                    <option value="Within 15 days after receipt of payment" />
                    <option value="TBD" />
                  </datalist>
                </label>
                <label className="ol-label">
                  확정 날짜 선택 (달력)
                  <input
                    type="date"
                    className="ol-input"
                    value={
                      /^\d{4}-\d{2}-\d{2}$/.test(bundle.terms.departureDate)
                        ? bundle.terms.departureDate
                        : ''
                    }
                    onChange={e => {
                      if (e.target.value) {
                        setBundle(p => ({
                          ...p,
                          terms: { ...p.terms, departureDate: e.target.value },
                        }));
                      }
                    }}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className="ol-button min-h-[34px] text-xs"
                  onClick={() =>
                    setBundle(p => ({
                      ...p,
                      terms: {
                        ...p.terms,
                        departureDate: 'Within 3 business days after L/C issuance',
                      },
                    }))
                  }
                >
                  L/C 후 3영업일
                </button>
                <button
                  type="button"
                  className="ol-button min-h-[34px] text-xs"
                  onClick={() =>
                    setBundle(p => ({
                      ...p,
                      terms: {
                        ...p.terms,
                        departureDate: 'Within 2 business days after payment receipt',
                      },
                    }))
                  }
                >
                  송금확인 후 2영업일
                </button>
                <button
                  type="button"
                  className="ol-button min-h-[34px] text-xs"
                  onClick={() =>
                    setBundle(p => ({
                      ...p,
                      terms: { ...p.terms, departureDate: 'TBD' },
                    }))
                  }
                >
                  미정(TBD)
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                원산지 (Country of Origin)
                <input
                  className="ol-input"
                  list="export-origin-presets"
                  placeholder="예: Korea or China"
                  value={bundle.terms.countryOfOrigin}
                  onChange={e =>
                    setBundle(p => ({
                      ...p,
                      terms: { ...p.terms, countryOfOrigin: e.target.value },
                    }))
                  }
                />
                <datalist id="export-origin-presets">
                  <option value="Republic of Korea" />
                  <option value="Korea or China" />
                  <option value="China" />
                  <option value="Republic of Korea / China" />
                  <option value="Japan" />
                  <option value="United States" />
                  <option value="Vietnam" />
                </datalist>
              </label>
              <label className="ol-label">
                인도조건 (Incoterms)
                <input
                  className="ol-input"
                  placeholder="예: CIF, Hong Kong / FOB Incheon"
                  value={bundle.terms.deliveryTerm}
                  onChange={e =>
                    setBundle(p => ({ ...p, terms: { ...p.terms, deliveryTerm: e.target.value } }))
                  }
                />
              </label>
            </div>
            <label className="ol-label">
              결제조건 (Payment Term)
              <input
                className="ol-input"
                placeholder="예: US Dollar T/T in Advance"
                value={bundle.terms.paymentTerm}
                onChange={e =>
                  setBundle(p => ({ ...p, terms: { ...p.terms, paymentTerm: e.target.value } }))
                }
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                은행명 (Bank Name)
                <input
                  className="ol-input"
                  placeholder="예: KEB Hana Bank"
                  value={bundle.bank.bankName}
                  onChange={e =>
                    setBundle(p => ({ ...p, bank: { ...p.bank, bankName: e.target.value } }))
                  }
                />
              </label>
              <label className="ol-label">
                SWIFT / BIC 코드
                <input
                  className="ol-input"
                  placeholder="예: KOEXKRSE"
                  value={bundle.bank.swiftCode}
                  onChange={e =>
                    setBundle(p => ({ ...p, bank: { ...p.bank, swiftCode: e.target.value } }))
                  }
                />
              </label>
            </div>
            <label className="ol-label">
              은행 주소 (Bank Address)
              <input
                className="ol-input"
                placeholder="예: 35, Eulji-ro, Jung-gu, Seoul, Republic of Korea"
                value={bundle.bank.bankAddress}
                onChange={e =>
                  setBundle(p => ({ ...p, bank: { ...p.bank, bankAddress: e.target.value } }))
                }
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="ol-label">
                계좌번호 (Account No.)
                <input
                  className="ol-input"
                  placeholder="예: 289-910010-14338"
                  value={bundle.bank.accountNo}
                  onChange={e =>
                    setBundle(p => ({ ...p, bank: { ...p.bank, accountNo: e.target.value } }))
                  }
                />
              </label>
              <label className="ol-label">
                수취인 (Beneficiary)
                <input
                  className="ol-input"
                  placeholder="미입력 시 수출자 회사명"
                  value={bundle.bank.beneficiary}
                  onChange={e =>
                    setBundle(p => ({ ...p, bank: { ...p.bank, beneficiary: e.target.value } }))
                  }
                />
              </label>
            </div>
            <label className="ol-label">
              비고 (Remarks)
              <input
                className="ol-input"
                placeholder="예: All goods are brand new."
                value={bundle.terms.remarks}
                onChange={e =>
                  setBundle(p => ({ ...p, terms: { ...p.terms, remarks: e.target.value } }))
                }
              />
            </label>
          </fieldset>
        </div>

        {/* Line Items Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900">4. 수출 품목 내역 (Offer · PI · CI 공통 연동)</h4>
            <button
              type="button"
              className="ol-button"
              onClick={() =>
                setBundle(p => ({
                  ...p,
                  items: [
                    ...p.items,
                    {
                      itemType: 'Goods',
                      description: '',
                      hsCode: '',
                      unit: 'EA',
                      quantity: 1,
                      unitPrice: 0,
                      shippingMarks: 'N/M',
                      notes: '',
                    },
                  ],
                }))
              }
            >
              <Plus size={15} />품목 행 추가
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="p-2.5 w-28">구분</th>
                  <th className="p-2.5">영문 품목명 (Description)</th>
                  <th className="p-2.5 w-36">HS Code (10자리)</th>
                  <th className="p-2.5 w-20">단위</th>
                  <th className="p-2.5 w-24">수량</th>
                  <th className="p-2.5 w-28">단가</th>
                  <th className="p-2.5 w-28">금액</th>
                  <th className="p-2.5 w-14">삭제</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {bundle.items.map((row, idx) => {
                  const rowAmt = (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0);
                  return (
                    <tr key={idx}>
                      <td className="p-2">
                        <select
                          aria-label={`품목 ${idx + 1} 구분`}
                          className="ol-input"
                          value={row.itemType}
                          onChange={e =>
                            setBundle(p => ({
                              ...p,
                              items: p.items.map((r, i) =>
                                i === idx
                                  ? { ...r, itemType: e.target.value as 'Goods' | 'Shipping' | 'Other' }
                                  : r,
                              ),
                            }))
                          }
                        >
                          <option value="Goods">Goods</option>
                          <option value="Shipping">Shipping</option>
                          <option value="Other">Other</option>
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={`품목 ${idx + 1} 품명`}
                          className="ol-input"
                          placeholder="영문 상품명 입력"
                          value={row.description}
                          onChange={e =>
                            setBundle(p => ({
                              ...p,
                              items: p.items.map((r, i) =>
                                i === idx ? { ...r, description: e.target.value } : r,
                              ),
                            }))
                          }
                        />
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={`품목 ${idx + 1} HS Code`}
                          className="ol-input font-mono text-xs"
                          placeholder="3304.99.9000"
                          value={row.hsCode}
                          onChange={e =>
                            setBundle(p => ({
                              ...p,
                              items: p.items.map((r, i) =>
                                i === idx ? { ...r, hsCode: e.target.value } : r,
                              ),
                            }))
                          }
                        />
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={`품목 ${idx + 1} 단위`}
                          className="ol-input"
                          value={row.unit}
                          onChange={e =>
                            setBundle(p => ({
                              ...p,
                              items: p.items.map((r, i) =>
                                i === idx ? { ...r, unit: e.target.value } : r,
                              ),
                            }))
                          }
                        />
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={`품목 ${idx + 1} 수량`}
                          type="number"
                          min={0}
                          step="0.01"
                          className="ol-input"
                          value={row.quantity}
                          onChange={e =>
                            setBundle(p => ({
                              ...p,
                              items: p.items.map((r, i) =>
                                i === idx ? { ...r, quantity: Number(e.target.value) || 0 } : r,
                              ),
                            }))
                          }
                        />
                      </td>
                      <td className="p-2">
                        <ExportPriceInput
                          aria-label={`품목 ${idx + 1} 단가`}

                          min={0}
                          step="0.01"
                          className="ol-input"
                          value={row.unitPrice}
                          onValue={raw =>
                            setBundle(p => ({
                              ...p,
                              items: p.items.map((r, i) =>
                                i === idx ? { ...r, unitPrice: raw } : r,
                              ),
                            }))
                          }
                        />
                      </td>
                      <td className="p-2 font-semibold whitespace-nowrap">
                        {rowAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          className="ol-button text-red-700"
                          disabled={bundle.items.length <= 1}
                          onClick={() =>
                            setBundle(p => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))
                          }
                          aria-label={`품목 ${idx + 1} 삭제`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Packing Plan Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900">
              5. 패킹 리스트 박스·중량·부피 계획 (총 {totalGw.toFixed(1)} kg · {totalCbm.toFixed(4)} CBM)
            </h4>
            <button
              type="button"
              className="ol-button"
              onClick={() =>
                setBundle(p => ({
                  ...p,
                  packing: [
                    ...p.packing,
                    {
                      cartonMarks: String(p.packing.length + 1),
                      presetName: 'Export Carton',
                      description: 'Export Carton',
                      hsCode: '',
                      cartons: 1,
                      unitNetWeightKg: 5,
                      unitGrossWeightKg: 6,
                      lengthCm: 40,
                      widthCm: 35,
                      heightCm: 30,
                    },
                  ],
                }))
              }
            >
              <Plus size={15} />박스 행 추가
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="p-2.5 w-20">C/No.</th>
                  <th className="p-2.5">포장 품명</th>
                  <th className="p-2.5 w-32">HS Code</th>
                  <th className="p-2.5 w-20">박스수</th>
                  <th className="p-2.5 w-24">단위 N.W.</th>
                  <th className="p-2.5 w-24">단위 G.W.</th>
                  <th className="p-2.5 w-48">L × W × H (cm)</th>
                  <th className="p-2.5 w-14">삭제</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {bundle.packing.map((pk, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <input
                        className="ol-input"
                        value={pk.cartonMarks}
                        onChange={e =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.map((r, i) =>
                              i === idx ? { ...r, cartonMarks: e.target.value } : r,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-2">
                      <input
                        className="ol-input"
                        value={pk.description}
                        onChange={e =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.map((r, i) =>
                              i === idx
                                ? { ...r, description: e.target.value, presetName: e.target.value }
                                : r,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-2">
                      <input
                        className="ol-input font-mono text-xs"
                        value={pk.hsCode}
                        onChange={e =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.map((r, i) =>
                              i === idx ? { ...r, hsCode: e.target.value } : r,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={1}
                        className="ol-input"
                        value={pk.cartons}
                        onChange={e =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.map((r, i) =>
                              i === idx ? { ...r, cartons: Number(e.target.value) || 0 } : r,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        className="ol-input"
                        value={pk.unitNetWeightKg}
                        onChange={e =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.map((r, i) =>
                              i === idx ? { ...r, unitNetWeightKg: Number(e.target.value) || 0 } : r,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        className="ol-input"
                        value={pk.unitGrossWeightKg}
                        onChange={e =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.map((r, i) =>
                              i === idx
                                ? { ...r, unitGrossWeightKg: Number(e.target.value) || 0 }
                                : r,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td className="p-2">
                      <div className="grid grid-cols-3 gap-1">
                        {(['lengthCm', 'widthCm', 'heightCm'] as const).map(dim => (
                          <input
                            key={dim}
                            type="number"
                            min={0}
                            className="ol-input px-1.5 text-center"
                            value={pk[dim]}
                            onChange={e =>
                              setBundle(p => ({
                                ...p,
                                packing: p.packing.map((r, i) =>
                                  i === idx ? { ...r, [dim]: Number(e.target.value) || 0 } : r,
                                ),
                              }))
                            }
                          />
                        ))}
                      </div>
                    </td>
                    <td className="p-2">
                      <button
                        type="button"
                        className="ol-button text-red-700"
                        disabled={bundle.packing.length <= 1}
                        onClick={() =>
                          setBundle(p => ({
                            ...p,
                            packing: p.packing.filter((_, i) => i !== idx),
                          }))
                        }
                        aria-label={`패킹 ${idx + 1} 삭제`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Output & Save Action Bar */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            className="ol-primary min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleSaveDraft()}
          >
            <CheckCircle2 size={16} aria-hidden="true" />미확정 수출서류 저장
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={e => openPreview('CI', e.currentTarget)}
          >
            <Eye size={16} aria-hidden="true" />A4 서류 미리보기
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleDownloadPdf('CI')}
          >
            <Download size={16} aria-hidden="true" />Commercial Invoice (A4 PDF)
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleDownloadPdf('PL')}
          >
            <Download size={16} aria-hidden="true" />Packing List (A4 PDF)
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleDownloadPdf('PI')}
          >
            <FileText size={16} aria-hidden="true" />Proforma Invoice (PDF)
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleDownloadPdf('OFFER')}
          >
            <FileText size={16} aria-hidden="true" />Offer Sheet (PDF)
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleDownloadPdf('ALL')}
          >
            <Download size={16} aria-hidden="true" />4종 통합 세트 (A4 PDF)
          </button>
          <button
            type="button"
            className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            disabled={busy}
            onClick={() => void handleDownloadXlsx()}
          >
            <FileSpreadsheet size={16} aria-hidden="true" />7시트 Excel (.xlsx) 다운로드
          </button>
        </div>
      </section>

      {/* 6. NATIVE ACCESSIBLE A4 EXPORT DOCUMENT PREVIEW DIALOG */}
      <dialog
        ref={previewDialogRef}
        aria-labelledby="export-preview-title"
        onClose={() => {
          setPreviewOpen(false);
          previewTriggerRef.current?.focus();
        }}
        onClick={e => {
          if (e.target === previewDialogRef.current) closePreview();
        }}
        className="m-auto w-[min(960px,calc(100%-2rem))] max-h-[90dvh] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/50"
      >
        <div className="flex max-h-[90dvh] flex-col">
          {/* Dialog Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div className="min-w-0">
              <h2 id="export-preview-title" className="text-lg font-bold text-slate-900">
                미확정 수출서류 A4 미리보기
              </h2>
              <p className="text-xs text-slate-600">
                PDF 출력 전 문서 구성·품목 합계·중량·인장/서명 배치를 확인합니다. (방향키로 서류 유형 전환 가능)
              </p>
            </div>
            <button
              type="button"
              onClick={closePreview}
              aria-label="미리보기 닫기"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {/* Document Type Tablist (Roving tabindex + Arrow keys) */}
          <div
            role="tablist"
            aria-label="수출서류 양식 선택"
            className="flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50 px-6 py-3"
          >
            {previewTabs.map((tab, idx) => {
              const selected = previewDocType === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={el => {
                    previewTabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`preview-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`preview-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onKeyDown={e => handlePreviewTabKeyDown(e, idx)}
                  onClick={() => setPreviewDocType(tab.id)}
                  className={`min-h-[40px] rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                    selected
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Scrollable A4 Sheet Preview */}
          <div
            role="tabpanel"
            id={`preview-panel-${previewDocType}`}
            aria-labelledby={`preview-tab-${previewDocType}`}
            className="flex-1 overflow-y-auto bg-slate-100 p-4 sm:p-6"
          >
            <article className="mx-auto max-w-[794px] space-y-6 rounded-xl border border-slate-300 bg-white p-6 shadow-sm sm:p-8">
              {/* Sheet Title & Document Metadata */}
              <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                    Unconfirmed Draft · A4 Print Preview
                  </p>
                  <h3 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
                    {previewTabs.find(t => t.id === previewDocType)?.heading}
                  </h3>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <dt className="text-slate-500">Document No.</dt>
                  <dd className="text-end font-semibold tabular-nums text-slate-900">
                    {previewDocType === 'OFFER'
                      ? bundle.terms.offerNo
                      : previewDocType === 'PI'
                        ? bundle.terms.proformaNo
                        : bundle.terms.invoiceNo}
                  </dd>
                  <dt className="text-slate-500">Date</dt>
                  <dd className="text-end font-semibold tabular-nums text-slate-900">
                    {previewDocType === 'OFFER'
                      ? bundle.terms.offerDate
                      : previewDocType === 'PI'
                        ? bundle.terms.proformaDate
                        : bundle.terms.invoiceDate}
                  </dd>
                  <dt className="text-slate-500">Buyer P.O.</dt>
                  <dd className="text-end font-medium text-slate-800">{bundle.terms.buyerPoNo || '-'}</dd>
                </dl>
              </header>

              {/* Shipper / Consignee / Trade Terms */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="min-w-0 rounded-lg border border-slate-200 p-4">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Shipper / Exporter
                  </h4>
                  <p className="mt-1.5 font-bold text-slate-900">{bundle.shipper.companyName || '(수출자 미입력)'}</p>
                  <p className="mt-0.5 text-xs text-slate-700">{bundle.shipper.addressLine1}</p>
                  <p className="text-xs text-slate-700">{bundle.shipper.addressLine2}</p>
                  <p className="mt-1 text-xs text-slate-600">{bundle.shipper.telFax}</p>
                </div>
                <div className="min-w-0 rounded-lg border border-slate-200 p-4">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Consignee / Buyer
                  </h4>
                  <p className="mt-1.5 font-bold text-slate-900">{bundle.consignee.companyName || '(바이어 미입력)'}</p>
                  <p className="mt-0.5 text-xs text-slate-700">{bundle.consignee.addressLine1}</p>
                  <p className="text-xs text-slate-700">{bundle.consignee.addressLine2}</p>
                  <p className="mt-1 text-xs text-slate-600">{bundle.consignee.telFax}</p>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-xs sm:grid-cols-3">
                <div className="min-w-0">
                  <dt className="text-slate-500">Incoterms</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{bundle.terms.deliveryTerm || '-'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Payment</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{bundle.terms.paymentTerm || '-'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Carrier / Transport</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{bundle.terms.carrier || '-'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Port of Loading</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{bundle.terms.portOfLoading || '-'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Final Destination</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{bundle.terms.finalDestination || '-'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Departure Date</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{bundle.terms.departureDate || 'TBD'}</dd>
                </div>
              </dl>

              {/* Line Items (Offer/PI/CI) or Packing Table (PL) */}
              {previewDocType === 'PL' ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="p-2.5 text-start font-semibold">Carton Marks</th>
                        <th className="p-2.5 text-start font-semibold">Description / HS Code</th>
                        <th className="p-2.5 text-end font-semibold">CTNs</th>
                        <th className="p-2.5 text-end font-semibold">Net Wt (kg)</th>
                        <th className="p-2.5 text-end font-semibold">Gross Wt (kg)</th>
                        <th className="p-2.5 text-end font-semibold">CBM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {bundle.packing.map((row, i) => {
                        const nw = (Number(row.cartons) || 0) * (Number(row.unitNetWeightKg) || 0);
                        const gw = (Number(row.cartons) || 0) * (Number(row.unitGrossWeightKg) || 0);
                        const cbm =
                          ((Number(row.cartons) || 0) *
                            (Number(row.lengthCm) || 0) *
                            (Number(row.widthCm) || 0) *
                            (Number(row.heightCm) || 0)) /
                          1_000_000;
                        return (
                          <tr key={`pl-prev-${i}`}>
                            <td className="p-2.5 text-start font-medium text-slate-800">{row.cartonMarks}</td>
                            <td className="p-2.5 text-start text-slate-800">
                              <div>{row.description}</div>
                              {row.hsCode && <div className="text-[11px] text-slate-500">HS: {row.hsCode}</div>}
                            </td>
                            <td className="p-2.5 text-end tabular-nums text-slate-900">{row.cartons}</td>
                            <td className="p-2.5 text-end tabular-nums text-slate-900">{nw.toFixed(2)}</td>
                            <td className="p-2.5 text-end tabular-nums text-slate-900">{gw.toFixed(2)}</td>
                            <td className="p-2.5 text-end tabular-nums text-slate-900">{cbm.toFixed(4)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-50 font-bold text-slate-900">
                      <tr>
                        <td className="p-2.5 text-start" colSpan={2}>TOTAL</td>
                        <td className="p-2.5 text-end tabular-nums">
                          {bundle.packing.reduce((s, r) => s + (Number(r.cartons) || 0), 0)}
                        </td>
                        <td className="p-2.5 text-end tabular-nums">{totalNw.toFixed(2)}</td>
                        <td className="p-2.5 text-end tabular-nums">{totalGw.toFixed(2)}</td>
                        <td className="p-2.5 text-end tabular-nums">{totalCbm.toFixed(4)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="p-2.5 text-start font-semibold">No.</th>
                        <th className="p-2.5 text-start font-semibold">Description of Goods</th>
                        <th className="p-2.5 text-start font-semibold">HS Code</th>
                        <th className="p-2.5 text-end font-semibold">Qty</th>
                        <th className="p-2.5 text-end font-semibold">Unit Price</th>
                        <th className="p-2.5 text-end font-semibold">Amount ({bundle.terms.currency})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {bundle.items.map((item, i) => {
                        const amount = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                        return (
                          <tr key={`item-prev-${i}`}>
                            <td className="p-2.5 text-start tabular-nums text-slate-600">{i + 1}</td>
                            <td className="p-2.5 text-start font-medium text-slate-900">
                              {item.description || '(품목명 미입력)'}
                            </td>
                            <td className="p-2.5 text-start tabular-nums text-slate-700">{item.hsCode || '-'}</td>
                            <td className="p-2.5 text-end tabular-nums text-slate-900">
                              {(Number(item.quantity) || 0).toLocaleString('en-US')} {item.unit}
                            </td>
                            <td className="p-2.5 text-end tabular-nums text-slate-900">
                              {(Number(item.unitPrice) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="p-2.5 text-end font-semibold tabular-nums text-slate-900">
                              {amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-50 font-bold text-slate-900">
                      <tr>
                        <td className="p-2.5 text-start" colSpan={5}>TOTAL AMOUNT ({bundle.terms.currency})</td>
                        <td className="p-2.5 text-end tabular-nums">
                          {grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {/* Validation & Signature Block */}
              <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-4">
                <div className="space-y-1 text-xs text-slate-600">
                  <p>
                    <strong className="text-slate-800">Origin:</strong> {bundle.terms.countryOfOrigin || '-'}
                  </p>
                  {bundle.terms.remarks && (
                    <p>
                      <strong className="text-slate-800">Remarks:</strong> {bundle.terms.remarks}
                    </p>
                  )}
                  {(bundle.bank.bankName || bundle.bank.swiftCode || bundle.bank.accountNo) && (
                    <div className="space-y-0.5 pt-1">
                      <p>
                        <strong className="text-slate-800">Bank:</strong> {bundle.bank.bankName || '-'}
                        {bundle.bank.swiftCode ? ` · SWIFT: ${bundle.bank.swiftCode}` : ''}
                      </p>
                      {bundle.bank.bankAddress && (
                        <p>
                          <strong className="text-slate-800">Bank Addr:</strong> {bundle.bank.bankAddress}
                        </p>
                      )}
                      <p>
                        <strong className="text-slate-800">Account No.:</strong> {bundle.bank.accountNo || '-'}
                        {bundle.bank.beneficiary ? ` · Beneficiary: ${bundle.bank.beneficiary}` : ''}
                      </p>
                    </div>
                  )}
                  <p className={missingHsCount === 0 ? 'font-medium text-emerald-700' : 'font-medium text-amber-700'}>
                    {missingHsCount === 0
                      ? '✓ HS Code 검증 통과 (출력 준비 완료)'
                      : `⚠ HS Code 미입력 품목 ${missingHsCount}건 확인 필요`}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-2 text-end">
                  <div className="flex items-center justify-end">
                    {pendingSigData || brandingMeta.signatureDataUrl ? (
                      <img
                        src={pendingSigData || brandingMeta.signatureDataUrl}
                        alt="수출 서명·인장 통합 이미지"
                        style={{
                          width: `${brandingMeta.signatureWidthMm}mm`,
                          height: `${brandingMeta.signatureHeightMm}mm`,
                          objectFit: 'contain',
                          maxWidth: '100%',
                        }}
                      />
                    ) : (
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-500">
                        서명·인장 미등록 ({brandingMeta.signatureWidthMm}×{brandingMeta.signatureHeightMm}mm)
                      </span>
                    )}
                  </div>
                  <div className="border-t border-slate-400 pt-1 text-xs">
                    <p className="font-bold text-slate-900">{bundle.shipper.signerName || 'Authorized Signatory'}</p>
                    <p className="text-slate-600">{bundle.shipper.signerTitle || bundle.shipper.companyName}</p>
                  </div>
                </div>
              </footer>
            </article>
          </div>

          {/* Dialog Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-6 py-4">
            <button
              type="button"
              className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              onClick={() => void handleDownloadPdf('ALL')}
            >
              <Download size={16} aria-hidden="true" />4종 통합 세트 PDF
            </button>
            <button
              type="button"
              className="ol-primary min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              disabled={busy}
              onClick={() => void handleDownloadPdf(previewDocType)}
            >
              <Download size={16} aria-hidden="true" />
              {previewTabs.find(t => t.id === previewDocType)?.label} A4 PDF 다운로드
            </button>
            <button
              type="button"
              className="ol-button min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              onClick={closePreview}
            >
              닫기
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
