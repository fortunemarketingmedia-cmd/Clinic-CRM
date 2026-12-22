import assert from 'node:assert/strict';
import test from 'node:test';
import { matchPersonByName, normalizeEmail, normalizeMobile } from './identity.js';

test('normalizes local, country-code and trunk-prefixed Indian mobile formats', () => {
  assert.equal(normalizeMobile('+91 98765-43210'), '9876543210');
  assert.equal(normalizeMobile('09876543210'), '9876543210');
  assert.equal(normalizeMobile('98765 43210'), '9876543210');
});

test('normalizes email case and whitespace', () => {
  assert.equal(normalizeEmail(' Patient@Example.COM '), 'patient@example.com');
  assert.equal(normalizeEmail('  '), undefined);
});

test('people sharing a number are told apart by name', () => {
  const mother = { fullName: 'Sunita Patil' };
  const son = { fullName: 'Rahul', patient: { fullName: 'Rahul Patil' } };
  assert.equal(matchPersonByName([mother, son], ' sunita  PATIL '), mother);
  assert.equal(matchPersonByName([mother, son], 'Rahul'), son);
  assert.equal(matchPersonByName([mother, son], 'Riya Patil'), null);
  assert.equal(matchPersonByName([{ fullName: 'Mohammed Khan' }], 'Mohammed Ali Khan'), null);
  assert.equal(matchPersonByName([{ fullName: 'Rahul Patil' }, { fullName: 'Rahul Shah' }], 'Rahul'), null);
});
