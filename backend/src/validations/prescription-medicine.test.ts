import assert from 'node:assert/strict';
import test from 'node:test';
import { prescriptionSchema, prescriptionSuggestionSchema } from './patient-360.validation.js';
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

test('prescriptions preserve separate treatment lists and custom medicine directions', () => {
  const parsed = prescriptionSchema.parse({
    ...make({ frequency: 'Custom frequency text', duration: 'Custom duration text' }),
    treatments: ['Provided treatment'],
    suggestedTreatments: ['Suggested treatment'],
  });
  assert.deepEqual(parsed.treatments, ['Provided treatment']);
  assert.deepEqual(parsed.suggestedTreatments, ['Suggested treatment']);
  assert.equal(parsed.items[0].frequency, 'Custom frequency text');
  assert.equal(parsed.items[0].duration, 'Custom duration text');
  assert.deepEqual(prescriptionSchema.parse(make({})).suggestedTreatments, []);
  assert.equal(prescriptionSuggestionSchema.parse({ type: 'FREQUENCY', value: ' Custom frequency text ' }).value, 'Custom frequency text');
  assert.equal(prescriptionSuggestionSchema.parse({ type: 'DURATION', value: ' Custom duration text ' }).value, 'Custom duration text');
});
