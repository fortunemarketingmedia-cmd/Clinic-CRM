import assert from 'node:assert/strict';
import test from 'node:test';
import { splitMedicineStrength } from './medicine-strength';
test('catalogue strengths are split for the prescription without losing unknown formulations', () => {
  assert.deepEqual(splitMedicineStrength('500mg'), { strength: '500', strengthUnit: 'mg' });
  assert.deepEqual(splitMedicineStrength('0.05 %'), { strength: '0.05', strengthUnit: '%' });
  assert.deepEqual(splitMedicineStrength('10 mg/ml'), { strength: '10 mg/ml', strengthUnit: '' });
  assert.deepEqual(splitMedicineStrength(null), { strength: '', strengthUnit: '' });
});
