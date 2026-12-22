import PDFDocument from 'pdfkit';
import path from 'node:path';
import fs from 'node:fs';
import { englishDirection, marathiDigits, marathiDirection } from '../shared/prescription-directions.js';
import { marathiLabel } from './prescription-marathi.js';

export type PrintPrescription = {
  printLanguage?: string; prescriptionNo: string; prescribedAt: Date; consultationSummary?: string | null;
  consultationNotes?: string | null; patientHistory?: string | null; diagnosisSummary?: string | null;
  diagnoses: string[]; treatments: string[]; suggestedTreatments?: string[]; generalSuggestions: string[]; investigations: string[];
  instructions?: string | null; precautions?: string | null; followUpDays?: number | null;
  height?: unknown; weight?: unknown;
  patient: { fullName: string; age: number | null; sex: string | null };
  items: Array<{ medicineName: string; medicineType: string | null; dosage: string; route?: string | null; frequency: string; duration: string; instructions: string | null }>;
};
export type PrintOptions = { preview?: boolean; xMm?: number; yMm?: number; test?: boolean };
const mm = 72 / 25.4;
const localTemplate = path.resolve(process.cwd(), 'assets/prescription-letterhead.png');
const template = fs.existsSync(localTemplate) ? localTemplate : path.resolve(process.cwd(), 'backend/assets/prescription-letterhead.png');

// The CorelDRAW export has a 595 × 841 point MediaBox. These coordinates
// leave the left services column and the bottom pre-printed disclaimer clear.
const paper: [number, number] = [595, 841];
const body = { x: 176, width: 385, top: 185, bottom: 735 };
const rxHeaderHeight = 27;
const consultationArea = { x: 35, width: 127, top: 182, bottom: 252 };
// The physical letterhead's patient labels sit lower than their digital artwork.
// These field offsets do not move the Rx body or replace device calibration.
const patientFields = {
  name: { x: 72, y: 109, printShiftY: 11 },
  age: { x: 62, y: 136, printShiftY: 8 },
  sex: { x: 300, y: 134, printShiftY: 12 },
  diagnosis: { x: 89, y: 160, printShiftY: 8 },
  day: { x: 491, y: 106, printShiftY: 13.5 },
  month: { x: 516, y: 106, printShiftY: 13.5 },
  year: { x: 555, y: 106, printShiftY: 13.5 },
  height: { x: 457, y: 130, printShiftY: 8 },
  weight: { x: 457, y: 147, printShiftY: 8 },
};
const footer = { signatureY: 753, followUpY: 775, followUpHeight: 24 };
const padX = 8;
const padY = 3;
const valueSize = 9.5;
const headingSize = 10;
const devanagari = /[\u0900-\u097f]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function fontRuns(doc: PDFKit.PDFDocument, value: string, size: number, bold: boolean) {
  const segments = value.match(/[\u0900-\u097f\u200c\u200d]+|[^\u0900-\u097f\u200c\u200d]+/gu) ?? [];
  return segments.map((segment) => {
    const font = devanagari.test(segment)
      ? path.join(path.dirname(template), 'fonts', `NotoSansDevanagari-${bold ? 'Bold' : 'Regular'}.ttf`)
      : bold ? 'Helvetica-Bold' : 'Helvetica';
    const width = doc.font(font).fontSize(size).widthOfString(segment);
    return { segment, font, width };
  });
}

function measureText(doc: PDFKit.PDFDocument, value: string, size: number, bold = false) {
  return fontRuns(doc, value, size, bold).reduce((width, run) => width + run.width, 0);
}

type Cell = { label?: string; value?: string | null };
type FilledCell = Cell & { value: string };
type MeasuredCell = { label?: string; width: number; lines: string[] };
type Row = MeasuredCell[];

function filledCells(cells: Cell[]): FilledCell[] {
  return cells.filter((cell): cell is FilledCell => Boolean(cell.value?.trim()));
}

