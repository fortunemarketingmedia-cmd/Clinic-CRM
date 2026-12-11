import assert from 'node:assert/strict';
import test from 'node:test';
import { savePrescriptionWithMedicines } from './patient-360.repository.js';
import type { Prisma } from '@prisma/client';

const prescription = { patientId: 'patient', doctorId: 'doctor', prescriptionNo: 'TEST' } as Prisma.PrescriptionUncheckedCreateInput;
const manual = { medicineName: 'Example wash', medicineType: 'Lotion', strength: '5', strengthUnit: 'mg', dosage: '', frequency: '', duration: '', saveToCatalogue: true };

test('issuing creates catalogue medicine with completed details and links it to the prescription', async () => {
  const events: string[] = [];
  const tx = {
    prescription: { create: async () => { events.push('prescription'); return { id: 'rx' }; }, findUniqueOrThrow: async () => ({ id: 'rx' }) },
    medicine: { findFirst: async () => null, create: async ({ data }: { data: { name: string; strength: string; form: string } }) => { events.push(`medicine:${data.name}:${data.strength}:${data.form}`); return { id: 'medicine' }; } },
    prescriptionItem: { create: async ({ data }: { data: { medicineId: string; prescriptionId: string } }) => { events.push(`item:${data.prescriptionId}:${data.medicineId}`); } },
    $executeRaw: async () => 0,
  };
  await savePrescriptionWithMedicines(tx as unknown as Parameters<typeof savePrescriptionWithMedicines>[0], prescription, [manual]);
  assert.deepEqual(events, ['prescription', 'medicine:Example wash:5 mg:Lotion', 'item:rx:medicine']);
});

test('a prescription without manually added medicine does not create a catalogue entry', async () => {
  let writes = 0;
  const tx = {
    prescription: { create: async () => ({ id: 'rx' }), findUniqueOrThrow: async () => ({ id: 'rx' }) },
    medicine: { findFirst: async () => { writes++; }, create: async () => { writes++; } },
    prescriptionItem: { create: async () => undefined },
  };
  await savePrescriptionWithMedicines(tx as unknown as Parameters<typeof savePrescriptionWithMedicines>[0], prescription, [{ ...manual, saveToCatalogue: false, medicineId: 'existing' }]);
  assert.equal(writes, 0);
});

test('an existing matching catalogue medicine is reused without overwriting it', async () => {
  let created = false; let linked = '';
  const tx = {
    prescription: { create: async () => ({ id: 'rx' }), findUniqueOrThrow: async () => ({ id: 'rx' }) },
    medicine: { findFirst: async () => ({ id: 'existing', status: 'ACTIVE' }), create: async () => { created = true; } },
    prescriptionItem: { create: async ({ data }: { data: { medicineId: string } }) => { linked = data.medicineId; } },
    $executeRaw: async () => 0,
  };
  await savePrescriptionWithMedicines(tx as unknown as Parameters<typeof savePrescriptionWithMedicines>[0], prescription, [manual]);
  assert.equal(created, false);
  assert.equal(linked, 'existing');
});

test('inactive matching medicine is not silently reactivated', async () => {
  const tx = {
    prescription: { create: async () => ({ id: 'rx' }) },
    medicine: { findFirst: async () => ({ id: 'existing', status: 'INACTIVE' }) },
    $executeRaw: async () => 0,
  };
  await assert.rejects(savePrescriptionWithMedicines(tx as unknown as Parameters<typeof savePrescriptionWithMedicines>[0], prescription, [manual]), /inactive.*Reactivate/);
});
