import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { renderPrescription } from './prescription-letterhead.js';
import { applicationInstructionPresets, englishDirection, marathiDirection } from '../shared/prescription-directions.js';
const medicine = { medicineName: 'Example medicine', medicineType: null, dosage: 'Apply', frequency: 'Daily', duration: '7 days', instructions: null };
const sample = { prescriptionNo: 'RX-TEST', prescribedAt: new Date('2026-12-11T00:00:00Z'), patient: { fullName: 'Sample Patient', age: 35, sex: 'FEMALE' }, diagnoses: ['Example'], treatments: [], generalSuggestions: [], investigations: [], items: Array.from({ length: 50 }, () => medicine), followUpDays: 30 };

test('Marathi prescriptions embed the script and preserve English names and custom directions', async () => {
  assert.equal(marathiDirection('Every 6 Hours'), 'दर ६ तासांनी');
  assert.equal(marathiDirection('Apply 1 ml on the scalp at night.'), 'रात्री टाळूवर १ मि.ली. लावा.');
  assert.equal(marathiDirection('7 days'), '७ दिवस');
  assert.equal(marathiDirection('Custom clinician text'), 'Custom clinician text');
  const pdf = await renderPrescription({ ...sample, printLanguage: 'mr', items: [{ ...medicine, dosage: '1 capsule', instructions: 'नमुना सूचना, Example A.' }] });
  assert.match(pdf.toString('latin1'), /NotoSansDevanagari/);
  assert.ok(pageTextPositions(pdf)[0].some((line) => line.value.includes('Example medicine')));
});

test('the English PDF translates previously saved Marathi medicine presets and preserves custom wording', async () => {
  assert.equal(applicationInstructionPresets.length, 26);
  for (const instruction of applicationInstructionPresets) {
    assert.match(marathiDirection(instruction), /[\u0900-\u097f]/u);
    assert.equal(englishDirection(marathiDirection(instruction)), instruction);
  }
  assert.equal(englishDirection('७ दिवस'), '7 days');
  assert.equal(englishDirection('नमुना सूचना'), 'नमुना सूचना');
  assert.equal(marathiDirection('Apply to pimples.'), 'पिंपल्सवर लावणे');
  assert.equal(marathiDirection('Use as soap and for washing hands.'), 'साबण म्हणून आणि हात धुण्यासाठी वापरणे');
  const instruction = applicationInstructionPresets[0];
  const item = { ...medicine, dosage: '१ गोळी', frequency: 'सकाळी\nदुपारी\nरात्री', instructions: marathiDirection(instruction) };
  const text = pageTextPositions(await renderPrescription({ ...sample, items: [item], printLanguage: 'en' }))[0].map(({ value }) => value);
  for (const value of ['1 tablet', 'Morning', 'Afternoon', 'Night', instruction]) assert.ok(text.includes(value), value);
});
test('prescriptions use unrotated A4 portrait pages and request actual-size printing', async () => {
  const print = (await renderPrescription(sample)).toString('latin1');
  const preview = (await renderPrescription(sample, { preview: true })).toString('latin1');
  for (const pdf of [print, preview]) {
    const pageCount = (pdf.match(/\/Type \/Page\b/g) ?? []).length;
    assert.ok(pageCount > 1);
    assert.equal((pdf.match(/\/MediaBox \[0 0 595 841\]/g) ?? []).length, pageCount);
    assert.doesNotMatch(pdf, /\/Rotate\s+(?:90|180|270)\b/);
    assert.match(pdf, /\/ViewerPreferences \d+ 0 R/);
    assert.match(pdf, /\/PrintScaling \/None/);
  }
  assert.doesNotMatch(print, /\/Subtype \/Image/);
  assert.match(preview, /\/Subtype \/Image/);
});

test('one, five and ten medicines render with matching preview and print page counts', async () => {
  const detailed = { ...medicine, route: 'oral', timing: 'after food', instructions: 'Take with water and follow the clinician instructions. '.repeat(12) };
  for (const count of [1, 5, 10]) {
    const prescription = { ...sample, diagnoses: ['Long diagnosis '.repeat(45)], items: Array.from({ length: count }, () => detailed) };
    const print = (await renderPrescription(prescription)).toString('latin1');
    const preview = (await renderPrescription(prescription, { preview: true })).toString('latin1');
    const pages = (pdf: string) => (pdf.match(/\/Type \/Page\b/g) ?? []).length;
    assert.equal(pages(print), pages(preview));
    assert.ok(pages(print) >= 1);
    if (count === 10) assert.ok(pages(print) > 1);
    assert.doesNotMatch(print, /\/Subtype \/Image/);
    assert.match(preview, /\/Subtype \/Image/);
  }
});

