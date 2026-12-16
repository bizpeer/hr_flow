import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { calculateTotalsAndChecks, normalizeExportBundle } from './document-model.js';
import type {
  CompanyBranding,
  ExportBundle,
  ExportDocType,
  ExportTotalsAndChecks,
} from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveFontPaths(): { regular: string; bold: string } | null {
  const candidates = [
    process.env.EXPORT_DOCS_FONT_DIR,
    path.resolve(__dirname, '../../fonts'),
    path.resolve(__dirname, '../fonts'),
    path.resolve(__dirname, '../../../functions/fonts'),
    path.resolve(__dirname, '../../functions/fonts'),
    path.resolve(process.cwd(), 'fonts'),
    path.resolve(process.cwd(), 'functions/fonts'),
    path.resolve(process.cwd(), '../../functions/fonts'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    const regular = path.join(dir, 'NotoSansKR-Regular.otf');
    const bold = path.join(dir, 'NotoSansKR-Bold.otf');
    if (fs.existsSync(regular) && fs.existsSync(bold)) {
      return { regular, bold };
    }
  }
  return null;
}

function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

function fmtMoney(amount: number): string {
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtQty(qty: number): string {
  return qty.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

type SingleDocKind = 'OFFER' | 'PI' | 'CI' | 'PL';

export async function renderExportPdf(
  rawBundle: ExportBundle,
  docType: ExportDocType = 'CI',
  branding?: CompanyBranding | null,
): Promise<Buffer> {
  const bundle = normalizeExportBundle(rawBundle);
  const totals = calculateTotalsAndChecks(bundle);
  const kinds: SingleDocKind[] =
    docType === 'ALL' ? ['OFFER', 'PI', 'CI', 'PL'] : [docType];

  const combinedBase64 = branding?.signatureImageBase64 || branding?.sealImageBase64;
  const sigBuf = combinedBase64 ? Buffer.from(combinedBase64, 'base64') : null;
  const sigW = mmToPt(
    branding?.signatureImageBase64
      ? (branding?.signatureWidthMm ?? 45)
      : (branding?.sealWidthMm ?? 45),
  );
  const sigH = mmToPt(
    branding?.signatureImageBase64
      ? (branding?.signatureHeightMm ?? 25)
      : (branding?.sealHeightMm ?? 25),
  );
  const sealBuf: Buffer | null = null;
  const sealW = sigW;
  const sealH = sigH;

  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      layout: 'portrait',
      pdfVersion: '1.7',
      autoFirstPage: false,
      bufferPages: true,
      margins: { top: 34, bottom: 38, left: 38, right: 38 },
      info: {
        Title: `Export Document (${docType}) - ${bundle.terms.invoiceNo}`,
        Author: bundle.shipper.companyName,
        Subject: bundle.terms.invoiceNo,
        Creator: 'HR Flow Export Document Webservice',
      },
    });

    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    try {
      // Lock 100% print scale like official-letter-pdf.js
      const rootData = (pdf as unknown as { _root: { data: Record<string, unknown> } })._root.data;
      rootData.ViewerPreferences = pdf.ref({ PrintScaling: 'None' });

      const fonts = resolveFontPaths();
      const fontReg = fonts ? 'KoreanReg' : 'Helvetica';
      const fontBold = fonts ? 'KoreanBold' : 'Helvetica-Bold';
      if (fonts) {
        pdf.registerFont(fontReg, fonts.regular);
        pdf.registerFont(fontBold, fonts.bold);
      }

      const left = 38;
      const pageW = 595.28 - left * 2;
      const bottomLimit = 841.89 - 46;

      for (const kind of kinds) {
        renderSingleDocument(pdf, kind, bundle, totals, {
          left,
          pageW,
          bottomLimit,
          fontReg,
          fontBold,
          sealBuf,
          sigBuf,
          sealW,
          sealH,
          sigW,
          sigH,
        });
      }

      const range = pdf.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        pdf.switchToPage(i);
        const origBottom = pdf.page.margins.bottom;
        pdf.page.margins.bottom = 0;
        pdf
          .font(fontReg)
          .fontSize(7.5)
          .fillColor('#6B7280')
          .text(
            `${bundle.shipper.companyName}  ·  Ref: ${bundle.terms.invoiceNo}  ·  Page ${i + 1} of ${range.count}`,
            left,
            841.89 - 26,
            { width: pageW, align: 'center', lineBreak: false },
          );
        pdf.page.margins.bottom = origBottom;
      }

      pdf.end();
    } catch (err) {
      pdf.destroy();
      reject(err);
    }
  });
}

