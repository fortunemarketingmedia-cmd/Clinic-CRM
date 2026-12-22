import { reviveLogoPng } from '../assets/revive-logo.js';
import { billingRepository } from '../repositories/billing.repository.js';
import { settingsRepository } from '../repositories/settings.repository.js';
import { amountInWords } from '../utils/amount-in-words.js';
import { cleanPhone } from './pdf-theme.js';
import { invoiceSupplier } from './invoice-supplier.js';

type Invoice = NonNullable<Awaited<ReturnType<typeof billingRepository.findInvoice>>>;
type Settings = Awaited<ReturnType<typeof settingsRepository.getOrCreate>>;

const LEFT = 48;
const RIGHT = 548;
const WIDTH = RIGHT - LEFT;
const CONTENT_BOTTOM = 744;
const ink = '#202633';
const muted = '#626A75';
const rule = '#D7DDE4';
const heading = '#66883C';
const date = (value: Date) => value.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const paymentDate = (value: Date) => value.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const money = (value: unknown) => Number(value ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amount = (value: unknown) => money(value) + ' INR';
const paymentMethods: Record<string, string> = { UPI: 'UPI', PAYMENT_GATEWAY: 'Online' };
const paymentMethod = (mode: string) => paymentMethods[mode] ?? mode.charAt(0) + mode.slice(1).toLowerCase().replaceAll('_', ' ');

export function renderInvoicePdf(doc: PDFKit.PDFDocument, invoice: Invoice, settings: Settings, requestedVersion?: string) {
  const supplier = invoiceSupplier(invoice, settings, Boolean(requestedVersion));
  const issuer = supplier.name;
  const gstin = supplier.gstin;
  const taxable = Number(invoice.taxAmount) > 0;
  const billKinds = new Set(invoice.items.map((item) => item.type === 'CUSTOM' && invoice.treatmentNonRefundable ? 'TREATMENT' : /\bvideo[\s-]*consult/i.test(item.description) ? 'VIDEO CONSULTATION' : item.service?.resourceType === 'TREATMENT_ROOM' ? 'TREATMENT' : /^advance\b/i.test(item.description) ? 'ADVANCE' : /^follow-?up\b/i.test(item.description) ? 'FOLLOW-UP' : item.service?.resourceType === 'CONSULTATION' || /\bconsult(?:ation|ancy|ing)\b/i.test(item.description) ? 'CONSULTATION' : 'OTHER SERVICE'));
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
  const phone = supplier.phone;
  const address = supplier.address;
  const payments = versionAllocations
    .map((allocation) => ({
      at: allocation.payment.paidAt,
      reference: allocation.payment.paymentNo,
      method: paymentMethod(allocation.payment.mode),
      value: Number(allocation.amount),
      kind: 'payment' as const,
    }));
  const refunds = includedRefunds
    .map((refund) => ({
      at: refund.processedAt!,
      reference: refund.refundNo,
      method: refund.refundMethod ? paymentMethod(refund.refundMethod) : 'Refund',
      value: -Number(refund.amount),
      kind: 'refund' as const,
    }));
  const history = [...payments, ...refunds].sort((a, b) => a.at.getTime() - b.at.getTime() || a.reference.localeCompare(b.reference));
  let y = 0;

  const drawRule = (at: number) => doc.moveTo(LEFT, at).lineTo(RIGHT, at).lineWidth(0.6).strokeColor(rule).stroke();
  const nextPage = () => {
    doc.addPage();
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
  // Letterhead: who is billing, with the registration and GST numbers kept in Settings.
  const NAME_X = 153;
  const CONTACT_X = 370;
  doc.image(reviveLogoPng, LEFT, 54, { fit: [90, 44] });
  doc.font('Helvetica-Bold').fontSize(14).fillColor(ink).text(issuer, NAME_X, 51, { width: RIGHT - NAME_X });
  const headerTop = 51 + doc.heightOfString(issuer, { width: RIGHT - NAME_X }) + 8;
  const credentials = [
    settings.clinicName && settings.clinicName !== issuer ? settings.clinicName : '',
    settings.qualifications || '',
    supplier.registration ? 'REG NO. ' + supplier.registration : '',
    gstin ? 'GST NO. ' + gstin : '',
  ].filter(Boolean).flatMap((value) => wrap(value, CONTACT_X - NAME_X - 14, 'Helvetica', 8.5));
  const contact = [phone && 'Phone ' + phone, settings.clinicEmail || '', settings.website || '', address]
    .filter(Boolean).flatMap((value) => wrap(value, RIGHT - CONTACT_X, 'Helvetica', 8.5));
  drawLines(credentials, NAME_X, headerTop, 'Helvetica', 8.5, 13);
  drawLines(contact, CONTACT_X, headerTop, 'Helvetica', 8.5, 13);
  y = Math.max(108, headerTop + Math.max(credentials.length, contact.length) * 13 + 5);
  drawRule(y);

  // Patient.
  y += 11;
  const patientName = wrap(invoice.recipientName || invoice.patient.fullName, 205, 'Helvetica-Bold', 9.5);
  const patientDetails = [
    'Patient ID: ' + invoice.patient.patientNo,
    cleanPhone(invoice.recipientMobile || invoice.patient.mobile),
    invoice.recipientAddress || invoice.patient.address || '',
    invoice.recipientGstin ? 'GST NO. ' + invoice.recipientGstin : '',
  ].filter(Boolean).flatMap((value) => wrap(value, 205, 'Helvetica', 8.5));
  const sex = invoice.patient.sex ? invoice.patient.sex.charAt(0) + invoice.patient.sex.slice(1).toLowerCase() : '';
  const supply = [
    'Branch: ' + (invoice.branchName || invoice.branch.name),
    taxable && invoice.placeOfSupplyState ? 'Place of supply: ' + invoice.placeOfSupplyState + (invoice.placeOfSupplyCode ? ' (' + invoice.placeOfSupplyCode + ')' : '') : '',
  ].filter(Boolean).flatMap((value) => wrap(value, RIGHT - CONTACT_X, 'Helvetica', 8.5));
  drawLines(patientName, LEFT, y, 'Helvetica-Bold', 9.5, 13);
  drawLines(patientDetails, LEFT, y + patientName.length * 13, 'Helvetica', 8.5, 12.5);
  if (sex) drawLines([sex], 268, y, 'Helvetica', 8.5, 12.5);
  drawLines(supply, CONTACT_X, y, 'Helvetica', 8.5, 12.5);
  y += Math.max(patientName.length * 13 + patientDetails.length * 12.5, supply.length * 12.5) + 6;
  drawRule(y);

  // Bill and receipt identity.
  y += 14;
  const labelled = (label: string, value: string, top: number) => {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ink);
    const width = doc.widthOfString(value);
    doc.text(value, RIGHT - width, top, { lineBreak: false });
    doc.font('Helvetica').text(label, RIGHT - width - doc.widthOfString(label) - 3, top, { lineBreak: false });
  };
  doc.font('Helvetica').fontSize(8.5).fillColor(ink).text('By: ', LEFT, y, { lineBreak: false });
  doc.font('Helvetica-Bold').text(issuer, LEFT + 17, y, { width: 250, height: 11, ellipsis: true });
  const versionLabel = requestedVersion === 'original' ? 'BILL AS ISSUED' : requestedVersion ? `BILL AFTER PAYMENT ${versionAllocations.length}` : '';
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ink).text([taxable ? 'TAX INVOICE' : billTitle, versionLabel].filter(Boolean).join(' - '), 318, y, { width: RIGHT - 318, align: 'right' });
  y += 17;
  doc.font('Helvetica').fontSize(14).fillColor(heading).text(paid > 0 ? 'Payments' : 'Bill', LEFT, y, { lineBreak: false });
  let identityY = y + 2;
  if (latestAllocation) {
    labelled('Date:', date(latestAllocation.payment.paidAt), identityY);
    labelled('Receipt Number:', latestAllocation.payment.paymentNo, identityY + 12);
    identityY += 32;
  }
  labelled('Date:', date(invoice.invoiceDate), identityY);
  labelled('Invoice Number:', invoice.invoiceNo, identityY + 12);
  doc.font('Helvetica').fontSize(8.5).fillColor(muted).text(paid > 0 ? 'Received with thanks, amount of ' + amount(paid) + ' towards the following :' : 'Amount payable towards the following :', LEFT, y + 24, { width: 290 });
  y = Math.max(identityY + 32, y + 52);

  // Item rows are measured before drawing; long descriptions continue in a fresh row.
  const itemHeader = () => {
    doc.rect(LEFT, y, WIDTH, 28).fill('#DEDEDE');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ink)
      .text('#', 54, y + 10, { width: 18 })
      .text('Treatments & Products', 78, y + 10, { width: 200 })
      .text('Unit', 290, y + 5, { width: 70, align: 'right' })
      .text('Cost INR', 290, y + 16, { width: 70, align: 'right' })
      .text('Qty', 375, y + 10, { width: 50, align: 'center' })
      .text('Total Cost INR', 440, y + 10, { width: 102, align: 'right' });
    y += 28;
  };
  ensureSpace(72);
  itemHeader();
  for (const [index, item] of invoice.items.entries()) {
    const descriptions = wrap(item.description, 207, 'Helvetica', 8.5);
    const extras = [
      'Date   ' + date(invoice.invoiceDate),
      item.sacCode ? 'SAC / HSN: ' + item.sacCode : '',
      Number(item.discount) > 0 ? 'Discount: ' + amount(item.discount) : '',
      Number(item.taxAmount) > 0 ? 'GST ' + Number(item.taxPercent) + '%: ' + amount(item.taxAmount) : '',
    ].filter(Boolean).flatMap((value) => wrap(value, 207, 'Helvetica', 8));
    for (let offset = 0; offset < descriptions.length; offset += 18) {
      const first = offset === 0;
      const lines = first ? descriptions.slice(offset, offset + 18) : ['(continued)', ...descriptions.slice(offset, offset + 18)];
      const rowExtras = offset + 18 >= descriptions.length ? extras : [];
      const rowHeight = 16 + lines.length * 12 + rowExtras.length * 11;
      if (ensureSpace(rowHeight)) itemHeader();
      if (first) {
        doc.font('Helvetica').fontSize(8.5).fillColor(ink)
          .text(index + 1 + '.', 54, y + 9, { width: 20 })
          .text(money(item.unitPrice), 290, y + 9, { width: 70, align: 'right' })
          .text(String(Number(item.quantity)), 375, y + 9, { width: 50, align: 'center' })
          .text(money(Number(item.unitPrice) * Number(item.quantity)), 440, y + 9, { width: 102, align: 'right' });
      }
      drawLines(lines, 78, y + 9, 'Helvetica', 8.5, 12);
      drawLines(rowExtras, 78, y + 9 + lines.length * 12, 'Helvetica', 8, 11);
      y += rowHeight;
      if (index < invoice.items.length - 1) drawRule(y);
    }
  }

  // A single payment is covered by the totals. Several payments or refunds are listed one by one.
  if (history.length > 1) {
    ensureSpace(82);
    y += 8;
    const historyHeading = (continued = false) => {
      doc.font('Helvetica-Bold').fontSize(10).fillColor(heading).text(continued ? 'Payment history (continued)' : 'Payment history', LEFT, y);
      y += 20;
      doc.rect(LEFT, y, WIDTH, 26).fill('#DEDEDE');
      doc.font('Helvetica-Bold').fontSize(8).fillColor(ink)
        .text('Date and time', 56, y + 9, { width: 109 })
        .text('Reference', 170, y + 9, { width: 160 })
        .text('Method', 336, y + 9, { width: 86 })
        .text('Amount INR', 429, y + 9, { width: 111, align: 'right' });
      y += 26;
    };
    historyHeading();
    for (const entry of history) {
      if (ensureSpace(31)) historyHeading(true);
      doc.font('Helvetica').fontSize(8).fillColor(ink)
        .text(paymentDate(entry.at), 56, y + 10, { width: 109, height: 14, ellipsis: true })
        .text(entry.reference, 170, y + 10, { width: 160, height: 14, ellipsis: true })
        .text(entry.kind === 'refund' ? 'Refund' : entry.method, 336, y + 10, { width: 86, height: 14, ellipsis: true })
        .text(money(entry.value), 429, y + 10, { width: 111, align: 'right' });
      y += 31;
      drawRule(y);
    }
  }

  const taxAmount = Number(invoice.taxAmount);
  const halfTax = Math.round(taxAmount * 50) / 100;
  const taxRates = new Set(invoice.items.filter((item) => Number(item.taxAmount) > 0).map((item) => Number(item.taxPercent)));
  const taxRate = taxRates.size === 1 ? taxRates.values().next().value! : undefined;
  const taxLabel = (name: string, share: number) => name + (taxRate === undefined ? '' : ' (' + taxRate * share + '%)');
  const statementDate = date(history.at(-1)?.at ?? invoice.invoiceDate);
  const splitPayment = latestAllocation && !refunds.length && previousPaid > 0.005;
  const totals: Array<{ label: string; value: number }> = [
    { label: 'Total Cost:', value: Number(invoice.subtotal) },
    ...(Number(invoice.discount) > 0 ? [{ label: 'Discount:', value: -Number(invoice.discount) }] : []),
    ...(!taxable ? [] : invoice.taxKind === 'CGST_SGST' ? [{ label: taxLabel('CGST', 0.5) + ':', value: halfTax }, { label: taxLabel('SGST', 0.5) + ':', value: taxAmount - halfTax }] : [{ label: taxLabel(invoice.taxKind === 'IGST' ? 'IGST' : 'GST', 1) + ':', value: taxAmount }]),
    { label: 'Grand Total:', value: Number(invoice.totalAmount) },
    ...(splitPayment ? [{ label: 'Previously Received:', value: previousPaid }, { label: 'Amount Received on ' + date(latestAllocation.payment.paidAt) + ':', value: Number(latestAllocation.amount) }]
      : paid > 0 ? [{ label: 'Amount Received on ' + statementDate + ':', value: paid }] : []),
    ...(adjustment > 0.005 ? [{ label: 'Adjustment:', value: adjustment }] : []),
    { label: 'Balance Amount on ' + statementDate + ':', value: balance },
  ];
  ensureSpace(totals.length * 21 + 8);
  for (const row of totals) {
    doc.moveTo(320, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(rule).stroke();
    doc.font('Helvetica').fontSize(8.5).fillColor(ink).text(row.label, 300, y + 7, { width: 160, align: 'right' });
    doc.fontSize(9).text(amount(row.value), 460, y + 6.5, { width: 82, align: 'right' });
    y += 21;
  }
  y += 8;

  const modes = [...new Set(payments.map((payment) => payment.method))].join(', ');
  const terms = invoice.terms || settings.invoiceTerms || '';
  const details: Array<[string, string]> = [
    ['Mode of Payment', modes],
    ['Amount in words', amountInWords(Number(invoice.totalAmount))],
    ['Valid till', invoice.validUntil ? date(invoice.validUntil) : ''],
    ['Notes', invoice.notes || ''],
    ['Terms', [invoice.treatmentNonRefundable ? 'Treatment payments are non-refundable.' : '', terms].filter(Boolean).join('\n')],
  ];
  for (const [title, value] of details) {
    if (!value.trim()) continue;
    const label = title + ' : ';
    doc.font('Helvetica').fontSize(8.5);
    const indent = doc.widthOfString(label);
    const font = title === 'Mode of Payment' || title === 'Valid till' ? 'Helvetica-Bold' : 'Helvetica';
    for (const [index, line] of wrap(value, WIDTH - indent, font, 8.5).entries()) {
      ensureSpace(13);
      if (index === 0) doc.font('Helvetica').fontSize(8.5).fillColor(muted).text(label, LEFT, y, { lineBreak: false });
      drawLines([line], LEFT + indent, y, font, 8.5, 12);
      y += 12;
    }
    y += 5;
  }

  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(pages.start + index);
    doc.font('Helvetica').fontSize(7.5).fillColor(muted)
      .text('Generated On: ' + date(new Date()), LEFT, 778, { width: 130, lineBreak: false })
      .text(settings.invoiceFooter || 'Computer Generated, No Signature Required', 180, 778, { width: 240, height: 10, align: 'center', ellipsis: true })
      .text(`Page ${index + 1} of ${pages.count}`, 468, 778, { width: 80, align: 'right' });
  }
}
