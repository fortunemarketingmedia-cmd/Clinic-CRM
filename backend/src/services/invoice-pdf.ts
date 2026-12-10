import { reviveLogoPng } from '../assets/revive-logo.js';
import { billingRepository } from '../repositories/billing.repository.js';
import { settingsRepository } from '../repositories/settings.repository.js';
import { amountInWords } from '../utils/amount-in-words.js';
import { cleanPhone } from './pdf-theme.js';

type Invoice = NonNullable<Awaited<ReturnType<typeof billingRepository.findInvoice>>>;
type Settings = Awaited<ReturnType<typeof settingsRepository.getOrCreate>>;

const LEFT = 48;
const RIGHT = 548;
const WIDTH = RIGHT - LEFT;
const CONTENT_BOTTOM = 744;
const ink = '#202633';
const muted = '#626A75';
const rule = '#D7DDE4';
const pale = '#F5F7FA';
const date = (value: Date) => value.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const paymentDate = (value: Date) => value.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const money = (value: unknown) => Number(value ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amount = (value: unknown) => money(value) + ' INR';

export function renderInvoicePdf(doc: PDFKit.PDFDocument, invoice: Invoice, settings: Settings, requestedVersion?: string) {
  const clinic = (settings.clinicName || 'Revive Clinic').trim();
  const issuer = (invoice.supplierName || settings.legalName || clinic).trim();
  const gstin = (invoice.supplierGstin || settings.gstNumber || '').trim().toUpperCase();
  const taxable = Number(invoice.taxAmount) > 0;
  const billKinds = new Set(invoice.items.map((item) => /\bvideo[\s-]*consult/i.test(item.description) ? 'VIDEO CONSULTATION' : item.service?.resourceType === 'TREATMENT_ROOM' ? 'TREATMENT' : item.service?.resourceType === 'CONSULTATION' || /\bconsult(?:ation|ancy|ing)\b/i.test(item.description) ? 'CONSULTATION' : 'OTHER SERVICE'));
  const billTitle = billKinds.size === 0 ? 'BILL' : billKinds.size === 1 ? `${billKinds.values().next().value} BILL` : 'MIXED SERVICES BILL';
  const completedAllocations = invoice.paymentAllocations
    .filter((allocation) => allocation.payment.status === 'COMPLETED')
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.paymentId.localeCompare(b.paymentId));
  const selectedIndex = requestedVersion === 'original' ? -1 : requestedVersion ? completedAllocations.findIndex((allocation) => allocation.paymentId === requestedVersion) : completedAllocations.length - 1;
  const versionAllocations = requestedVersion ? completedAllocations.slice(0, selectedIndex + 1) : completedAllocations;
  const snapshot = Boolean(requestedVersion);
  const latestAllocation = versionAllocations.at(-1);
  const cutoff = snapshot ? latestAllocation?.createdAt || invoice.issuedAt || invoice.invoiceDate : undefined;
  const includedRefunds = invoice.refunds.filter((refund) => refund.status === 'PROCESSED' && refund.processedAt && (!cutoff || refund.processedAt <= cutoff));
  const refunded = includedRefunds.reduce((sum, refund) => sum + Number(refund.amount), 0);
  const credited = invoice.creditNotes.filter((note) => note.status === 'APPLIED' && note.appliedAt && (!cutoff || note.appliedAt <= cutoff)).reduce((sum, note) => sum + Number(note.amount), 0);
  const paid = snapshot ? Math.max(0, versionAllocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0) - refunded) : Number(invoice.paidAmount);
  const balance = snapshot ? Math.max(0, Number(invoice.totalAmount) - paid - credited) : Number(invoice.outstandingAmount);
  const adjustment = snapshot ? credited : Math.max(0, Number(invoice.totalAmount) - paid - balance);
  const previousPaid = latestAllocation ? Math.max(0, paid - Number(latestAllocation.amount)) : 0;
  const phone = cleanPhone(invoice.supplierPhone || settings.businessPhone) || cleanPhone(invoice.branchPhone || invoice.branch.phone);
  const address = invoice.supplierAddress || [settings.businessAddress || invoice.branch.address, settings.city, settings.state, settings.postalCode].filter(Boolean).join(', ');
  const payments = versionAllocations
    .map((allocation) => ({
      at: allocation.payment.paidAt,
      reference: allocation.payment.paymentNo,
      method: allocation.payment.mode.replaceAll('_', ' '),
      value: Number(allocation.amount),
      kind: 'payment' as const,
    }));
  const refunds = includedRefunds
    .map((refund) => ({
      at: refund.processedAt!,
      reference: refund.refundNo,
      method: refund.refundMethod?.replaceAll('_', ' ') || 'Refund',
      value: -Number(refund.amount),
      kind: 'refund' as const,
    }));
  const history = [...payments, ...refunds].sort((a, b) => a.at.getTime() - b.at.getTime() || a.reference.localeCompare(b.reference));
  let page = 1;
  let y = 0;

  const drawRule = (at: number) => doc.moveTo(LEFT, at).lineTo(RIGHT, at).lineWidth(0.6).strokeColor(rule).stroke();
  const footer = () => {
    drawRule(774);
    doc.font('Helvetica').fontSize(7.5).fillColor(muted);
    doc.text('Generated on ' + date(new Date()), LEFT, 784, { width: 120 });
    doc.text(settings.invoiceFooter || 'Computer-generated bill', 174, 784, { width: 300, height: 22, align: 'center', ellipsis: true });
    doc.text('Page ' + page, 490, 784, { width: 58, align: 'right' });
  };
  const nextPage = () => {
    footer();
    doc.addPage();
    page += 1;
    doc.image(reviveLogoPng, LEFT, 48, { fit: [62, 32] });
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(ink).text(issuer, 120, 51, { width: 225, height: 28, ellipsis: true });
    doc.font('Helvetica').fontSize(8).fillColor(muted).text('Bill ' + invoice.invoiceNo + ' - continued', 350, 54, { width: 198, align: 'right' });
    drawRule(91);
    y = 108;
  };
  const ensureSpace = (height: number) => {
    if (y + height <= CONTENT_BOTTOM) return false;
    nextPage();
    return true;
  };
  const wrap = (value: string, width: number, font = 'Helvetica', size = 8.5) => {
    doc.font(font).fontSize(size);
    const lines: string[] = [];
    for (const paragraph of value.replace(/\r\n?/g, '\n').split('\n')) {
      if (!paragraph.trim()) { lines.push(''); continue; }
      let line = '';
      for (const word of paragraph.trim().split(/\s+/)) {
        let rest = word;
        while (rest && doc.widthOfString(rest) > width) {
          if (line) { lines.push(line); line = ''; }
          let part = '';
          for (const character of rest) {
            if (part && doc.widthOfString(part + character) > width) break;
            part += character;
          }
          lines.push(part);
          rest = rest.slice(part.length);
        }
        if (!rest) continue;
        const candidate = line ? line + ' ' + rest : rest;
        if (line && doc.widthOfString(candidate) > width) { lines.push(line); line = rest; }
        else line = candidate;
      }
      lines.push(line);
    }
    return lines.length ? lines : [''];
  };
  const drawLines = (lines: string[], x: number, top: number, font: string, size: number, leading: number) => {
    doc.font(font).fontSize(size).fillColor(ink);
    for (const [index, line] of lines.entries()) if (line) doc.text(line, x, top + index * leading, { lineBreak: false });
  };
  const drawTextSection = (title: string, text: string) => {
    if (!text.trim()) return;
    ensureSpace(42);
    y += 12;
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(ink).text(title, LEFT, y);
    y += 20;
    const lines = wrap(text, WIDTH, 'Helvetica', 8.5);
    for (const line of lines) {
      if (ensureSpace(14)) {
        doc.font('Helvetica-Bold').fontSize(9).fillColor(ink).text(title + ' (continued)', LEFT, y);
        y += 20;
      }
      if (line) doc.font('Helvetica').fontSize(8.5).fillColor(ink).text(line, LEFT, y, { lineBreak: false });
      y += 13.5;
    }
    y += 7;
  };

  // Letterhead and bill identity.
  doc.image(reviveLogoPng, LEFT, 51, { fit: [94, 46] });
  doc.font('Helvetica-Bold').fontSize(14).fillColor(ink).text(issuer, 153, 51, { width: 395 });
  let headerY = 55 + doc.heightOfString(issuer, { width: 395 }) + 5;
  const headerDetails = [
    invoice.supplierRegistration || settings.registrationNumber ? 'Registration no. ' + (invoice.supplierRegistration || settings.registrationNumber) : '',
    address,
    [phone && 'Phone ' + phone, settings.clinicEmail].filter(Boolean).join('  -  '),
    gstin || taxable ? 'GSTIN: ' + (gstin || 'Not configured') : '',
    invoice.placeOfSupplyState ? 'Place of supply: ' + invoice.placeOfSupplyState + (invoice.placeOfSupplyCode ? ' (' + invoice.placeOfSupplyCode + ')' : '') : '',
  ].filter(Boolean);
  for (const detail of headerDetails) {
    const lines = wrap(detail, 395, 'Helvetica', 8);
    drawLines(lines, 153, headerY, 'Helvetica', 8, 11);
    headerY += lines.length * 11 + 2;
  }
  const topRule = Math.max(151, headerY + 9);
  drawRule(topRule);

  const titleY = topRule + 20;
  doc.font('Helvetica-Bold').fontSize(16).fillColor(ink).text(billTitle, LEFT, titleY, { width: 270, height: 24, ellipsis: true });
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#66883C').text(requestedVersion === 'original' ? 'HISTORICAL BILL AS ISSUED' : requestedVersion ? `HISTORICAL BILL AFTER PAYMENT ${versionAllocations.length}` : 'CURRENT BILL', LEFT, titleY + 27);
  doc.font('Helvetica').fontSize(8.5).fillColor(muted)
    .text('Original bill: ' + invoice.invoiceNo, 318, titleY + 1, { width: 230, align: 'right' })
    .text('Issued: ' + date(invoice.issuedAt || invoice.invoiceDate), 318, titleY + 16, { width: 230, align: 'right' });
  if (history.length) doc.text('Statement as of: ' + paymentDate(history.at(-1)!.at), 318, titleY + 31, { width: 230, align: 'right' });

  const patientName = wrap(invoice.recipientName || invoice.patient.fullName, 218, 'Helvetica-Bold', 10.5);
  const patientDetails = [
    'Patient no. ' + invoice.patient.patientNo,
    invoice.recipientGstin ? 'Recipient GSTIN: ' + invoice.recipientGstin : '',
    [cleanPhone(invoice.recipientMobile || invoice.patient.mobile), invoice.patient.sex ? invoice.patient.sex.toLowerCase() : ''].filter(Boolean).join('  -  '),
    invoice.recipientAddress || invoice.patient.address || '',
  ].filter(Boolean).flatMap((value) => wrap(value, 218, 'Helvetica', 8.3));
  const branchName = wrap(invoice.branchName || invoice.branch.name, 218, 'Helvetica-Bold', 10.5);
  const branchDetails = [
    cleanPhone(invoice.branchPhone || invoice.branch.phone),
    invoice.branchAddress || invoice.branch.address || '',
  ].filter(Boolean).flatMap((value) => wrap(value, 218, 'Helvetica', 8.3));
  const detailTop = titleY + 59;
  const infoHeight = Math.max(89, 52 + Math.max(patientName.length * 13 + patientDetails.length * 11, branchName.length * 13 + branchDetails.length * 11));
  drawRule(detailTop);
  drawRule(detailTop + infoHeight);
  doc.moveTo(297, detailTop + 12).lineTo(297, detailTop + infoHeight - 12).lineWidth(0.5).strokeColor(rule).stroke();
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(muted).text('BILL TO', 61, detailTop + 13);
  doc.text('BRANCH', 310, detailTop + 13);
  drawLines(patientName, 61, detailTop + 31, 'Helvetica-Bold', 10.5, 13);
  drawLines(patientDetails, 61, detailTop + 31 + patientName.length * 13 + 3, 'Helvetica', 8.3, 11);
  drawLines(branchName, 310, detailTop + 31, 'Helvetica-Bold', 10.5, 13);
  drawLines(branchDetails, 310, detailTop + 31 + branchName.length * 13 + 3, 'Helvetica', 8.3, 11);
  y = detailTop + infoHeight + 24;
  if (invoice.validUntil || invoice.treatmentNonRefundable) {
    doc.roundedRect(LEFT, y - 8, WIDTH, 31, 7).fill(pale);
    if (invoice.validUntil) doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ink).text('Valid till: ' + date(invoice.validUntil), LEFT + 12, y + 2, { width: 180 });
    if (invoice.treatmentNonRefundable) doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ink).text('Treatment payments are non-refundable.', invoice.validUntil ? 240 : LEFT + 12, y + 2, { width: invoice.validUntil ? 295 : 485, align: invoice.validUntil ? 'right' : 'left' });
    y += 38;
  }

  // Item rows are measured before drawing; long descriptions continue in a fresh row.
  const itemHeader = () => {
    doc.rect(LEFT, y, WIDTH, 28).fill('#E5E8EC');
    doc.font('Helvetica-Bold').fontSize(8).fillColor(ink)
      .text('#', 56, y + 9, { width: 18 })
      .text('Treatment / product', 82, y + 9, { width: 210 })
      .text('Qty', 300, y + 9, { width: 31, align: 'right' })
      .text('Rate INR', 341, y + 9, { width: 69, align: 'right' })
      .text('Tax', 417, y + 9, { width: 39, align: 'right' })
      .text('Amount INR', 464, y + 9, { width: 76, align: 'right' });
    y += 28;
  };
  ensureSpace(72);
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#66883C').text('Treatments & products', LEFT, y);
  y += 20;
  itemHeader();
  for (const [index, item] of invoice.items.entries()) {
    const descriptions = wrap(item.description, 207, 'Helvetica', 8.5);
    const extras = [
      Number(item.discount) > 0 ? 'Discount: ' + amount(item.discount) : '',
      Number(item.taxAmount) > 0 ? 'GST ' + Number(item.taxPercent) + '%: ' + amount(item.taxAmount) : '',
    ].filter(Boolean).flatMap((value) => wrap(value, 207, 'Helvetica', 7.5));
    for (let offset = 0; offset < descriptions.length; offset += 18) {
      const first = offset === 0;
      const final = offset + 18 >= descriptions.length;
      const lines = first ? descriptions.slice(offset, offset + 18) : ['(continued)', ...descriptions.slice(offset, offset + 18)];
      const rowExtras = [...(first && item.sacCode ? ['SAC / HSN: ' + item.sacCode] : []), ...(final ? extras : [])];
      const rowHeight = Math.max(40, 18 + lines.length * 12 + (rowExtras.length ? 5 + rowExtras.length * 10 : 0));
      if (ensureSpace(rowHeight)) itemHeader();
      if (index % 2 === 0) doc.rect(LEFT, y, WIDTH, rowHeight).fill('#FBFCFD');
      doc.font('Helvetica').fontSize(8.5).fillColor(ink);
      if (first) {
        doc.text(String(index + 1), 56, y + 10, { width: 18 });
        doc.text(money(item.quantity), 300, y + 10, { width: 31, align: 'right' });
        doc.text(money(item.unitPrice), 341, y + 10, { width: 69, align: 'right' });
        doc.text(Number(item.taxPercent) > 0 ? Number(item.taxPercent) + '%' : '-', 417, y + 10, { width: 39, align: 'right' });
        doc.text(money(item.totalAmount), 464, y + 10, { width: 76, align: 'right' });
      }
      drawLines(lines, 82, y + 9, 'Helvetica', 8.5, 12);
      if (rowExtras.length) {
        doc.font('Helvetica').fontSize(7.5).fillColor(muted);
        rowExtras.forEach((line, lineIndex) => doc.text(line, 82, y + 11 + lines.length * 12 + lineIndex * 10, { lineBreak: false }));
      }
      y += rowHeight;
      drawRule(y);
    }
  }

  // Every completed payment appears once, including later collections.
  if (history.length) {
    ensureSpace(82);
    y += 8;
    const historyHeading = (continued = false) => {
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#66883C').text(continued ? 'Payments (continued)' : 'Payments', LEFT, y);
      y += 20;
      doc.rect(LEFT, y, WIDTH, 26).fill('#E5E8EC');
      doc.font('Helvetica-Bold').fontSize(8).fillColor(ink)
        .text('Date and time', 56, y + 9, { width: 109 })
        .text('Reference', 170, y + 9, { width: 160 })
        .text('Method', 336, y + 9, { width: 86 })
        .text('Amount INR', 429, y + 9, { width: 111, align: 'right' });
      y += 26;
    };
    historyHeading();
    for (const [index, entry] of history.entries()) {
      if (ensureSpace(31)) historyHeading(true);
      if (index === history.length - 1) doc.rect(LEFT, y, WIDTH, 31).fill('#EFF4EA');
      else if (index % 2 === 0) doc.rect(LEFT, y, WIDTH, 31).fill('#FBFCFD');
      doc.font('Helvetica').fontSize(8).fillColor(ink)
        .text(paymentDate(entry.at), 56, y + 10, { width: 109, height: 14, ellipsis: true })
        .text(entry.reference, 170, y + 10, { width: 160, height: 14, ellipsis: true })
        .text(entry.kind === 'refund' ? 'Refund' : entry.method, 336, y + 10, { width: 86, height: 14, ellipsis: true })
        .text(money(entry.value), 429, y + 10, { width: 111, align: 'right' });
      y += 31;
      drawRule(y);
    }
  }

  const totals: Array<{ label: string; value: number; strong?: boolean }> = [
    { label: 'Subtotal', value: Number(invoice.subtotal) },
    ...(Number(invoice.discount) > 0 ? [{ label: 'Discount', value: -Number(invoice.discount) }] : []),
    ...(taxable && invoice.taxKind === 'CGST_SGST' ? [{ label: 'CGST', value: Math.round(Number(invoice.taxAmount) * 50) / 100 }, { label: 'SGST', value: Number(invoice.taxAmount) - Math.round(Number(invoice.taxAmount) * 50) / 100 }] : taxable && invoice.taxKind === 'IGST' ? [{ label: 'IGST', value: Number(invoice.taxAmount) }] : taxable ? [{ label: 'GST', value: Number(invoice.taxAmount) }] : []),
    { label: 'Bill total', value: Number(invoice.totalAmount), strong: true },
    ...(latestAllocation && (billKinds.has('TREATMENT') || versionAllocations.length > 1) && (snapshot || !refunds.length) ? [{ label: 'Previously paid', value: previousPaid }, { label: 'Received this time', value: Number(latestAllocation.amount) }] : []),
    { label: 'Paid to date', value: paid },
    ...(adjustment > 0.005 ? [{ label: 'Adjustment', value: adjustment }] : []),
    { label: 'Remaining balance', value: balance, strong: true },
  ];
  const summaryHeight = 38 + totals.length * 20 + 11;
  ensureSpace(summaryHeight + 6);
  y += 6;
  const summaryTop = y;
  doc.roundedRect(298, y, 250, summaryHeight, 9).fill(pale);
  doc.font('Helvetica-Bold').fontSize(9).fillColor(ink).text(snapshot ? 'HISTORICAL BALANCE' : 'CURRENT BILL SUMMARY', 311, y + 13);
  let totalY = y + 38;
  for (const row of totals) {
    if (row.strong) doc.moveTo(311, totalY - 5).lineTo(535, totalY - 5).lineWidth(0.5).strokeColor(rule).stroke();
    doc.font(row.strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(row.strong ? 8.7 : 8.2).fillColor(ink)
      .text(row.label, 311, totalY, { width: 113 })
      .text(amount(row.value), 426, totalY, { width: 109, align: 'right' });
    totalY += 20;
  }
  y += summaryHeight + 6;

  const words = amountInWords(Number(invoice.totalAmount));
  const terms = invoice.terms || settings.invoiceTerms;
  const sideSections = [
    { title: 'Amount in words', value: words },
    ...(invoice.notes ? [{ title: 'Notes', value: invoice.notes }] : []),
    ...(terms ? [{ title: 'Terms', value: terms }] : []),
  ];
  const sideHeight = (sections: typeof sideSections) => sections.reduce((height, section) => height + 14 + wrap(section.value, 224, 'Helvetica', 8).length * 10 + 4, 0);
  const fittingSections: typeof sideSections = [];
  for (const section of sideSections) {
    if (sideHeight([...fittingSections, section]) > summaryHeight - 15) break;
    fittingSections.push(section);
  }
  let sideY = summaryTop + 8;
  for (const section of fittingSections) {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ink).text(section.title, LEFT, sideY, { lineBreak: false });
    sideY += 14;
    const lines = wrap(section.value, 224, 'Helvetica', 8);
    drawLines(lines, LEFT, sideY, 'Helvetica', 8, 10);
    sideY += lines.length * 10 + 4;
  }
  for (const section of sideSections.slice(fittingSections.length)) drawTextSection(section.title, section.value);
  footer();
}
