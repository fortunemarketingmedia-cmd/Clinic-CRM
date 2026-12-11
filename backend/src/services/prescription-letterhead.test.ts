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
