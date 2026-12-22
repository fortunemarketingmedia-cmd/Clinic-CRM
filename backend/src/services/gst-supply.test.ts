import assert from 'node:assert/strict';
import test from 'node:test';
import { gstSupply } from './gst-supply.js';

const settings = { gstNumber: '27aaaaa0000a1z5 ' };

test('a GST bill takes its place of supply and tax type from the clinic GSTIN', () => {
  assert.deepEqual(gstSupply(50, settings, {}), { placeOfSupplyState: 'Maharashtra', placeOfSupplyCode: '27', taxKind: 'CGST_SGST' });
});
test('a supply to another state uses IGST and rejects the wrong tax type', () => {
  assert.equal(gstSupply(50, settings, { placeOfSupplyCode: '24' }).taxKind, 'IGST');
  assert.throws(() => gstSupply(50, settings, { placeOfSupplyCode: '24', taxKind: 'CGST_SGST' }), /IGST/);
});
test('a taxed bill needs a clinic GSTIN and an untaxed bill does not', () => {
  assert.throws(() => gstSupply(50, {}, {}), /GSTIN/);
  assert.deepEqual(gstSupply(0, {}, {}), {});
});
