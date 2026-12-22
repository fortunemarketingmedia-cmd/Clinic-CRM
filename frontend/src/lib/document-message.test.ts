import assert from 'node:assert/strict';
import test from 'node:test';
import { documentMessage, emailUrl, whatsappNumber, whatsappUrl } from './document-message';

test('WhatsApp numbers get the Indian country code once', () => {
  assert.equal(whatsappNumber('98765 43210'), '919876543210');
  assert.equal(whatsappNumber('09876543210'), '919876543210');
  assert.equal(whatsappNumber('+91 98765-43210'), '919876543210');
});

test('send links carry the whole message', () => {
  const text = documentMessage({ patientName: 'Asha & Ravi', document: 'bill INV/1', clinicName: 'REVIVE', url: 'https://example.test/a?b=1&c=2', expiresAt: '2026-12-29T00:00:00Z' });
  assert.match(text, /29 Dec 2026/);
  for (const phone of [true, false]) {
    assert.equal(new URL(whatsappUrl('9876543210', text, phone)).searchParams.get('text'), text);
    assert.equal(new URL(emailUrl('a+b@example.test', 'Your bill', text, phone)).searchParams.get('body'), text);
  }
  assert.equal(new URL(emailUrl('a+b@example.test', 'Your bill', text, false)).searchParams.get('to'), 'a+b@example.test');
});