function pageCommands(pdf: Buffer) {
  const source = pdf.toString('latin1');
  return Array.from(source.matchAll(/\/Contents (\d+) 0 R/g), ([, id]) => {
    const stream = new RegExp(`\\n${id} 0 obj\\n<<\\n/Length (\\d+)\\n/Filter /FlateDecode\\n>>\\nstream\\n`).exec(source);
    assert.ok(stream, 'Expected a PDFKit page content stream');
    const start = stream.index + stream[0].length;
    return inflateSync(pdf.subarray(start, start + Number(stream[1]))).toString('latin1');
  });
}

function pageTextPositions(pdf: Buffer) {
  return pageCommands(pdf).map((commands) =>
    Array.from(commands.matchAll(/^1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\n[^\n]+ Tf\n\[([^\n]+)\] TJ$/gm), ([, x, baseline, glyphs]) => ({
      x: Number(x),
      y: 841 - Number(baseline),
      value: Array.from(glyphs.matchAll(/<([\da-f]+)>/gi), ([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''),
    })),
  );
}

function pageBoxes(pdf: Buffer) {
  return pageCommands(pdf).map((commands) =>
    Array.from(commands.matchAll(/^([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re$/gm), ([, x, y, width, height]) => ({
      x: Number(x), y: Number(y), width: Number(width), height: Number(height),
    })),
  );
}

test('prescription PDFs use English reference headings and omit extra medicine labels', async () => {
  const item = {
    ...medicine, medicineType: 'Example dosage form', strength: '250', strengthUnit: 'mg', timing: 'after food',
    dosage: 'Custom dose text', instructions: 'Custom instruction text', frequency: 'Morning\nNight', duration: '7 days\n10 days',
  };
  for (const printLanguage of ['en', 'mr']) {
    for (const preview of [false, true]) {
      const prescription = {
        ...sample, consultationType: 'Video Consultation', consultationNotes: 'First note line\nSecond note line',
        patientHistory: 'Recorded history text', printLanguage, items: [item],
      };
      const [page] = pageTextPositions(await renderPrescription(prescription, { preview }));
      const values = page.map((line) => line.value);
      assert.ok(page.some((line) => line.value === `1. ${item.medicineName}`));
      for (const heading of ['Rx', 'Ref RX-TEST']) assert.ok(values.includes(heading));
      for (const hidden of ['Consultation details', 'Type', item.medicineType, 'Timing', item.timing, 'Frequency', 'Duration', 'Dose', 'Application instructions']) assert.ok(!values.includes(hidden));
      for (const hidden of ['Visit type', 'Video Consultation']) assert.ok(!values.includes(hidden));
      assert.ok(values.includes('First note line'));
      assert.ok(values.includes('Second note line'));
      assert.ok(values.includes('Consultation notes'));
      const y = (value: string) => page.find((line) => line.value === value)!.y;
      assert.ok(y('Example') < y('Consultation notes'));
      assert.ok(y('Second note line') < y('Rx'));
      assert.ok(y('Rx') < y(`1. ${item.medicineName}`));
      assert.ok(values.includes('Recorded history text'));
      assert.ok(values.includes(item.dosage));
      assert.ok(values.includes(item.instructions));
      assert.ok(page.every((line) => !line.value.includes('250 mg')));
      if (printLanguage === 'en') {
        for (const direction of ['Morning', 'Night', '7 days', '10 days']) assert.ok(values.includes(direction));
      }
    }
  }
});

test('consultation notes are omitted when blank and continue across pages when long', async () => {
  const prescription = { ...sample, items: [medicine], treatments: ['Example treatment'] };
  const noteLines = Array.from({ length: 60 }, (_, index) => `Consultation entry ${index + 1}`);
  for (const preview of [false, true]) {
    const options = { preview };
    const blank = await renderPrescription({ ...prescription, consultationNotes: ' \n ' }, options);
    const absent = await renderPrescription(prescription, options);
    assert.deepEqual(pageCommands(blank), pageCommands(absent));
    assert.equal(pageBoxes(blank)[0].find((box) => box.x === 176)?.y, 212);

    const pdf = await renderPrescription({
      ...prescription,
      diagnoses: ['Long diagnosis '.repeat(10) + 'DIAGNOSIS-END'],
      consultationNotes: noteLines.join('\n'),
    }, options);
    const pages = pageTextPositions(pdf);
    assert.ok(pages.length > 1);
    assert.ok(pages.every((page) => page.some(({ value }) => value === 'Consultation notes')));
    const lines = pages.flat().filter(({ value }) => value.startsWith('Consultation entry '));
    assert.deepEqual(lines.map(({ value }) => value), noteLines);
    assert.ok(lines.every(({ y }) => y < 735));
    const text = pages.flat().map(({ value }) => value);
    const diagnosisEnd = text.findIndex((value) => value.includes('DIAGNOSIS-END'));
    assert.ok(diagnosisEnd >= 0 && diagnosisEnd < text.indexOf(noteLines[0]));
    assert.ok(text.indexOf(noteLines.at(-1)!) < text.indexOf('Rx'));
    assert.ok(text.indexOf('Rx') < text.indexOf('1. Example medicine'));
    assert.ok(text.indexOf(noteLines.at(-1)!) < text.indexOf('Treatment provided'));
  }
});

test('follow-up repeats at the bottom of every page in print and preview, with a signature on the final page', async () => {
  const compact = { ...sample, items: [medicine], precautions: 'Sample precautions', suggestedTreatments: ['Sample suggested treatment'] };
  const long = { ...compact, items: [{ ...medicine, instructions: 'Text to wrap across pages. '.repeat(120) + 'Last instruction.' }] };
  for (const [prescription, hasContinuation] of [[compact, false], [long, true]] as const) {
    const print = pageTextPositions(await renderPrescription(prescription));
    const preview = pageTextPositions(await renderPrescription(prescription, { preview: true }));
    const bodyText = (pages: ReturnType<typeof pageTextPositions>) => pages.map((page) => page.filter(({ y }) => y >= 180));
    assert.deepEqual(bodyText(preview), bodyText(print));
    assert.equal(print.length > 1, hasContinuation);
    for (const page of print) {
      assert.equal(page.filter((line) => line.value === 'Follow up after 30 days').length, 1);
      const followUp = page.at(-1)!;
      assert.equal(followUp.value, 'Follow up after 30 days');
      assert.ok(followUp.y >= 775 && followUp.y < 800);
    }
    assert.ok(print.slice(0, -1).flat().every((line) => line.value !== 'Doctor signature'));
    const lastPage = print.at(-1)!;
    const followUp = lastPage.at(-1)!;
    assert.equal(followUp.value, 'Follow up after 30 days');
    assert.ok(followUp.y >= 775 && followUp.y < 800);
    assert.ok(lastPage.find((line) => line.value === 'Doctor signature')!.y < followUp.y);
    assert.ok(lastPage.find((line) => line.value === 'Suggested treatments')!.y < 735);
    if (hasContinuation) assert.ok(print.flat().some((line) => line.value.includes('Last instruction.')));
  }
  const noFollowUp = pageTextPositions(await renderPrescription({ ...long, followUpDays: undefined }));
  assert.ok(noFollowUp.flat().every((line) => !line.value.startsWith('Follow up after')));
  assert.equal(noFollowUp.at(-1)?.at(-1)?.value, 'Doctor signature');
});

test('printer calibration moves the print overlay while the preview stays aligned to the artwork', async () => {
  const prescription = { ...sample, items: [medicine] };
  const nominal = pageTextPositions(await renderPrescription(prescription, { preview: true }));
  const preview = pageTextPositions(await renderPrescription(prescription, { preview: true, xMm: 5, yMm: -5 }));
  assert.deepEqual(preview, nominal);
  const adjusted = pageTextPositions(await renderPrescription(prescription, { xMm: 5, yMm: -5 }));
  const footer = nominal[0].at(-1)!;
  const movedFooter = adjusted[0].at(-1)!;
  assert.equal(movedFooter.value, footer.value);
  assert.ok(Math.abs(movedFooter.x - footer.x - 5 * 72 / 25.4) < 0.001);
  assert.ok(Math.abs(movedFooter.y - footer.y + 5 * 72 / 25.4) < 0.001);
  const print = pageTextPositions(await renderPrescription(prescription));
  const fields = ['Sample Patient', '35', 'FEMALE', 'Example', '11', '12', '6'];
  for (const value of fields) {
    const original = preview[0].find((line) => line.value === value)!;
    const aligned = print[0].find((line) => line.value === value)!;
    const offset = adjusted[0].find((line) => line.value === value)!;
    assert.ok(aligned.y - original.y >= 8, value);
    assert.ok(Math.abs(offset.x - aligned.x - 5 * 72 / 25.4) < 0.001, value);
    assert.ok(Math.abs(offset.y - aligned.y + 5 * 72 / 25.4) < 0.001, value);
  }
});

test('height and weight print below the date, outside any box', async () => {
  const pdf = await renderPrescription({ ...sample, height: 165, weight: 65, items: [medicine] });
  const [boxes] = pageBoxes(pdf);
  const sidebar = boxes.filter((box) => box.x < 176);
  assert.equal(sidebar.length, 0);
  const [text] = pageTextPositions(pdf);
  const printedDate = text.find(({ value }) => value === '11')!;
  const height = text.find(({ value }) => value === 'Height: 165 cm')!;
  const weight = text.find(({ value }) => value === 'Weight: 65 kg')!;
  const firstMedicine = text.find(({ value }) => value === '1. Example medicine')!;
  assert.equal(height.x, weight.x);
  assert.ok(height.x > 450 && printedDate.y < height.y && height.y < weight.y && weight.y < 180);
  assert.ok(firstMedicine.x >= 176 && firstMedicine.y < 225);
  assert.equal(boxes.find((box) => box.x === 176)?.y, 212);
});

test('long medicine titles and mixed directions stay inside non-overlapping rows on every page', async () => {
  const pdf = await renderPrescription({
    ...sample,
    prescriptionNo: 'EXTENDED-REFERENCE-'.repeat(10) + 'REFERENCE-END',
    patientHistory: 'Example patient history. '.repeat(55) + 'HISTORY-END',
    items: [
      { ...medicine, medicineName: 'Example compound specification. '.repeat(150) + 'COMPOUND-END' },
      { ...medicine, dosage: 'Example dosage description. '.repeat(120) + 'DOSE-END', frequency: 'F'.repeat(900) + ' FREQUENCY-END', duration: 'DURATION-END' },
      ...sample.items.slice(0, 12),
    ],
    suggestedTreatments: ['Sample treatment '.repeat(10).trim(), 'SUGGESTIONS-END'],
    precautions: 'Example precaution. '.repeat(35) + 'PRECAUTIONS-END',
    followUpDays: 3650,
  });
  const pages = pageBoxes(pdf);
  assert.ok(pages.length > 4);
  for (const page of pages) {
    const rows = page.filter((box) => box.y < 750);
    assert.ok(rows.length > 0, 'Each page contains prescription content');
    const sidebar = rows.filter((box) => box.x < 176);
    assert.ok(sidebar.every((row) => row.x >= 35 && row.x + row.width <= 162 && row.y >= 182 && row.y + row.height <= 252));
    const main = rows.filter((box) => box.x >= 176);
    for (const [rowIndex, row] of main.entries()) {
      assert.ok(row.x >= 176 && row.x + row.width <= 561);
      assert.ok(row.y >= 212 && row.y + row.height <= 735);
      if (rowIndex > 0) assert.ok(main[rowIndex - 1].y + main[rowIndex - 1].height <= row.y);
    }
    const footers = page.filter((box) => box.y === 775);
    assert.equal(page.length - rows.length, 1);
    assert.equal(footers.length, 1);
  }
  const lines = pageTextPositions(pdf).flat();
  for (const marker of ['REFERENCE-END', 'HISTORY-END', 'COMPOUND-END', 'DOSE-END', 'FREQUENCY-END', 'DURATION-END', 'SUGGESTIONS-END', 'PRECAUTIONS-END']) {
    assert.ok(lines.some((line) => line.value.includes(marker)), marker);
  }
  assert.equal(lines.at(-1)?.value, 'Follow up after 3650 days');
});

test('the follow-up border follows the length of its text and stays in the same footer position', async () => {
  const short = await renderPrescription({ ...sample, items: [medicine], followUpDays: 1 });
  const long = await renderPrescription({ ...sample, items: [medicine], followUpDays: 3650 });
  const shortBox = pageBoxes(short).at(-1)?.at(-1);
  const longBox = pageBoxes(long).at(-1)?.at(-1);
  assert.ok(shortBox && longBox);
  assert.equal(shortBox.x, longBox.x);
  assert.equal(shortBox.y, longBox.y);
  assert.equal(shortBox.height, longBox.height);
  assert.ok(shortBox.width < longBox.width && longBox.width < 200);
  assert.equal(pageTextPositions(short).at(-1)?.at(-1)?.value, 'Follow up after 1 day');
});
