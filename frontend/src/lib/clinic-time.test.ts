import assert from 'node:assert/strict';
import test from 'node:test';
import { fromLocalInput, toDateInput, toDateTimeInput } from '../components/ui/record-actions';
import { formatClinicDateTime } from './clinic-time';

test('follow-up times stay in IST on a computer set to another timezone', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    assert.equal(fromLocalInput('2027-01-21T11:00'), '2027-01-21T05:30:00.000Z');
    assert.equal(toDateTimeInput('2027-01-21T05:30:00.000Z'), '2027-01-21T11:00');
    assert.equal(toDateInput('2027-01-20T18:30:00.000Z'), '2027-01-21');
    assert.match(formatClinicDateTime('2027-01-21T05:30:00.000Z'), /21 Jan 2027.*11:00/);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
