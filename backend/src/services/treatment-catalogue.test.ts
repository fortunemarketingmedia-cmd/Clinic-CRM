import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClinicService } from '@prisma/client';
import { mergeTreatmentCatalogue } from './treatment-catalogue.js';

const service = (name: string, active = true) => ({ id: name, name, active, durationMinutes: 45 }) as ClinicService;

test('treatments saved from prescriptions join the catalogue in name order', () => {
  const result = mergeTreatmentCatalogue([service('Botox'), service('HIFU')], [{ id: '1', value: 'Chemical peel' }]);
  assert.deepEqual(result.map(({ name, source }) => [name, source]), [['Botox', 'SERVICE'], ['Chemical peel', 'PRESCRIPTION'], ['HIFU', 'SERVICE']]);
});

test('a saved treatment does not duplicate an active service', () => {
  const result = mergeTreatmentCatalogue([service('Botox')], [{ id: '1', value: ' botox ' }]);
  assert.deepEqual(result.map(({ source }) => source), ['SERVICE']);
});

test('a saved treatment replaces an inactive service, while other inactive services remain', () => {
  const result = mergeTreatmentCatalogue([service('Botox', false), service('HIFU', false)], [{ id: '1', value: 'Botox' }]);
  assert.deepEqual(result.map(({ name, active, source }) => [name, active, source]), [['Botox', true, 'PRESCRIPTION'], ['HIFU', false, 'SERVICE']]);
});