function wrapText(doc: PDFKit.PDFDocument, value: string, width: number, size: number, bold = false) {
  const measure = (text: string) => measureText(doc, text, size, bold);
  const lines: string[] = [];
  for (const paragraph of value.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      // Split an overlong word without dropping characters or clipping the cell.
      if (measure(word) <= width) {
        line = word;
        continue;
      }
      for (const { segment: character } of graphemes.segment(word)) {
        if (measure(line + character) > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function renderPrescription(p: PrintPrescription, options: PrintOptions = {}): Promise<Buffer> {
  // Printer calibration corrects the physical overlay. The digital preview is already registered to the artwork.
  const dx = options.preview ? 0 : (options.xMm ?? 0) * mm;
  const dy = options.preview ? 0 : (options.yMm ?? 0) * mm;
  const marathi = p.printLanguage === 'mr';
  const t = marathi ? marathiLabel : (label: string) => label;
  const direction = (value?: string | null) => marathi && value != null ? marathiDirection(value) : value;
  const selectedDirections = (value?: string | null) => value?.split('\n').map(marathi ? marathiDirection : englishDirection).join('\n');
  const leading = marathi ? 13 : 11;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: paper, layout: 'portrait', margin: 0, autoFirstPage: false, pdfVersion: '1.6' });
    // PDFKit has no option for PrintScaling. Set the viewer preference in its document catalog.
    const catalog = (doc as PDFKit.PDFDocument & { _root: { data: { ViewerPreferences?: PDFKit.PDFKitReference } } })._root;
    catalog.data.ViewerPreferences = doc.ref({ PrintScaling: 'None' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const text = (value: string, x: number, y: number, size = 10, bold = false) => {
      const mixed = devanagari.test(value);
      let left = x + dx;
      for (const { segment, font, width } of fontRuns(doc, value, size, bold)) {
        doc.font(font).fontSize(size).fillColor('black').text(segment, left, y + dy + (mixed ? size * 0.8 : 0), {
          lineBreak: false, baseline: mixed ? 'alphabetic' : undefined,
        });
        left += width;
      }
    };
    const border = (x: number, y: number, width: number, height: number) => {
      doc.lineWidth(0.55).strokeColor('#646464').rect(x + dx, y + dy, width, height).stroke();
    };
    const rule = (x1: number, y1: number, x2: number, y2: number) => {
      doc.lineWidth(0.55).strokeColor('#646464').moveTo(x1 + dx, y1 + dy).lineTo(x2 + dx, y2 + dy).stroke();
    };
    const patientField = (value: string, field: keyof typeof patientFields) => {
      const { x, y, printShiftY } = patientFields[field];
      text(value, x, y + (options.preview ? 0 : printShiftY));
    };

    const [day, month, year] = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric',
    }).format(p.prescribedAt).split('/');
    const diagnosis = p.diagnoses.length ? p.diagnoses.join(', ') : p.diagnosisSummary ?? '';
    const nameLines = wrapText(doc, p.patient.fullName, 350, 10);
    const diagnosisLines = wrapText(doc, diagnosis, 460, 10);
    const reference = `Ref ${p.prescriptionNo}`;
    const referenceFits = wrapText(doc, `${reference} - continued`, body.width - 64, 9).length === 1;
    let pageNumber = 0;
    let y = body.top;
    let inRx = false;
    let rxHeaderPending = false;

    function drawFollowUp() {
      if (!p.followUpDays) return;
      const followUp = marathi
        ? `${marathiDigits(p.followUpDays)} दिवसांनी पुन्हा तपासणीसाठी या`
        : `Follow up after ${p.followUpDays} ${p.followUpDays === 1 ? 'day' : 'days'}`;
      const width = measureText(doc, followUp, 10, true) + 2 * padX;
      border(body.x, footer.followUpY, width, footer.followUpHeight);
      text(followUp, body.x + padX, footer.followUpY + 7, 10, true);
    }

    function newPage() {
      if (pageNumber > 0) drawFollowUp();
      doc.addPage();
      pageNumber += 1;
      if (options.preview) doc.image(template, 0, 0, { width: paper[0], height: paper[1] });

      patientField(nameLines[0], 'name');
      patientField(String(p.patient.age ?? ''), 'age');
      patientField(p.patient.sex ?? '', 'sex');
      patientField(diagnosisLines[0], 'diagnosis');
      patientField(day, 'day');
      patientField(month, 'month');
      if (year.startsWith('202')) patientField(year.slice(-1), 'year');
      if (p.height != null) patientField(`Height: ${p.height} cm`, 'height');
      if (p.weight != null) patientField(`Weight: ${p.weight} kg`, 'weight');

      y = body.top;
      if (inRx) drawRxHeader();
    }

    function drawRxHeader() {
      text('Rx', body.x, y, 13, true);
      const ref = referenceFits
        ? `${reference}${pageNumber > 1 ? ' - continued' : ''}`
        : pageNumber > 1 ? 'Prescription continued' : 'Prescription reference below';
      text(ref, body.x + body.width - measureText(doc, ref, 9), y + 3, 9);
      rule(body.x, y + 19, body.x + body.width, y + 19);
      y += rxHeaderHeight;
      rxHeaderPending = false;
    }

    function measureRow(cells: FilledCell[], availableWidth = body.width): Row {
      const width = availableWidth / cells.length;
      return cells.map((cell) => ({
        label: cell.label ? t(cell.label) : undefined,
        width,
        lines: wrapText(doc, cell.value.trim(), width - 2 * padX, valueSize),
      }));
    }

    const countLines = (row: Row) => Math.max(...row.map((cell) => cell.lines.length));
    const rowPadding = (row: Row) => 2 * padY + (row.some((cell) => cell.label) ? leading : 0);
    const rowHeight = (row: Row) => rowPadding(row) + countLines(row) * leading;
    const headerHeight = (lines: string[]) => lines.length ? 2 * padY + lines.length * leading : 0;

    function drawRow(row: Row, offset: number, count: number, area: { x: number; width: number }, top: number) {
      const labelHeight = row.some((cell) => cell.label) ? leading : 0;
      const height = 2 * padY + labelHeight + count * leading;
      border(area.x, top, area.width, height);
      let x = area.x;
      for (const cell of row) {
        if (x > area.x) rule(x, top, x, top + height);
        const lines = cell.lines.slice(offset, offset + count);
        if (cell.label && lines.length) text(cell.label, x + padX, top + padY, 8.5, true);
        lines.forEach((value, index) => text(value, x + padX, top + padY + labelHeight + index * leading, valueSize));
        x += cell.width;
      }
      return height;
    }

    function drawHeading(lines: string[], area: { x: number; width: number }, top: number) {
      if (!lines.length) return 0;
      const height = headerHeight(lines);
      border(area.x, top, area.width, height);
      lines.forEach((value, index) => text(value, area.x + padX, top + padY + index * leading, headingSize, true));
      return height;
    }

    function drawConsultation(cells: FilledCell[]) {
      const overflow: FilledCell[] = [];
      let top = consultationArea.top;
      for (const cell of cells) {
        const row = measureRow([cell], consultationArea.width);
        if (top + rowHeight(row) > consultationArea.bottom) {
          overflow.push(cell);
          continue;
        }
        top += drawRow(row, 0, countLines(row), consultationArea, top);
      }
      return overflow;
    }

    function drawPanel(title: string | null, cells: Cell[][], shortTitle = title) {
      const rows = cells.map(filledCells).filter((row) => row.length > 0).map((row) => measureRow(row));
      const startingRowHeight = (row: Row) => rowPadding(row) + Math.min(2, countLines(row)) * leading;
      const pageCapacity = body.bottom - body.top - (inRx ? rxHeaderHeight : 0);
      // Large rows can start in the remaining space instead of leaving a mostly empty page behind.
      const keepTogetherLimit = pageCapacity / 2;
      const continuedHeading = shortTitle ? wrapText(doc, `${shortTitle} (${t('continued')})`, body.width - 2 * padX, headingSize, true) : [];
      let heading = title ? wrapText(doc, title, body.width - 2 * padX, headingSize, true) : [];
      // Flow long names across pages so titles stay inside the writing area.
      if (title && shortTitle && headerHeight(heading) + (rows[0] ? startingRowHeight(rows[0]) : 0) > pageCapacity) {
        rows.unshift(measureRow([{ label: 'Medicine name', value: title }]));
        heading = wrapText(doc, shortTitle, body.width - 2 * padX, headingSize, true);
      }
      const titleHeight = headerHeight(heading);
      const panelHeight = titleHeight + rows.reduce((height, row) => height + rowHeight(row), 0);
      let firstRowHeight = rows[0] ? rowHeight(rows[0]) : 0;
      if (rows[0] && titleHeight + firstRowHeight > keepTogetherLimit) {
        firstRowHeight = startingRowHeight(rows[0]);
      }
      // Keep short sections together and keep each heading with the start of its first row.
      const panelTop = y + (rxHeaderPending ? rxHeaderHeight : 0);
      if ((panelHeight <= keepTogetherLimit && panelTop + panelHeight > body.bottom) || panelTop + titleHeight + firstRowHeight > body.bottom) newPage();
      if (rxHeaderPending) drawRxHeader();

      y += drawHeading(heading, body, y);
      for (const [index, row] of rows.entries()) {
        const total = countLines(row);
        const keepRowTogether = rowHeight(row) + headerHeight(continuedHeading) <= keepTogetherLimit;
        let offset = 0;
        while (offset < total) {
          let capacity = Math.floor((body.bottom - y - rowPadding(row)) / leading);
          const moveWholeRow = index > 0 && offset === 0 && total > capacity && keepRowTogether;
          if (capacity < 1 || moveWholeRow) {
            newPage();
            heading = continuedHeading;
            y += drawHeading(heading, body, y);
            capacity = Math.floor((body.bottom - y - rowPadding(row)) / leading);
          }
          const count = Math.min(total - offset, capacity);
          y += drawRow(row, offset, count, body, y);
          offset += count;
        }
      }
      y += 4;
    }

    newPage();
    const consultation = filledCells([
      { label: 'Prescription reference', value: referenceFits ? undefined : p.prescriptionNo },
      { label: 'Patient name', value: nameLines.length > 1 ? p.patient.fullName : undefined },
      { label: 'Prescription date', value: year.startsWith('202') ? undefined : [day, month, year].join('/') },
      { label: 'Patient history', value: direction(p.patientHistory) },
    ]);
    const consultationOverflow = drawConsultation(consultation);

    const beforeTreatment = filledCells([
      { label: 'Diagnosis continued', value: diagnosisLines.slice(1).join(' ') },
      { label: 'Consultation notes', value: p.consultationNotes },
    ]);
    if (beforeTreatment.length) drawPanel(null, beforeTreatment.map((cell) => [cell]));

    inRx = true;
    rxHeaderPending = true;
    p.items.forEach((item, index) => {
      drawPanel(`${index + 1}. ${item.medicineName}`, [
        [{ value: selectedDirections(item.dosage) }, { value: selectedDirections(item.frequency) }, { value: selectedDirections(item.duration) }],
        [{ label: 'Route', value: direction(item.route) }],
        [{ value: selectedDirections(item.instructions) }],
      ], `${t('Medicine')} ${index + 1}`);
    });
    if (consultationOverflow.length) drawPanel(null, consultationOverflow.map((cell) => [cell]));

    const advice = filledCells([
      { label: 'Treatment provided', value: p.treatments.map(direction).join(', ') },
      { label: 'General suggestions', value: p.generalSuggestions.map(direction).join(', ') },
      { label: 'Investigations / Advice', value: p.investigations.map(direction).join(', ') },
      { label: 'Instructions', value: direction(p.instructions) },
      { label: 'Precautions', value: direction(p.precautions) },
      { label: 'Suggested treatments', value: p.suggestedTreatments?.map(direction).join(', ') },
    ]);
    if (advice.length) drawPanel(t('Advice'), advice.map((cell) => [cell]));
    if (rxHeaderPending) {
      if (y + rxHeaderHeight > body.bottom) newPage();
      else drawRxHeader();
    }

    // The signature goes above the follow-up on the final page.
    text(t('Doctor signature'), body.x, footer.signatureY, 9);
    rule(body.x + 84, footer.signatureY + 9, body.x + 235, footer.signatureY + 9);
    drawFollowUp();
    doc.end();
  });
}

export function renderPrescriptionTest(options: PrintOptions = {}) {
  return renderPrescription({ prescriptionNo: 'TEST PRINT', prescribedAt: new Date(), patient: { fullName: 'Sample Patient', age: 35, sex: 'FEMALE' }, diagnoses: ['Sample diagnosis'], treatments: ['Sample treatment'], suggestedTreatments: ['Sample suggested treatment'], generalSuggestions: ['Sample suggestion'], investigations: ['Sample investigation'], height: 165, weight: 65, followUpDays: 30, items: [{ medicineName: 'Sample medicine', medicineType: null, dosage: 'Sample dose', frequency: 'Once daily', duration: '7 days', instructions: null }] }, options);
}
