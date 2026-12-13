import assert from 'node:assert/strict';
import test from 'node:test';
import { billPhone } from './pdf-theme.js';

test('bill phone skips blank and placeholder values while preserving valid configured numbers', () => {
  assert.equal(billPhone('', '+91-0000000000', null), '9823063063');
  assert.equal(billPhone('+91-0000000000', '9876543210', '9823063063'), '9876543210');
  assert.equal(billPhone('9988776655', '9823063063'), '9988776655');
});
