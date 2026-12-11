import assert from 'node:assert/strict';
import test from 'node:test';
import { renderPrescription } from './prescription-letterhead.js';
const medicine = { medicineName: 'Example medicine', medicineType: null, strength: null, strengthUnit: null, dosage: 'Apply', frequency: 'Daily', duration: '7 days', instructions: null };
const sample = { prescriptionNo: 'RX-TEST', prescribedAt: new Date('2026-12-11T00:00:00Z'), patient: { fullName: 'Sample Patient', age: 35, sex: 'FEMALE' }, diagnoses: ['Example'], treatments: [], generalSuggestions: [], investigations: [], items: Array.from({ length: 50 }, () => medicine), followUpDays: 30 };
test('A4 print has continuation pages and preview alone contains the letterhead image', async () => {
  const print = (await renderPrescription(sample)).toString('latin1');
  const preview = (await renderPrescription(sample, { preview: true })).toString('latin1');
  assert.match(print, /\/MediaBox \[0 0 595 841\]/);
  assert.ok((print.match(/\/Type \/Page\b/g) ?? []).length > 1);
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
