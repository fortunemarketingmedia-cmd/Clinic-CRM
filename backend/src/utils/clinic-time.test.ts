import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { clinicDate, clinicWorkingTime } from './clinic-time.js';
import { createAppointmentSchema, updateAppointmentSchema } from '../validations/appointment.validation.js';

const schema = z.object({ at: clinicDate(), maybe: clinicDate().optional() });

test('a datetime-local value is read as IST wall-clock time, whatever the server timezone', () => {
  assert.equal(schema.parse({ at: '2026-12-03T10:00' }).at.toISOString(), '2026-12-03T04:30:00.000Z');
  assert.equal(schema.parse({ at: '2026-12-03T10:00:00' }).at.toISOString(), '2026-12-03T04:30:00.000Z');
  assert.equal(schema.parse({ at: '2026-12-03T23:45' }).at.toISOString(), '2026-12-03T18:15:00.000Z');
});

test('values that already carry a timezone, Date objects and date-only values are unchanged', () => {
  assert.equal(schema.parse({ at: '2026-12-03T04:30:00.000Z' }).at.toISOString(), '2026-12-03T04:30:00.000Z');
  assert.equal(schema.parse({ at: '2026-12-03T10:00:00+05:30' }).at.toISOString(), '2026-12-03T04:30:00.000Z');
  assert.equal(schema.parse({ at: new Date('2026-12-03T04:30:00Z') }).at.toISOString(), '2026-12-03T04:30:00.000Z');
  assert.equal(schema.parse({ at: '2026-12-03' }).at.toISOString(), new Date('2026-12-03').toISOString());
  assert.equal(schema.parse({ at: '2026-12-03T10:00' }).maybe, undefined);
});

test('booking at 10:00 and saving the edit form unchanged keeps 10:00 IST', () => {
  const body = { name: 'Test', mobile: '9000000000', branchId: 'branch-1', appointmentAt: '2026-12-03T10:00' };
  const created = createAppointmentSchema.safeParse(body);
  assert.ok(created.success, JSON.stringify(created.error?.issues));
  assert.equal(created.data.appointmentAt.toISOString(), '2026-12-03T04:30:00.000Z');
  const edited = updateAppointmentSchema.parse({ appointmentAt: '2026-12-03T10:00' });
  assert.equal(edited.appointmentAt?.toISOString(), created.data.appointmentAt.toISOString());
});

test('appointment edits accept contact and source changes, including clearing text fields', () => {
  const edited = updateAppointmentSchema.parse({
    name: 'Updated Patient', mobile: '9999999999', address: '', source: 'WALK_IN', notes: '',
  });
  assert.equal(edited.name, 'Updated Patient');
  assert.equal(edited.mobile, '9999999999');
  assert.equal(edited.address, '');
  assert.equal(edited.source, 'WALK_IN');
  assert.equal(edited.notes, '');
  assert.equal(updateAppointmentSchema.safeParse({ mobile: '123' }).success, false);
});

test('a prescription follow-up day falls due at 11:00 AM IST on that day', () => {
  assert.equal(clinicWorkingTime(new Date('2027-01-21')).toISOString(), '2027-01-21T05:30:00.000Z');
  assert.equal(clinicWorkingTime(new Date('2027-01-20T20:00:00Z')).toISOString(), '2027-01-21T05:30:00.000Z');
});
