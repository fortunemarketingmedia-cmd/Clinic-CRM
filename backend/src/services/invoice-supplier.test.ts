import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceSupplier } from './invoice-supplier.js';

const saved = { supplierName: 'Earlier clinic', supplierAddress: 'Earlier address', supplierPhone: '9999999999', supplierGstin: '27AAAAA0000A1Z5', supplierRegistration: 'OLD', branch: { address: 'Branch address', phone: '9888888888' } };
const settings = { clinicName: 'Current clinic', businessAddress: 'Current address', city: 'Nashik', businessPhone: '9823063063', gstNumber: '27BBBBB1111B2Z4', registrationNumber: 'NEW' };
test('current bills use configured clinic details and historical versions preserve saved details', () => {
  assert.deepEqual(invoiceSupplier(saved, settings, false), { name: 'Current clinic', address: 'Current address, Nashik', phone: '9823063063', gstin: '27BBBBB1111B2Z4', registration: 'NEW' });
  assert.deepEqual(invoiceSupplier(saved, settings, true), { name: 'Earlier clinic', address: 'Earlier address', phone: '9999999999', gstin: '27AAAAA0000A1Z5', registration: 'OLD' });
});
test('missing current details fall back to saved and valid branch details', () => {
  assert.equal(invoiceSupplier({ ...saved, supplierPhone: '+91-0000000000' }, { businessPhone: '' }, false).phone, '9888888888');
  assert.equal(invoiceSupplier(saved, {}, false).gstin, saved.supplierGstin);
});