function renderSingleDocument(
  pdf: PDFKit.PDFDocument,
  kind: SingleDocKind,
  bundle: ExportBundle,
  totals: ExportTotalsAndChecks,
  ctx: {
    left: number;
    pageW: number;
    bottomLimit: number;
    fontReg: string;
    fontBold: string;
    sealBuf: Buffer | null;
    sigBuf: Buffer | null;
    sealW: number;
    sealH: number;
    sigW: number;
    sigH: number;
  },
): void {
  const { left, pageW, bottomLimit, fontReg, fontBold } = ctx;
  const titleMap: Record<SingleDocKind, string> = {
    OFFER: 'OFFER SHEET',
    PI: 'PROFORMA INVOICE',
    CI: 'COMMERCIAL INVOICE',
    PL: 'PACKING LIST',
  };
  const docNo =
    kind === 'OFFER'
      ? bundle.terms.offerNo
      : kind === 'PI'
        ? bundle.terms.proformaNo
        : bundle.terms.invoiceNo;
  const docDate =
    kind === 'OFFER'
      ? bundle.terms.offerDate
      : kind === 'PI'
        ? bundle.terms.proformaDate
        : bundle.terms.invoiceDate;

  let y = 34;

  const startDocPage = (continued: boolean) => {
    pdf.addPage();
    y = 34;
    pdf.rect(left, y, pageW, 3).fill('#8F357C');
    y += 10;
    pdf
      .font(fontBold)
      .fontSize(continued ? 14 : 18)
      .fillColor('#121212')
      .text(titleMap[kind] + (continued ? ' (CONTINUED)' : ''), left, y, {
        width: pageW * 0.65,
      });
    pdf
      .font(fontReg)
      .fontSize(8.5)
      .fillColor('#4B5563')
      .text(`No. ${docNo}\nDate: ${docDate}`, left + pageW * 0.65, y, {
        width: pageW * 0.35,
        align: 'right',
      });
    y += continued ? 28 : 34;
  };

  startDocPage(false);

  // Party & Trade Info Boxes
  const gap = 10;
  const halfW = (pageW - gap) / 2;
  const shipperText = [
    bundle.shipper.companyName,
    bundle.shipper.addressLine1,
    bundle.shipper.addressLine2,
    bundle.shipper.telFax,
    bundle.shipper.taxId ? `Business Reg. No.: ${bundle.shipper.taxId}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const consigneeText = [
    bundle.consignee.companyName,
    bundle.consignee.addressLine1,
    bundle.consignee.addressLine2,
    bundle.consignee.telFax,
    `Notify Party: ${bundle.terms.notifyParty}`,
  ]
    .filter(Boolean)
    .join('\n');

  const rightTopHeading =
    kind === 'PI'
      ? 'REMITTANCE BANK & REFERENCES'
      : kind === 'PL'
        ? 'SHIPMENT & PACKING SUMMARY'
        : 'SHIPMENT & TRADE TERMS';

  const rightTopBody =
    kind === 'PI'
      ? [
          `Buyer P.O.: ${bundle.terms.buyerPoNo || '-'}`,
          `Bank: ${bundle.bank.bankName || '-'}`,
          `Bank Addr: ${bundle.bank.bankAddress || '-'}`,
          `SWIFT / BIC: ${bundle.bank.swiftCode || '-'}`,
          `Account No.: ${bundle.bank.accountNo || '-'}`,
          `Beneficiary: ${bundle.bank.beneficiary || bundle.shipper.companyName}`,
        ].join('\n')
      : kind === 'PL'
        ? [
            `Buyer P.O.: ${bundle.terms.buyerPoNo || '-'}`,
            `Origin: ${bundle.terms.countryOfOrigin}`,
            `Packing: ${bundle.terms.packingSpec}`,
            `Total Cartons: ${totals.totalCartons} CTN(S)`,
            `Net / Gross Wt: ${totals.totalNetWeightKg.toFixed(2)} kg / ${totals.totalGrossWeightKg.toFixed(2)} kg`,
            `Measurement / Chargeable: ${totals.totalCbm.toFixed(4)} CBM / ${totals.chargeableWeightKg.toFixed(2)} kg`,
          ].join('\n')
        : [
            `Buyer P.O.: ${bundle.terms.buyerPoNo || '-'}`,
            `Origin: ${bundle.terms.countryOfOrigin}`,
            `Delivery Term: ${bundle.terms.deliveryTerm}`,
            `Payment Term: ${bundle.terms.paymentTerm}`,
            ...(bundle.bank.bankName || bundle.bank.swiftCode || bundle.bank.accountNo
              ? [
                  `Bank: ${bundle.bank.bankName || '-'}${bundle.bank.swiftCode ? ` / SWIFT: ${bundle.bank.swiftCode}` : ''}`,
                  ...(bundle.bank.bankAddress ? [`Bank Addr: ${bundle.bank.bankAddress}`] : []),
                  `Account No.: ${bundle.bank.accountNo || '-'}${bundle.bank.beneficiary ? ` (${bundle.bank.beneficiary})` : ''}`,
                ]
              : []),
            `Packages: ${totals.totalCartons} CTN(S)  |  G.W.: ${totals.totalGrossWeightKg.toFixed(2)} kg  |  ${totals.totalCbm.toFixed(3)} CBM`,
          ].join('\n');

  const measure = (txt: string, w: number, sz = 8, bold = false) =>
    pdf
      .font(bold ? fontBold : fontReg)
      .fontSize(sz)
      .heightOfString(txt, { width: w, lineGap: 1.5 });

  const leftStackText = `1. SHIPPER / EXPORTER\n${shipperText}\n\n2. CONSIGNEE / BUYER\n${consigneeText}`;
  const rightStackText = `3. ${rightTopHeading}\n${rightTopBody}\n\n4. ROUTING & TERMS\nPort of Loading: ${bundle.terms.portOfLoading}\nFinal Destination: ${bundle.terms.finalDestination}\nCarrier: ${bundle.terms.carrier || '-'}\nDeparture: ${bundle.terms.departureDate || 'TBD'}\nTerms: ${bundle.terms.deliveryTerm} · ${bundle.terms.paymentTerm} (${bundle.terms.currency})`;

  const boxH =
    Math.max(
      measure(leftStackText, halfW - 16, 8),
      measure(rightStackText, halfW - 16, 8),
    ) + 18;

  pdf.roundedRect(left, y, halfW, boxH, 3).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
  pdf
    .roundedRect(left + halfW + gap, y, halfW, boxH, 3)
    .lineWidth(0.6)
    .strokeColor('#CBD5E1')
    .stroke();

  // Left box content
  let ly = y + 8;
  pdf.font(fontBold).fontSize(7.8).fillColor('#8F357C').text('1. SHIPPER / EXPORTER', left + 8, ly, { width: halfW - 16 });
  ly += 11;
  pdf.font(fontReg).fontSize(8).fillColor('#1F2937').text(shipperText, left + 8, ly, { width: halfW - 16, lineGap: 1.4 });
  ly = pdf.y + 7;
  pdf.font(fontBold).fontSize(7.8).fillColor('#8F357C').text('2. CONSIGNEE / BUYER', left + 8, ly, { width: halfW - 16 });
  ly += 11;
  pdf.font(fontReg).fontSize(8).fillColor('#1F2937').text(consigneeText, left + 8, ly, { width: halfW - 16, lineGap: 1.4 });

  // Right box content
  const rx = left + halfW + gap;
  let ry = y + 8;
  pdf.font(fontBold).fontSize(7.8).fillColor('#8F357C').text(`3. ${rightTopHeading}`, rx + 8, ry, { width: halfW - 16 });
  ry += 11;
  pdf.font(fontReg).fontSize(8).fillColor('#1F2937').text(rightTopBody, rx + 8, ry, { width: halfW - 16, lineGap: 1.4 });
  ry = pdf.y + 7;
  pdf.font(fontBold).fontSize(7.8).fillColor('#8F357C').text('4. ROUTING & TERMS', rx + 8, ry, { width: halfW - 16 });
  ry += 11;
  const routingBody = `Port of Loading: ${bundle.terms.portOfLoading}\nFinal Destination: ${bundle.terms.finalDestination}\nCarrier: ${bundle.terms.carrier || '-'}\nDeparture: ${bundle.terms.departureDate || 'TBD'}\nTerms: ${bundle.terms.deliveryTerm} · ${bundle.terms.paymentTerm} (${bundle.terms.currency})`;
  pdf.font(fontReg).fontSize(8).fillColor('#1F2937').text(routingBody, rx + 8, ry, { width: halfW - 16, lineGap: 1.4 });

  y += Math.max(boxH, pdf.y - y + 8) + 12;

  // Table Rendering
  if (kind === 'PL') {
    const headers = ['Marks & C/No.', 'Description & Dimensions', 'HS Code', 'CTNS', 'N.W.(kg)', 'G.W.(kg)', 'CBM'];
    const weights = [56, 178, 72, 42, 56, 56, 59];
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const cols = weights.map(w => (pageW * w) / totalWeight);

    const drawPlHeader = () => {
      pdf.rect(left, y, pageW, 22).fill('#FEEEFA');
      let cx = left;
      headers.forEach((h, idx) => {
        pdf
          .font(fontBold)
          .fontSize(7.8)
          .fillColor('#4F1D45')
          .text(h, cx + 4, y + 6, {
            width: cols[idx] - 8,
            align: idx >= 3 ? 'right' : 'left',
          });
        cx += cols[idx];
      });
      y += 22;
      pdf.moveTo(left, y).lineTo(left + pageW, y).lineWidth(0.7).strokeColor('#8F357C').stroke();
    };

    drawPlHeader();
    for (const p of bundle.packing) {
      const cells = [
        p.cartonMarks,
        p.description,
        p.hsCode || '-',
        String(p.cartons),
        p.totalNetWeightKg.toFixed(2),
        p.totalGrossWeightKg.toFixed(2),
        p.cbm.toFixed(4),
      ];
      const rowH =
        Math.max(20, ...cells.map((val, idx) => measure(val, cols[idx] - 8, 8) + 8));
      if (y + rowH > bottomLimit - 40) {
        startDocPage(true);
        drawPlHeader();
      }
      let cx = left;
      cells.forEach((val, idx) => {
        pdf
          .font(fontReg)
          .fontSize(8)
          .fillColor('#1F2937')
          .text(val, cx + 4, y + 4, {
            width: cols[idx] - 8,
            align: idx >= 3 ? 'right' : 'left',
          });
        cx += cols[idx];
      });
      y += rowH;
      pdf.moveTo(left, y).lineTo(left + pageW, y).lineWidth(0.4).strokeColor('#E2E8F0').stroke();
    }

    // Packing Total Row
    pdf.rect(left, y, pageW, 22).fill('#F8FAFC');
    pdf.font(fontBold).fontSize(8.2).fillColor('#111827').text('TOTAL PACKING SUMMARY', left + 4, y + 6, {
      width: cols[0] + cols[1] + cols[2] - 8,
    });
    let tx = left + cols[0] + cols[1] + cols[2];
    const summaryVals = [
      String(totals.totalCartons),
      totals.totalNetWeightKg.toFixed(2),
      totals.totalGrossWeightKg.toFixed(2),
      totals.totalCbm.toFixed(4),
    ];
    summaryVals.forEach((val, idx) => {
      const w = cols[idx + 3];
      pdf.font(fontBold).fontSize(8.2).fillColor('#4F1D45').text(val, tx + 4, y + 6, {
        width: w - 8,
        align: 'right',
      });
      tx += w;
    });
    y += 26;
  } else {
    const headers = [
      'No.',
      'Marks',
      'Commodity & Description',
      'HS Code',
      'Qty / Unit',
      `Unit Price (${bundle.terms.currency})`,
      `Amount (${bundle.terms.currency})`,
    ];
    const weights = [24, 42, 168, 72, 62, 74, 77];
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const cols = weights.map(w => (pageW * w) / totalWeight);

    const drawInvHeader = () => {
      pdf.rect(left, y, pageW, 22).fill('#FEEEFA');
      let cx = left;
      headers.forEach((h, idx) => {
        pdf
          .font(fontBold)
          .fontSize(7.6)
          .fillColor('#4F1D45')
          .text(h, cx + 4, y + 6, {
            width: cols[idx] - 8,
            align: idx >= 4 ? 'right' : 'left',
          });
        cx += cols[idx];
      });
      y += 22;
      pdf.moveTo(left, y).lineTo(left + pageW, y).lineWidth(0.7).strokeColor('#8F357C').stroke();
    };

    drawInvHeader();
    for (const item of bundle.items) {
      const descText = [item.description, item.notes].filter(Boolean).join('\n');
      const cells = [
        String(item.lineNo),
        item.shippingMarks || 'N/M',
        descText,
        item.hsCode || '-',
        `${fmtQty(item.quantity)} ${item.unit}`,
        fmtMoney(item.unitPrice),
        fmtMoney(item.amount),
      ];
      const rowH =
        Math.max(20, ...cells.map((val, idx) => measure(val, cols[idx] - 8, 8) + 8));
      if (y + rowH > bottomLimit - 60) {
        startDocPage(true);
        drawInvHeader();
      }
      let cx = left;
      cells.forEach((val, idx) => {
        pdf
          .font(fontReg)
          .fontSize(8)
          .fillColor('#1F2937')
          .text(val, cx + 4, y + 4, {
            width: cols[idx] - 8,
            align: idx >= 4 ? 'right' : 'left',
          });
        cx += cols[idx];
      });
      y += rowH;
      pdf.moveTo(left, y).lineTo(left + pageW, y).lineWidth(0.4).strokeColor('#E2E8F0').stroke();
    }

    // Subtotals & Grand Total
    if (totals.shippingAndOtherTotal > 0) {
      pdf
        .font(fontReg)
        .fontSize(8)
        .fillColor('#374151')
        .text('Merchandise Subtotal (Goods):', left + pageW - 240, y + 5, { width: 155, align: 'right' });
      pdf
        .font(fontBold)
        .text(`${bundle.terms.currency} ${fmtMoney(totals.goodsSubtotal)}`, left + pageW - 82, y + 5, {
          width: 78,
          align: 'right',
        });
      y += 15;
      pdf
        .font(fontReg)
        .fillColor('#374151')
        .text('Shipping / Freight & Other Charges:', left + pageW - 240, y + 3, {
          width: 155,
          align: 'right',
        });
      pdf
        .font(fontBold)
        .text(`${bundle.terms.currency} ${fmtMoney(totals.shippingAndOtherTotal)}`, left + pageW - 82, y + 3, {
          width: 78,
          align: 'right',
        });
      y += 18;
    }

    pdf.rect(left, y, pageW, 24).fill('#FEEEFA');
    pdf
      .font(fontBold)
      .fontSize(8.8)
      .fillColor('#4F1D45')
      .text(`TOTAL AMOUNT (${bundle.terms.currency})`, left + 6, y + 7, { width: pageW - 160 });
    pdf
      .font(fontBold)
      .fontSize(9.5)
      .fillColor('#4F1D45')
      .text(`${bundle.terms.currency} ${fmtMoney(totals.grandTotal)}`, left + pageW - 150, y + 6, {
        width: 144,
        align: 'right',
      });
    y += 30;
  }

  // Remarks + Declaration + Signature / Stamp Block
  const neededFooterH = Math.max(105, Math.max(ctx.sealH, ctx.sigH) + 58);
  if (y + neededFooterH > bottomLimit) {
    startDocPage(true);
  }

  const declaration =
    kind === 'OFFER'
      ? `Validity: ${bundle.terms.offerValidity}  |  Lead Time: ${bundle.terms.shipmentLeadTime}\nRemarks: ${bundle.terms.remarks}`
      : `Remarks: ${bundle.terms.remarks}\nWe hereby certify that this document is true and correct and that the goods are of ${bundle.terms.countryOfOrigin} origin.`;

  pdf
    .font(fontReg)
    .fontSize(8)
    .fillColor('#4B5563')
    .text(declaration, left, y, { width: pageW * 0.54, lineGap: 2 });

  const signBlockW = pageW * 0.42;
  const signX = left + pageW - signBlockW;
  pdf
    .font(fontBold)
    .fontSize(8.2)
    .fillColor('#111827')
    .text(`Signed for and on behalf of ${bundle.shipper.companyName}`, signX, y, {
      width: signBlockW,
      align: 'left',
    });

  const stampAreaTop = y + 16;
  const stampAreaH = Math.max(46, ctx.sigH);

  if (ctx.sigBuf) {
    pdf.image(ctx.sigBuf, signX + 4, stampAreaTop + (stampAreaH - ctx.sigH) / 2, {
      fit: [ctx.sigW, ctx.sigH],
    });
  } else {
    pdf
      .font(fontReg)
      .fontSize(7.5)
      .fillColor('#9CA3AF')
      .text('(Authorized Signature & Stamp)', signX + 4, stampAreaTop + 16, { width: 140 });
  }

  const lineY = stampAreaTop + stampAreaH + 4;
  pdf.moveTo(signX, lineY).lineTo(signX + signBlockW, lineY).lineWidth(0.7).strokeColor('#374151').stroke();
  pdf
    .font(fontBold)
    .fontSize(8.5)
    .fillColor('#111827')
    .text(bundle.shipper.signerName || 'Authorized Signatory', signX, lineY + 4, {
      width: signBlockW,
    });
  pdf
    .font(fontReg)
    .fontSize(7.8)
    .fillColor('#4B5563')
    .text(bundle.shipper.signerTitle || '', signX, lineY + 15, { width: signBlockW });
}
