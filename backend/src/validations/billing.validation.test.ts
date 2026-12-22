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

test('GST bill can leave the service code and tax particulars to clinic settings', () => {
  const { placeOfSupplyState: _state, placeOfSupplyCode: _code, taxKind: _kind, ...bill } = taxedBill;
  void _state; void _code; void _kind;
  assert.equal(invoiceSchema.safeParse({ ...bill, items: [{ ...bill.items[0], sacCode: undefined }] }).success, true);
  assert.equal(invoiceSchema.safeParse({ ...bill, items: [{ ...bill.items[0], sacCode: '12' }] }).success, false);
});

test('treatment bill accepts a valid till date separately from payment due date', () => {
  const parsed = invoiceSchema.parse({ ...taxedBill, validUntil: '2027-03-31', dueDate: '2027-01-31' });
  assert.equal(parsed.validUntil?.toISOString().slice(0, 10), '2027-03-31');
  assert.equal(parsed.dueDate?.toISOString().slice(0, 10), '2027-01-31');
  assert.equal(invoiceSchema.safeParse({ ...taxedBill, validUntil: 'not-a-date' }).success, false);
});

test('a selected bill date is read as clinic time', () => {
  const parsed = invoiceSchema.parse({ ...taxedBill, invoiceDate: '2026-12-12T00:00' });
  assert.equal(parsed.invoiceDate?.toISOString(), '2026-12-11T18:30:00.000Z');
  assert.equal(invoiceSchema.parse(taxedBill).invoiceDate, undefined);
  assert.equal(invoiceSchema.safeParse({ ...taxedBill, invoiceDate: 'invalid' }).success, false);
});
