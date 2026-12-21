import { latestIntakeAttestation } from '../services/client-profile.service.js';
import { registrationSubmissionQuery } from './patient.repository.js';
import type { Prisma, PrescriptionSuggestionType } from '@prisma/client';
import { HttpError } from '../utils/http-error.js';
import { prisma } from '../config/db.js';
import { normalizeSearchTerm, rankSearchResult, textSearchVariants } from '../utils/search.js';

const encounterInclude = {
  doctor: { select: { id: true, name: true } },
  therapist: { select: { id: true, name: true } },
  signedBy: { select: { id: true, name: true } },
  addendums: { include: { author: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' as const } },
  prescriptions: { include: { items: true }, orderBy: { prescribedAt: 'desc' as const } },
};

type PrescriptionMedicineInput = Omit<Prisma.PrescriptionItemUncheckedCreateWithoutPrescriptionInput, 'id'> & { saveToCatalogue?: boolean };

export async function savePrescriptionWithMedicines(tx: Pick<typeof prisma, 'prescription' | 'prescriptionItem' | 'medicine' | '$executeRaw'>, data: Prisma.PrescriptionUncheckedCreateInput, items: PrescriptionMedicineInput[]) {
  const prescription = await tx.prescription.create({ data });
  const catalogueStrength = (item: PrescriptionMedicineInput) => [item.strength, item.strengthUnit].filter((part) => part && part !== 'None').join(' ').trim() || null;
  const keys = [...new Set(items.filter((item) => item.saveToCatalogue && !item.medicineId).map((item) => JSON.stringify([item.medicineName.toLowerCase(), (catalogueStrength(item) ?? '').toLowerCase()])))].sort();
  for (const key of keys) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  for (const { saveToCatalogue, ...item } of items) {
    let medicineId = item.medicineId;
    if (saveToCatalogue && !medicineId) {
      const strength = catalogueStrength(item);
      const form = item.medicineType && item.medicineType !== 'None' ? item.medicineType : null;
      const existing = await tx.medicine.findFirst({ where: { name: { equals: item.medicineName, mode: 'insensitive' }, strength: strength ? { equals: strength, mode: 'insensitive' } : null } });
      if (existing?.status === 'INACTIVE') throw new HttpError(409, `${item.medicineName} is inactive in the medicine catalogue. Reactivate it before issuing the prescription.`);
      const medicine = existing ?? await tx.medicine.create({ data: { name: item.medicineName, strength, form } });
      medicineId = medicine.id;
    }
    await tx.prescriptionItem.create({ data: { ...item, medicineId, prescriptionId: prescription.id } });
  }
  return tx.prescription.findUniqueOrThrow({ where: { id: prescription.id }, include: { items: true, doctor: { select: { id: true, name: true } } } });
}

export const patient360Repository = {
  findPatientAccess(id: string) {
    return prisma.patient.findUnique({ where: { id }, select: { id: true, branchId: true, leadId: true, personId: true } });
  },

  async getPatient360(id: string, branchId?: string) {
    const patient = await prisma.patient.findUnique({
      where: { id },
      omit: { registrationOverrides: false },
      include: {
        branch: true,
        person: true,
        formSubmissions: registrationSubmissionQuery,
        intakeAttestations: latestIntakeAttestation,
        assignedDoctor: { select: { id: true, name: true } },
        medicalProfile: { include: { versions: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } } } },
        lead: true,
        sessions: { where: { deletedAt: null }, include: { package: true, files: { where: { deletedAt: null } } }, orderBy: { visitDate: 'desc' } },
        clinicalEncounters: { where: { deletedAt: null }, include: encounterInclude, orderBy: { visitDate: 'desc' } },
        treatmentPlans: { include: { assignedDoctor: { select: { id: true, name: true } }, assignedTherapist: { select: { id: true, name: true } }, items: { include: { service: true, practitioner: { select: { id: true, name: true } } } } }, orderBy: { createdAt: 'desc' } },
        treatmentRemovals: { select: { treatmentName: true } },
        procedureSessions: { where: { deletedAt: null }, include: { practitioner: { select: { id: true, name: true } }, assistant: { select: { id: true, name: true } }, room: true, device: true }, orderBy: { createdAt: 'desc' } },
        prescriptions: { include: { doctor: { select: { id: true, name: true } }, signedBy: { select: { id: true, name: true } }, items: true }, orderBy: { prescribedAt: 'desc' } },
        packages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
        invoices: { where: { deletedAt: null }, include: { items: { include: { service: { select: { resourceType: true } } }, orderBy: { sortOrder: 'asc' } }, payments: { where: { deletedAt: null } }, paymentAllocations: { include: { payment: { select: { id: true, paymentNo: true, paidAt: true, mode: true, status: true } } } } }, orderBy: { invoiceDate: 'desc' } },
        files: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
        timelineEvents: { orderBy: { createdAt: 'desc' }, take: 200 },
      },
    });

    if (!patient) return null;

    const appointments = await prisma.appointment.findMany({
      where: {
        branchId,
        OR: [
          ...(patient.leadId ? [{ leadId: patient.leadId }] : []),
          ...(patient.personId ? [{ lead: { personId: patient.personId } }] : []),
        ],
      },
      include: {
        doctor: { select: { id: true, name: true } },
        service: true,
      },
      orderBy: { appointmentAt: 'desc' },
    });

    return {
      ...patient,
      appointments,
    };
  },

  listEncounters(patientId: string) {
    return prisma.clinicalEncounter.findMany({ where: { patientId }, include: encounterInclude, orderBy: { visitDate: 'desc' } });
  },
  findEncounter(id: string) {
    return prisma.clinicalEncounter.findUnique({ where: { id }, include: encounterInclude });
  },
  createEncounter(data: Prisma.ClinicalEncounterUncheckedCreateInput) {
    return prisma.clinicalEncounter.create({ data, include: encounterInclude });
  },
  updateEncounter(id: string, data: Prisma.ClinicalEncounterUncheckedUpdateInput) {
    return prisma.clinicalEncounter.update({ where: { id }, data, include: encounterInclude });
  },
  signEncounter(id: string, userId: string) {
    const now = new Date();
    return prisma.clinicalEncounter.update({ where: { id }, data: { status: 'LOCKED', signedById: userId, signedAt: now, lockedAt: now }, include: encounterInclude });
  },
  addEncounterAddendum(encounterId: string, authorId: string, content: string) {
    return prisma.$transaction(async (tx) => {
      const addendum = await tx.clinicalEncounterAddendum.create({ data: { encounterId, authorId, content }, include: { author: { select: { id: true, name: true } } } });
      await tx.clinicalEncounter.update({ where: { id: encounterId }, data: { status: 'ADDENDUM_ADDED' } });
      return addendum;
    });
  },

  listTreatmentPlans(patientId: string) {
    return prisma.treatmentPlan.findMany({ where: { patientId }, include: { items: { include: { service: true, practitioner: { select: { id: true, name: true } } } }, assignedDoctor: { select: { id: true, name: true } }, assignedTherapist: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } });
  },
  findTreatmentPlan(id: string) { return prisma.treatmentPlan.findUnique({ where: { id }, include: { items: true } }); },
  createTreatmentPlan(data: Prisma.TreatmentPlanUncheckedCreateInput) {
    return prisma.treatmentPlan.create({ data, include: { items: true, assignedDoctor: { select: { id: true, name: true } }, assignedTherapist: { select: { id: true, name: true } } } });
  },
  updateTreatmentPlan(id: string, data: Prisma.TreatmentPlanUncheckedUpdateInput) {
    return prisma.treatmentPlan.update({ where: { id }, data, include: { items: true, assignedDoctor: { select: { id: true, name: true } }, assignedTherapist: { select: { id: true, name: true } } } });
  },

  setTreatmentVisibility(patientId: string, treatmentName: string, removed: boolean, actor: {
    id: string; ipAddress?: string; device?: string; correlationId: string;
  }) {
    return prisma.$transaction(async (tx) => {
      // Serialize changes to the active list so repeated requests log only one transition.
      await tx.$executeRaw`SELECT id FROM "Patient" WHERE id = ${patientId} FOR UPDATE`;
      const patient = await tx.patient.findUnique({ where: { id: patientId }, select: { branchId: true } });
      if (!patient) throw new HttpError(404, 'Patient not found');
      const key = { patientId, treatmentName };
      const existing = await tx.patientTreatmentRemoval.findUnique({ where: { patientId_treatmentName: key } });
      if (Boolean(existing) === removed) return;

      if (removed) {
        const [sitting, consent, service, saved] = await Promise.all([
          tx.procedureSession.findFirst({ where: { patientId, procedureName: treatmentName, status: { not: 'CANCELLED' } }, select: { id: true } }),
          tx.consentRecord.findFirst({ where: { patientId, treatmentName }, select: { id: true } }),
          tx.clinicService.findFirst({ where: { name: treatmentName, resourceType: 'TREATMENT_ROOM', active: true,
            OR: [{ branchId: null }, { branchId: patient.branchId }] }, select: { id: true } }),
          tx.prescriptionSuggestion.findFirst({ where: { type: 'TREATMENT', active: true, value: treatmentName }, select: { id: true } }),
        ]);
        if (!sitting && !consent && !service && !saved) throw new HttpError(404, 'Treatment not found for this patient');
        await tx.patientTreatmentRemoval.create({ data: key });
      } else {
        await tx.patientTreatmentRemoval.delete({ where: { patientId_treatmentName: key } });
      }

      // Removing a treatment changes its workspace visibility only. Sittings, consents and package ledgers keep their own lifecycles.
      await tx.auditLog.create({ data: {
        userId: actor.id, branchId: patient.branchId, ipAddress: actor.ipAddress, device: actor.device, correlationId: actor.correlationId,
        action: removed ? 'PATIENT_TREATMENT_DELETED' : 'PATIENT_TREATMENT_RESTORED',
        entity: 'Patient', entityId: patientId,
        previousValue: { treatmentName, removed: !removed },
        newValue: { treatmentName, removed },
      } });
    });
  },

  listProcedureSessions(patientId: string) {
    return prisma.procedureSession.findMany({ where: { patientId }, include: { practitioner: { select: { id: true, name: true } }, assistant: { select: { id: true, name: true } }, room: true, device: true, treatmentPlan: true }, orderBy: { createdAt: 'desc' } });
  },
  findProcedureSession(id: string) { return prisma.procedureSession.findUnique({ where: { id } }); },
  updateProcedureSession(id: string, data: Prisma.ProcedureSessionUncheckedUpdateInput) {
    return prisma.procedureSession.update({ where: { id, deletedAt: null }, data, include: { practitioner: { select: { id: true, name: true } }, assistant: { select: { id: true, name: true } }, room: true, device: true, treatmentPlan: true } });
  },
  findPatientPackage(id: string) { return prisma.treatmentPackage.findUnique({ where: { id } }); },
  createProcedureSession(data: Prisma.ProcedureSessionUncheckedCreateInput, actorId?: string) {
    return prisma.$transaction(async (tx) => {
      const session = await tx.procedureSession.create({ data });
      if (session.status === 'COMPLETED' && session.treatmentPlanItemId) {
        await tx.treatmentPlanItem.update({ where: { id: session.treatmentPlanItemId }, data: { completedSessions: { increment: 1 } } });
      }
      if (session.status === 'COMPLETED' && session.packageId) {
        await tx.$executeRaw`SELECT id FROM "TreatmentPackage" WHERE id = ${session.packageId} FOR UPDATE`;
        const treatmentPackage = await tx.treatmentPackage.findFirst({ where: { id: session.packageId, patientId: session.patientId } });
        if (!treatmentPackage) throw new HttpError(404, 'Treatment package not found for this patient');
        const remaining = treatmentPackage.totalSessions - treatmentPackage.completedSessions - treatmentPackage.reservedSessions;
        if (treatmentPackage.status !== 'ACTIVE' || remaining < 1) throw new HttpError(409, 'An active package with remaining sessions is required');
        const released = Math.min(1, treatmentPackage.reservedSessions); const updated = await tx.treatmentPackage.update({ where: { id: treatmentPackage.id }, data: { completedSessions: { increment: 1 }, reservedSessions: { decrement: released }, status: treatmentPackage.completedSessions + 1 >= treatmentPackage.totalSessions ? 'COMPLETED' : treatmentPackage.status } });
        await tx.packageSessionLedger.create({ data: { patientPackageId: updated.id, action: 'SESSION_CONSUMPTION', sessionDelta: -1, reservedDelta: -released, consumedDelta: 1, balanceRemaining: Math.max(0, updated.totalSessions - updated.completedSessions - updated.reservedSessions), procedureSessionId: session.id, effectiveAt: session.performedAt ?? new Date(), notes: `Procedure ${session.procedureName} completed`, createdById: actorId } });
      }
      return tx.procedureSession.findUniqueOrThrow({ where: { id: session.id }, include: { practitioner: { select: { id: true, name: true } }, assistant: { select: { id: true, name: true } }, room: true, device: true, treatmentPlan: true } });
    });
  },

  listPrescriptions(patientId: string) {
    return prisma.prescription.findMany({ where: { patientId }, include: { items: true, doctor: { select: { id: true, name: true } }, signedBy: { select: { id: true, name: true } } }, orderBy: { prescribedAt: 'desc' } });
  },
  findPrescription(id: string) { return prisma.prescription.findUnique({ where: { id }, include: { items: true } }); },
  getPrescriptionDocument(id: string) { return prisma.prescription.findUnique({ where: { id }, include: { items: true, patient: { include: { branch: true, person: true, medicalProfile: true } }, doctor: { select: { id: true, name: true } }, signedBy: { select: { id: true, name: true } } } }); },
  countPrescriptions() { return prisma.prescription.count(); },
  signPrescription(id: string, userId: string) {
    return prisma.prescription.update({ where: { id }, data: { status: 'SIGNED', signedById: userId, signedAt: new Date() }, include: { items: true, doctor: { select: { id: true, name: true } }, signedBy: { select: { id: true, name: true } } } });
  },
  listPrescriptionSuggestions(type?: PrescriptionSuggestionType, search?: string, includeInactive = false) {
    return prisma.prescriptionSuggestion.findMany({
      where: { active: includeInactive ? undefined : true, type, value: search ? { contains: search, mode: 'insensitive' } : undefined },
      orderBy: { value: 'asc' },
      take: includeInactive || type === 'INSTRUCTION' ? undefined : 100,
    });
  },
  listSavedTreatments() {
    return prisma.prescriptionSuggestion.findMany({ where: { type: 'TREATMENT', active: true }, select: { id: true, value: true }, orderBy: { createdAt: 'asc' } });
  },
  upsertPrescriptionSuggestion(type: PrescriptionSuggestionType, value: string, createdById: string, active = true) {
    return prisma.$transaction(async (tx) => {
      const key = JSON.stringify([type, value.toLowerCase()]);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const where = { type, value: { equals: value, mode: 'insensitive' as const } };
      const existing = await tx.prescriptionSuggestion.findFirst({
        where,
        orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
      });
      // An inactive entry can also hide an option supplied by the defaults or service catalogue.
      if (!existing) return tx.prescriptionSuggestion.create({ data: { type, value, createdById, active } });
      if (!active && existing.active) {
        await tx.prescriptionSuggestion.updateMany({ where: { ...where, active: true }, data: { active: false } });
        return { ...existing, active: false };
      }
      if (existing.active === active) return existing;
      return tx.prescriptionSuggestion.update({ where: { id: existing.id }, data: { active } });
    });
  },

  async listMedicines(search?: string) {
    const term = normalizeSearchTerm(search);
    const textVariants = textSearchVariants(term);
    const medicines = await prisma.medicine.findMany({
      where: {
        status: 'ACTIVE',
        OR: term ? [
          ...textVariants.map((filter) => ({ name: filter })),
          ...textVariants.map((filter) => ({ genericName: filter })),
          { strength: { startsWith: term, mode: 'insensitive' } },
          { form: { startsWith: term, mode: 'insensitive' } },
        ] : undefined,
      },
      orderBy: { name: 'asc' },
      take: term ? 100 : 50,
    });
    if (!term) return medicines;
    return medicines
      .sort((left, right) => rankSearchResult(term, [left.name], [left.genericName, left.strength, left.form]) - rankSearchResult(term, [right.name], [right.genericName, right.strength, right.form]) || left.name.localeCompare(right.name))
      .slice(0, 50);
  },
  listTemplates(branchId?: string) {
    return prisma.clinicalTemplate.findMany({ where: { active: true, OR: branchId ? [{ branchId: null }, { branchId }] : [{ branchId: null }] }, orderBy: { name: 'asc' } });
  },

};
