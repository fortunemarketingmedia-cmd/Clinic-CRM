import assert from 'node:assert/strict';
import test from 'node:test';
import { procedureSessionSchema, procedureSessionUpdateSchema } from './patient-360.validation.js';

const required = {
  branchId: 'branch-1',
  procedureName: 'HIFU',
  practitionerId: 'doctor-1',
};

test('procedure sitting accepts a name and Other type', () => {
  const other = procedureSessionSchema.parse({
    ...required,
    sittingName: 'Manual review',
    chartType: 'OTHER',
  });
  assert.equal(other.sittingName, 'Manual review');
  assert.equal(other.chartType, 'OTHER');
});

test('procedure sitting accepts HIFU face & neck KJ boxes', () => {
  const hifu = procedureSessionSchema.parse({
    ...required,
    sittingName: 'Full face HIFU',
    chartType: 'HIFU',
    chartValues: { 'd45-R1': ' 1.2 ', 'd30-C1': '0.8', 'd15-L13': 'NR' },
  });
  assert.equal(hifu.chartType, 'HIFU');
  assert.deepEqual(hifu.chartValues, { 'd45-R1': '1.2', 'd30-C1': '0.8', 'd15-L13': 'NR' });
});

test('procedure sitting rejects unknown HIFU box ids', () => {
  assert.throws(() => procedureSessionSchema.parse({ ...required, chartType: 'HIFU', chartValues: { forehead: '1.2' } }));
});

test('one sitting can record multiple distinct areas and update or clear them', () => {
  assert.deepEqual(procedureSessionSchema.parse({ ...required, treatmentAreas: ['BODY', 'FACE', 'BODY'] }).treatmentAreas, ['BODY', 'FACE']);
  assert.deepEqual(procedureSessionUpdateSchema.parse({ treatmentAreas: ['FACE'] }).treatmentAreas, ['FACE']);
  assert.deepEqual(procedureSessionUpdateSchema.parse({ treatmentAreas: [] }).treatmentAreas, []);
  assert.equal(procedureSessionUpdateSchema.safeParse({ treatmentAreas: ['UNKNOWN'] }).success, false);
});

test('sitting shading round-trips multiple chart keys and accepts legacy arrays', () => {
  const face = [{ points: [[0.1, 0.2], [0.3, 0.4]] }];
  const body = [{ points: [[0.5, 0.6]] }];
  const all = { FACE: face, BODY: body, SCALP: [] };
  assert.deepEqual(procedureSessionSchema.parse({ ...required, chartMarkings: all }).chartMarkings, all);
  assert.deepEqual(procedureSessionUpdateSchema.parse({ chartMarkings: all }).chartMarkings, all);
  assert.deepEqual(procedureSessionUpdateSchema.parse({ chartMarkings: face }).chartMarkings, face);
  assert.equal(procedureSessionUpdateSchema.safeParse({ chartMarkings: { FACE: [{ points: [[2, 0]] }] } }).success, false);
});
