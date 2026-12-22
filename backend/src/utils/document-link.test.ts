import assert from 'node:assert/strict';
import test from 'node:test';
import { createDocumentLink, readDocumentToken } from './document-link.js';

test('a patient document link opens only its own document until it expires', () => {
  const now = Date.UTC(2026, 11, 22);
  const { url, token } = createDocumentLink('bill', 'bill-1', now);
  assert.ok(url.endsWith(`/api/public/documents/${token}`));
  assert.deepEqual(readDocumentToken(token, now), { kind: 'bill', id: 'bill-1', expired: false });
  assert.equal(readDocumentToken(token, now + 8 * 86_400_000)?.expired, true);
  assert.equal(readDocumentToken(token.replace('bill-1', 'bill-2'), now), null);
  assert.equal(readDocumentToken(token.replace('bill.', 'prescription.'), now), null);
  assert.equal(readDocumentToken(token.replace(/\.(\d+)\./, '.9999999999999.'), now), null);
  assert.equal(readDocumentToken('nonsense', now), null);
});
