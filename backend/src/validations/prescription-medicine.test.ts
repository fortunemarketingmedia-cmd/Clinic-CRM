import assert from 'node:assert/strict';
import test from 'node:test';
import { prescriptionSchema } from './patient-360.validation.js';
const make = (item: Record<string, string>) => ({ doctorId: 'doctor', items: [{ medicineName: 'Medicine', ...item }] });
test('conflicting medicine type, dosage and route are rejected', () => {
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Cream', dosage: '1 tablet' })).success, false);
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Capsule', dosage: '1 tablet' })).success, false);
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Tablet', dosage: 'Apply a thin layer' })).success, false);
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Tablet', dosage: '5 ml' })).success, false);
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Tablet', strengthUnit: 'capsule' })).success, false);
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Lotion', route: 'oral' })).success, false);
});
test('compatible and unknown combinations remain unchanged', () => {
  const input = make({ medicineType: 'Cream', dosage: 'Apply 2–3 drops', route: 'topical', strength: '0.05', strengthUnit: '%', timing: 'At bedtime' });
  const parsed = prescriptionSchema.parse(input);
  assert.equal(parsed.items[0].dosage, 'Apply 2–3 drops');
  assert.equal(parsed.items[0].route, 'topical');
  assert.equal(parsed.items[0].timing, 'At bedtime');
  assert.equal(prescriptionSchema.safeParse(make({ medicineType: 'Other', dosage: 'Custom instructions', route: 'Other' })).success, true);
});
