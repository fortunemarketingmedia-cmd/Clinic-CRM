import PDFDocument from 'pdfkit';
import path from 'node:path';
import fs from 'node:fs';

export type PrintPrescription = {
  prescriptionNo: string; prescribedAt: Date; consultationType?: string | null; consultationSummary?: string | null;
  consultationNotes?: string | null; patientHistory?: string | null; diagnosisSummary?: string | null;
  diagnoses: string[]; treatments: string[]; generalSuggestions: string[]; investigations: string[];
  instructions?: string | null; precautions?: string | null; followUpDays?: number | null;
  height?: unknown; weight?: unknown;
  patient: { fullName: string; age: number | null; sex: string | null };
  items: Array<{ medicineName: string; medicineType: string | null; strength: string | null; strengthUnit: string | null; dosage: string; route?: string | null; timing?: string | null; frequency: string; duration: string; instructions: string | null }>;
};
export type PrintOptions = { preview?: boolean; xMm?: number; yMm?: number; test?: boolean };
const mm = 72 / 25.4;
const localTemplate = path.resolve(process.cwd(), 'assets/prescription-letterhead.png');
const template = fs.existsSync(localTemplate) ? localTemplate : path.resolve(process.cwd(), 'backend/assets/prescription-letterhead.png');

export function renderPrescription(p: PrintPrescription, options: PrintOptions = {}): Promise<Buffer> {
  const dx = (options.xMm ?? 0) * mm, dy = (options.yMm ?? 0) * mm;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [595, 841], margin: 0, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const page = () => { doc.addPage(); if (options.preview) doc.image(template, 0, 0, { width: 595, height: 841 }); };
    const text = (value: string, x: number, y: number, width: number, size = 10, bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('black').text(value, x + dx, y + dy, { width, lineBreak: false });
    };
    page();
    const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(p.prescribedAt).split('/');
    doc.font('Helvetica').fontSize(10);
    let shortName = p.patient.fullName;
    while (shortName && doc.widthOfString(shortName) > 350) shortName = shortName.slice(0, -1);
    text(shortName, 70, 108, 350, 10); text(String(p.patient.age ?? ''), 62, 135, 180); text(p.patient.sex ?? '', 300, 133, 110);
    text(date[0], 490, 104.5, 14); text(date[1], 515, 104.5, 14); if (date[2].startsWith('202')) text(date[2].slice(-1), 554, 104.5, 10);
    const diagnosis = p.diagnoses.length ? p.diagnoses.join(', ') : p.diagnosisSummary ?? '';
    // The printed diagnosis field has one line; overflow continues in the writing area.
    doc.font('Helvetica').fontSize(10);
    let firstDiagnosis = diagnosis;
    while (firstDiagnosis && doc.widthOfString(firstDiagnosis) > 450) firstDiagnosis = firstDiagnosis.slice(0, -1);
    if (firstDiagnosis.length < diagnosis.length && firstDiagnosis.lastIndexOf(' ') > 0) firstDiagnosis = firstDiagnosis.slice(0, firstDiagnosis.lastIndexOf(' '));
    text(firstDiagnosis, 89, 159, 450);
    let y = 187;
    let continuation = '';
    const line = (value: string, bold = false, size = 10) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
      const width = 365;
      for (const paragraph of value.split('\n')) {
        let remaining = paragraph.trim();
        if (!remaining) { y += 13; continue; }
        while (remaining) {
          let cut = remaining.length;
          while (cut > 1 && doc.widthOfString(remaining.slice(0, cut)) > width) cut--;
          if (cut < remaining.length) { const space = remaining.lastIndexOf(' ', cut); if (space > 0) cut = space; }
          if (y > 735) { page(); y = 187; text(`${p.prescriptionNo} (continued)`, 175, y, width, 8, true); y += 17; if (continuation) { text(continuation, 175, y, width, 9, true); y += 15; } }
          text(remaining.slice(0, cut), 175, y, width, size, bold); y += size + 5;
          remaining = remaining.slice(cut).trimStart();
        }
      }
    };
    const section = (title: string, value?: string | null) => { if (value?.trim()) { line(`${title}: ${value}`); y += 5; } };
    line(`Ref: ${p.prescriptionNo}`, false, 8);
    if (shortName !== p.patient.fullName) section('Patient', p.patient.fullName);
    if (!date[2].startsWith('202')) section('Prescription date', date.join('/'));
    if (p.consultationType && !/^consultation$/i.test(p.consultationType)) line(p.consultationType, false, 9);
    section('Consultation notes', p.consultationNotes); section('Patient history', p.patientHistory);
    if (diagnosis.length > firstDiagnosis.length) section('Diagnosis continued', diagnosis.slice(firstDiagnosis.length).trim());
    if (p.height || p.weight) section('Height / Weight', `${p.height || '-'} cm / ${p.weight || '-'} kg`);
    line('Rx', true, 13); y += 2;
    p.items.forEach((item, index) => {
      if (y > 680) { page(); y = 187; text(`${p.prescriptionNo} (continued)`, 175, y, 365, 8, true); y += 17; }
      continuation = `Medicine ${index + 1} (continued)`;
      line(`${index + 1}. ${[item.medicineName, item.strength ? `${item.strength} ${item.strengthUnit ?? ''}`.trim() : ''].filter(Boolean).join(' · ')}`, true, 10.5);
      if (item.medicineType) line(`Type: ${item.medicineType}`, false, 9);
      const directions = [['Dose', item.dosage], ['Route', item.route], ['Frequency', item.frequency], ['Timing', item.timing], ['Duration', item.duration]].filter(([, value]) => value).map(([title, value]) => `${title}: ${value}`).join('  ·  ');
      if (directions) line(directions, false, 9.5);
      if (item.instructions) line(`Instructions: ${item.instructions}`, false, 9.5);
      continuation = '';
      y += 6;
    });
    if (p.followUpDays) { y += 5; line(`Follow up after ${p.followUpDays} days`, true); y += 5; }
    section('Treatments', p.treatments.join(', ')); section('General suggestions', p.generalSuggestions.join(', ')); section('Investigations / Advice', p.investigations.join(', ')); section('Instructions', p.instructions); section('Precautions', p.precautions);
    if (y > 720) { page(); y = 187; text(`${p.prescriptionNo} (continued)`, 175, y, 365, 8, true); y += 20; }
    y += 12;
    line('Doctor signature: __________________________', false, 9);
    doc.end();
  });
}

export function renderPrescriptionTest(options: PrintOptions = {}) {
  return renderPrescription({ prescriptionNo: 'TEST PRINT', prescribedAt: new Date(), patient: { fullName: 'Sample Patient', age: 35, sex: 'FEMALE' }, diagnoses: ['Sample diagnosis'], treatments: ['Sample treatment'], generalSuggestions: ['Sample suggestion'], investigations: ['Sample investigation'], consultationType: 'Consultation', consultationNotes: 'Sample notes for alignment', followUpDays: 30, items: [{ medicineName: 'Sample medicine', medicineType: null, strength: null, strengthUnit: null, dosage: 'Sample dose', frequency: 'Once daily', duration: '7 days', instructions: null }] }, options);
}
