import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLeadImport } from './lead-import.js';

const csv = (text: string) => ({ originalname: 'leads.csv', buffer: Buffer.from(text) });

test('lead CSV imports UTF-8, quoted fields and header aliases while preserving row numbers', async () => {
  const rows = await parseLeadImport(csv('\uFEFFFull Name,Phone Number,Source,Notes\r\n' +
    '"Asha शिंदे",09876543210,Phone Call,"Called, said ""yes""\nCall on Monday"\r\n\r\n' +
    'Asha,not-a-phone,,\r\nOmar,9876543211,bogus,\r\n'), 'branch-1');
  assert.equal(rows.length, 3);
  assert.ok('lead' in rows[0]);
  assert.equal(rows[0].lead.name, 'Asha शिंदे');
  assert.equal(rows[0].lead.mobile, '09876543210');
  assert.equal(rows[0].lead.source, 'PHONE_CALL');
  assert.equal(rows[0].lead.priority, 'MEDIUM');
  assert.equal(rows[0].lead.branchId, 'branch-1');
  assert.equal(rows[0].lead.followupNotes, 'Called, said "yes"\nCall on Monday');
  assert.deepEqual(rows.slice(1), [
    { row: 4, message: 'Enter a valid mobile number (8–15 digits).' },
    { row: 5, message: 'Check source.' },
  ]);
});

test('lead CSV rejects ambiguous headers, broken quotes and oversized row counts', async () => {
  await assert.rejects(parseLeadImport(csv('Name,Mobile,Phone\nTest,9876543210,'), 'branch'), /one column for mobile/);
  await assert.rejects(parseLeadImport(csv('Name,Mobile\n"Test,9876543210'), 'branch'), /Unclosed quote/);
  const rows = 'Name,Mobile\n' + 'Sample,9876543210\n'.repeat(251);
  await assert.rejects(parseLeadImport(csv(rows), 'branch'), /up to 250 leads/);
});
