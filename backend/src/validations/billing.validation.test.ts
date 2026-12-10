import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceSchema } from './billing.validation.js';

const taxedBill = {
  patientId: 'patient-1',
  branchId: 'branch-1',
  items: [{ type: 'SERVICE', description: 'Cosmetic treatment', quantity: 1, unitPrice: 15000, taxPercent: 18, sacCode: '999312' }],
  placeOfSupplyState: 'Maharashtra',
  placeOfSupplyCode: '27',
  taxKind: 'CGST_SGST',
};

test('GST bill records its service code and place of supply', () => {
  const parsed = invoiceSchema.parse(taxedBill);
  assert.equal(parsed.items?.[0].sacCode, '999312');
  assert.equal(parsed.taxKind, 'CGST_SGST');
});

test('GST bill cannot omit the service code or tax particulars', () => {
  const missingCode = invoiceSchema.safeParse({ ...taxedBill, items: [{ ...taxedBill.items[0], sacCode: undefined }] });
  const missingPlace = invoiceSchema.safeParse({ ...taxedBill, placeOfSupplyCode: undefined });
  assert.equal(missingCode.success, false);
  assert.equal(missingPlace.success, false);
});
