import assert from 'node:assert/strict';
import test from 'node:test';
import { patientAge, patientAgeChange, type AgeRecord } from './patient-age.js';

const legacy: AgeRecord = { age: 25, dateOfBirth: null, ageRecordedAt: null };

test('a saved age increases on the clinic-date anniversary', () => {
  const recorded = patientAgeChange({ age: 25 }, legacy, new Date('2026-12-14T19:00:00Z'));
  assert.deepEqual(recorded, { age: 25, ageRecordedAt: new Date('2026-12-15') });
  const patient = { ...legacy, ageRecordedAt: recorded.ageRecordedAt! };
  assert.equal(patientAge(patient, new Date('2027-12-14T18:29:59Z')), 25);
  assert.equal(patientAge(patient, new Date('2027-12-14T18:30:00Z')), 26);
  assert.deepEqual(patientAgeChange({ age: 26 }, patient, new Date('2027-12-15')), { age: undefined });
  assert.equal(patientAge(legacy, new Date('2027-12-15')), 25);
});

test('a known birthday governs age when it matches the saved age', () => {
  const patient = { ...legacy, dateOfBirth: new Date('2001-02-28') };
  assert.equal(patientAge(patient, new Date('2027-02-27')), 25);
  assert.equal(patientAge(patient, new Date('2027-02-28')), 26);
  assert.deepEqual(patientAgeChange({ age: 26 }, patient, new Date('2027-03-15')), { age: 26, ageRecordedAt: null });
  assert.deepEqual(patientAgeChange({ age: null }, legacy, new Date('2027-03-15')), { age: null, ageRecordedAt: null });
});
