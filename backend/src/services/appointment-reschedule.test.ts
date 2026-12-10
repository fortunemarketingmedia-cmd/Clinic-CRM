import assert from 'node:assert/strict';
import test from 'node:test';
import { appointmentRepository } from '../repositories/appointment.repository.js';
import { branchRepository } from '../repositories/branch.repository.js';
import { leadRepository } from '../repositories/lead.repository.js';
import { timelineRepository } from '../repositories/timeline.repository.js';
import { appointmentService } from './appointment.service.js';
import { frontDeskService } from './front-desk.service.js';

test('rescheduling an existing appointment does not rebook its converted lead', async (t) => {
  const originalTime = new Date('2026-12-10T10:00:00+05:30');
  const nextTime = new Date('2026-12-11T10:00:00+05:30');
  const appointment = {
    id: 'appointment-1',
    leadId: 'converted-lead-1',
    branchId: 'branch-1',
    appointmentAt: originalTime,
    resourceType: 'CONSULTATION',
    status: 'SCHEDULED',
    durationMinutes: 30,
    bufferMinutes: 10,
    rescheduleCount: 0,
    serviceId: null,
    doctorId: null,
    therapistId: null,
    resourceId: null,
    equipmentId: null,
    roomNumber: null,
    lead: { status: 'CONVERTED', patient: { id: 'patient-1' }, person: null },
  };
  let saved: Parameters<typeof appointmentRepository.update>[1] | undefined;
  t.mock.method(appointmentRepository, 'findById', async () => appointment as never);
  t.mock.method(branchRepository, 'exists', async () => true);
  t.mock.method(leadRepository, 'findById', async () => {
    throw new Error('An existing appointment must not enter the lead booking flow');
  });
  t.mock.method(frontDeskService, 'availability', async () => ({ available: true }) as never);
  t.mock.method(appointmentRepository, 'update', async (_id: string, data: Parameters<typeof appointmentRepository.update>[1]) => {
    saved = data;
    return { ...appointment, ...data, appointmentAt: nextTime } as never;
  });
  t.mock.method(timelineRepository, 'create', async () => ({} as never));

  const result = await appointmentService.updateAppointment('appointment-1', {
    branchId: 'branch-1',
    appointmentAt: nextTime,
    name: 'Updated Name',
    mobile: '9999999999',
    address: '',
    source: 'WALK_IN',
    notes: '',
  });

  assert.equal(result.id, 'appointment-1');
  assert.equal(result.patientId, 'patient-1');
  assert.equal(saved?.rescheduleCount, 1);
  assert.equal(saved?.appointmentAt, nextTime);
  assert.equal(saved?.name, 'Updated Name');
  assert.equal(saved?.mobile, '9999999999');
  assert.equal(saved?.address, '');
  assert.equal(saved?.source, 'WALK_IN');
  assert.equal(saved?.notes, '');
});
