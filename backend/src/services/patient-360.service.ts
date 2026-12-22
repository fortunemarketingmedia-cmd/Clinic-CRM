import { clinicWorkingTime } from '../utils/clinic-time.js';
import { renderPrescription, type PrintOptions } from './prescription-letterhead.js';
import { legacyDeclaration } from './client-profile.service.js';
import { additionalRegistrationFields } from './patient-registration-fields.js';
import type { Role } from '@prisma/client';
import { Role as RoleEnum } from '@prisma/client';
import type { z } from 'zod';
import { patient360Repository, savePrescriptionWithMedicines } from '../repositories/patient-360.repository.js';
import { listPatientTreatments } from '../repositories/patient-treatment.repository.js';
import { frontDeskRepository } from '../repositories/front-desk.repository.js';
import { followUpRepository } from '../repositories/follow-up.repository.js';
import { HttpError } from '../utils/http-error.js';
import type {
  patientTreatmentQuerySchema,
  encounterSchema,
  encounterUpdateSchema,
  prescriptionSchema,
  prescriptionSuggestionSchema,
  procedureSessionSchema,
  procedureSessionUpdateSchema,
  treatmentPlanSchema,
  treatmentPlanUpdateSchema,
  treatmentVisibilitySchema,
} from '../validations/patient-360.validation.js';
import { accessService } from './access.service.js';
import { auditService, type AuditContext } from './audit.service.js';
import { assertEncounterEditable, assertEncounterSignable, assertTreatmentPlanTransition } from './clinical-policy.js';
import { timelineRepository } from '../repositories/timeline.repository.js';
import crypto from 'node:crypto';
import { inventoryService } from './inventory.service.js';
import { mergeTreatmentCatalogue } from './treatment-catalogue.js';
import { prisma } from '../config/db.js';
import { patientAge } from '../utils/patient-age.js';

type Actor = AuditContext & { id: string; role: Role };
const clinicalRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];
const signingRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];
const prescribingRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];

async function requirePatient(patientId: string, actor: Actor) {
  const patient = await patient360Repository.findPatientAccess(patientId);
  if (!patient) throw new HttpError(404, 'Patient not found');
  await accessService.assertBranchAccess(actor.id, actor.role, patient.branchId);
  return patient;
}

function requireClinicalRole(actor: Actor) {
  if (!clinicalRoles.includes(actor.role)) throw new HttpError(403, 'Clinical information is restricted to authorised clinical staff');
}

async function audit(actor: Actor, event: Parameters<typeof auditService.record>[1]) {
  const { userId, branchId, ipAddress, device, correlationId } = actor;
  await auditService.record({ userId, branchId, ipAddress, device, correlationId }, event);
}

async function loadPrescriptionForPdf(id: string, actor: Actor) {
  requireClinicalRole(actor);
  const prescription = await patient360Repository.getPrescriptionDocument(id);
  if (!prescription) throw new HttpError(404, 'Prescription not found');
  await requirePatient(prescription.patientId, actor);
  await audit(actor, { action: 'PRESCRIPTION_PDF_VIEWED', entity: 'Prescription', entityId: id });
  return withAgeAtIssue(prescription);
}

function withAgeAtIssue(prescription: NonNullable<Awaited<ReturnType<typeof patient360Repository.getPrescriptionDocument>>>) {
  const age = prescription.ageAtIssue ?? patientAge(prescription.patient, prescription.prescribedAt);
  return { ...prescription, patient: { ...prescription.patient, age } };
}

export const patient360Service = {
  async listTreatments(query: z.infer<typeof patientTreatmentQuerySchema>, actor: Actor) {
    requireClinicalRole(actor);
    await accessService.assertBranchAccess(actor.id, actor.role, query.branchId);
    const result = await listPatientTreatments(query);
    await audit({ ...actor, branchId: query.branchId }, { action: query.view === 'history' ? 'TREATMENT_HISTORY_VIEWED' : 'ACTIVE_TREATMENTS_VIEWED', entity: 'Patient' });
    return result;
  },

  async listTreatmentCatalogue(branchId: string | undefined, actor: Actor) {
    requireClinicalRole(actor);
    await accessService.assertBranchAccess(actor.id, actor.role, branchId);
    const [services, saved] = await Promise.all([
      frontDeskRepository.listServices(branchId, { includeInactive: true, resourceType: 'TREATMENT_ROOM' }),
      patient360Repository.listSavedTreatments(),
    ]);
    return mergeTreatmentCatalogue(services, saved);
  },

  async getPatient360(patientId: string, actor: Actor) {
    const access = await requirePatient(patientId, actor);
    const record = await patient360Repository.getPatient360(patientId, clinicalRoles.includes(actor.role) ? undefined : access.branchId);
    if (!record) throw new HttpError(404, 'Patient not found');
    const { formSubmissions, registrationOverrides, intakeAttestations, treatmentRemovals, ...patient } = record;
    patient.age = patientAge(patient);

    const outstandingAmount = patient.invoices.filter((invoice) => !['DRAFT', 'CANCELLED', 'REFUNDED'].includes(invoice.status)).reduce((sum, invoice) => sum + Number(invoice.outstandingAmount), 0);
    const sessionsRemaining = patient.packages.reduce((sum, treatmentPackage) => sum + Math.max(0, treatmentPackage.totalSessions - treatmentPackage.completedSessions), 0);
    const activeTreatmentPlan = patient.treatmentPlans.find((plan) => plan.status === 'ACTIVE' || plan.status === 'ACCEPTED');
    const appointments = patient.appointments;
    const lastVisit = appointments.find((appointment) => ['COMPLETED', 'BILLING_PENDING'].includes(appointment.status));
    const nextAppointment = [...appointments].reverse().find((appointment) => new Date(appointment.appointmentAt) > new Date() && !['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(appointment.status));

    if (!clinicalRoles.includes(actor.role)) {
      return {
        ...patient,
        medicalProfile: undefined,
        sessions: undefined,
        clinicalEncounters: undefined,
        treatmentPlans: undefined,
        procedureSessions: undefined,
        prescriptions: undefined,
        files: [],
        summary: { outstandingAmount, sessionsRemaining, activeTreatmentPlan: null, lastVisit, nextAppointment },
      };
    }

    await audit(actor, { action: 'CLINICAL_RECORD_ACCESSED', entity: 'Patient', entityId: access.id });
    return { ...patient, removedTreatmentNames: treatmentRemovals.map((item) => item.treatmentName), intakeAttestation: intakeAttestations[0], legacyDeclaration: legacyDeclaration(formSubmissions[0]?.values), registrationFields: additionalRegistrationFields(formSubmissions[0], registrationOverrides), files: [], summary: { outstandingAmount, sessionsRemaining, activeTreatmentPlan, lastVisit, nextAppointment } };
  },

  async listEncounters(patientId: string, actor: Actor) {
    requireClinicalRole(actor); await requirePatient(patientId, actor);
    await audit(actor, { action: 'CLINICAL_ENCOUNTERS_VIEWED', entity: 'Patient', entityId: patientId });
    return patient360Repository.listEncounters(patientId);
  },
  async createEncounter(patientId: string, input: z.infer<typeof encounterSchema>, actor: Actor) {
    requireClinicalRole(actor); const patient = await requirePatient(patientId, actor);
    if (input.branchId !== patient.branchId) throw new HttpError(400, 'Encounter branch must match the patient registration branch');
    const encounter = await patient360Repository.createEncounter({ patientId, ...input });
    await timelineRepository.create({ personId: patient.personId ?? undefined, leadId: patient.leadId ?? undefined, patientId, createdById: actor.id, type: 'CLINICAL_ENCOUNTER_CREATED', title: 'Clinical encounter created', description: input.type });
    await audit(actor, { action: 'CLINICAL_ENCOUNTER_CREATED', entity: 'ClinicalEncounter', entityId: encounter.id, newValue: { type: encounter.type, status: encounter.status } });
    return encounter;
  },
  async updateEncounter(id: string, input: z.infer<typeof encounterUpdateSchema>, actor: Actor) {
    requireClinicalRole(actor); const encounter = await patient360Repository.findEncounter(id);
    if (!encounter) throw new HttpError(404, 'Clinical encounter not found');
    await requirePatient(encounter.patientId, actor); assertEncounterEditable(encounter.status);
    const updated = await patient360Repository.updateEncounter(id, input);
    await audit(actor, { action: 'CLINICAL_ENCOUNTER_UPDATED', entity: 'ClinicalEncounter', entityId: id, previousValue: { status: encounter.status }, newValue: { status: updated.status } });
    return updated;
  },
  async signEncounter(id: string, actor: Actor) {
    if (!signingRoles.includes(actor.role)) throw new HttpError(403, 'Only doctors or clinic administrators can sign clinical notes');
    const encounter = await patient360Repository.findEncounter(id); if (!encounter) throw new HttpError(404, 'Clinical encounter not found');
    await requirePatient(encounter.patientId, actor); assertEncounterSignable(encounter.status);
    const signed = await patient360Repository.signEncounter(id, actor.id);
    await timelineRepository.create({ patientId: encounter.patientId, createdById: actor.id, type: 'CLINICAL_NOTE_SIGNED', title: 'Clinical note signed and locked', description: encounter.type });
    await audit(actor, { action: 'CLINICAL_ENCOUNTER_SIGNED', entity: 'ClinicalEncounter', entityId: id, previousValue: { status: encounter.status }, newValue: { status: 'LOCKED', signedById: actor.id } });
    return signed;
  },
  async addAddendum(id: string, content: string, actor: Actor) {
    if (!signingRoles.includes(actor.role)) throw new HttpError(403, 'Only doctors or clinic administrators can add clinical addendums');
    const encounter = await patient360Repository.findEncounter(id); if (!encounter) throw new HttpError(404, 'Clinical encounter not found');
    await requirePatient(encounter.patientId, actor);
    if (!['SIGNED', 'LOCKED', 'ADDENDUM_ADDED'].includes(encounter.status)) throw new HttpError(409, 'Addendums are only allowed after a note is signed');
    const addendum = await patient360Repository.addEncounterAddendum(id, actor.id, content);
    await audit(actor, { action: 'CLINICAL_ADDENDUM_ADDED', entity: 'ClinicalEncounter', entityId: id, newValue: { addendumId: addendum.id } });
    return addendum;
  },

  async listTreatmentPlans(patientId: string, actor: Actor) { requireClinicalRole(actor); await requirePatient(patientId, actor); return patient360Repository.listTreatmentPlans(patientId); },
  async createTreatmentPlan(patientId: string, input: z.infer<typeof treatmentPlanSchema>, actor: Actor) {
    requireClinicalRole(actor); const patient = await requirePatient(patientId, actor);
    if (input.branchId !== patient.branchId) throw new HttpError(400, 'Treatment-plan branch must match the patient branch');
    const { items, ...plan } = input;
    const created = await patient360Repository.createTreatmentPlan({ patientId, ...plan, items: { create: items } });
    await timelineRepository.create({ personId: patient.personId ?? undefined, leadId: patient.leadId ?? undefined, patientId, createdById: actor.id, type: 'TREATMENT_PLAN_CREATED', title: 'Treatment plan created', description: input.concern });
    await audit(actor, { action: 'TREATMENT_PLAN_CREATED', entity: 'TreatmentPlan', entityId: created.id, newValue: { status: created.status, concern: created.concern } });
    return created;
  },
  async updateTreatmentPlan(id: string, input: z.infer<typeof treatmentPlanUpdateSchema>, actor: Actor) {
    requireClinicalRole(actor); const plan = await patient360Repository.findTreatmentPlan(id); if (!plan) throw new HttpError(404, 'Treatment plan not found');
    await requirePatient(plan.patientId, actor); if (input.status) assertTreatmentPlanTransition(plan.status, input.status);
    const updated = await patient360Repository.updateTreatmentPlan(id, input);
    await audit(actor, { action: 'TREATMENT_PLAN_UPDATED', entity: 'TreatmentPlan', entityId: id, previousValue: { status: plan.status }, newValue: { status: updated.status } });
    return updated;
  },

  async setTreatmentVisibility(patientId: string, input: z.infer<typeof treatmentVisibilitySchema>, actor: Actor) {
    requireClinicalRole(actor);
    await requirePatient(patientId, actor);
    await patient360Repository.setTreatmentVisibility(patientId, input.treatmentName, input.removed, actor);
  },

  async listProcedureSessions(patientId: string, actor: Actor) { requireClinicalRole(actor); await requirePatient(patientId, actor); return patient360Repository.listProcedureSessions(patientId); },
  async updateProcedureSession(id: string, input: z.infer<typeof procedureSessionUpdateSchema>, actor: Actor) {
    requireClinicalRole(actor); const existing = await patient360Repository.findProcedureSession(id);
    if (!existing) throw new HttpError(404, 'Sitting not found');
    await requirePatient(existing.patientId, actor);
    const updated = await patient360Repository.updateProcedureSession(id, input);
    await audit(actor, { action: 'PROCEDURE_SESSION_UPDATED', entity: 'ProcedureSession', entityId: id, previousValue: JSON.parse(JSON.stringify(existing)), newValue: JSON.parse(JSON.stringify(input)) });
    return updated;
  },
  async createProcedureSession(patientId: string, input: z.infer<typeof procedureSessionSchema>, actor: Actor) {
    requireClinicalRole(actor); const patient = await requirePatient(patientId, actor);
    if (input.branchId !== patient.branchId) throw new HttpError(400, 'Procedure branch must match the patient branch');
    if (input.status === 'COMPLETED' && !input.consentVerified) throw new HttpError(409, 'Consent must be verified before completing a procedure');
    if (input.status === 'COMPLETED' && input.packageId) { const treatmentPackage = await patient360Repository.findPatientPackage(input.packageId); if (!treatmentPackage || treatmentPackage.patientId !== patientId || treatmentPackage.status !== 'ACTIVE' || treatmentPackage.completedSessions + treatmentPackage.reservedSessions >= treatmentPackage.totalSessions) throw new HttpError(409, 'An active patient package with remaining sessions is required'); }
    const created = await patient360Repository.createProcedureSession({ patientId, ...input }, actor.id);
    await timelineRepository.create({ personId: patient.personId ?? undefined, leadId: patient.leadId ?? undefined, patientId, createdById: actor.id, type: 'PROCEDURE_RECORDED', title: 'Procedure session recorded', description: input.procedureName });
    await audit(actor, { action: 'PROCEDURE_SESSION_CREATED', entity: 'ProcedureSession', entityId: created.id, newValue: { status: created.status, adverseEventFlag: created.adverseEventFlag } });
    if (created.status === 'COMPLETED') {
      try {
        await inventoryService.stageProcedureConsumption(created.id, actor);
      } catch (error) {
        await audit(actor, { action: 'PROCEDURE_CONSUMPTION_REQUIRES_REVIEW', entity: 'ProcedureSession', entityId: created.id, newValue: { reason: error instanceof Error ? error.message : 'Stock deduction could not be completed' } });
      }
    }
    return created;
  },

  async listPrescriptions(patientId: string, actor: Actor) { requireClinicalRole(actor); await requirePatient(patientId, actor); return patient360Repository.listPrescriptions(patientId); },
  async createPrescription(patientId: string, input: z.infer<typeof prescriptionSchema>, actor: Actor) {
    if (!prescribingRoles.includes(actor.role)) throw new HttpError(403, 'Only doctors or clinic administrators can create prescriptions');
    const patient = await requirePatient(patientId, actor); const { items, ...prescription } = input;
    const prescriptionNo = `REV-RX-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const prescribedAt = input.prescribedAt ?? new Date();
    const followUpDate = input.followUpDate ?? (input.followUpDays ? new Date(prescribedAt.getTime() + input.followUpDays * 86_400_000) : undefined);
    return prisma.$transaction(async (tx) => {
      if (followUpDate && patient.personId) {
        // Serialize the open reminder lookup and write for prescriptions of the same patient.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`prescription-follow-up:${patientId}`}))`;
      }
      const ageRecord = await tx.patient.findUniqueOrThrow({ where: { id: patientId }, select: { age: true, ageRecordedAt: true, dateOfBirth: true } });
      const created = await savePrescriptionWithMedicines(tx, { patientId, prescriptionNo, ...prescription, prescribedAt, ageAtIssue: patientAge(ageRecord, prescribedAt), followUpDate, status: 'SIGNED', signedById: actor.id, signedAt: new Date() }, items);
      if (followUpDate && patient.personId) {
        const source = 'PRESCRIPTION_FOLLOW_UP';
        const notes = `Review prescription ${prescriptionNo}`;
        const dueAt = clinicWorkingTime(followUpDate);
        const existing = await followUpRepository.findOpenByPatientSource(patientId, source, tx);
        if (existing) await followUpRepository.rescheduleOpenPatientFollowUp(existing.id, dueAt, notes, tx);
        else await followUpRepository.create({ personId: patient.personId, patientId, assignedUserId: actor.id, branchId: patient.branchId, activityType: 'Prescription follow-up', channel: 'INTERNAL', direction: 'INTERNAL', dueAt, notes, reminderAt: new Date(Math.max(Date.now(), dueAt.getTime() - 24 * 60 * 60_000)), priority: 'MEDIUM', source, createdById: actor.id }, tx);
      }
      await timelineRepository.create({ personId: patient.personId ?? undefined, leadId: patient.leadId ?? undefined, patientId, createdById: actor.id, type: 'PRESCRIPTION_CREATED', title: 'Prescription issued', description: prescriptionNo }, tx);
      await auditService.record(actor, { action: 'PRESCRIPTION_CREATED', entity: 'Prescription', entityId: created.id, newValue: { prescriptionNo, status: created.status } }, tx);
      return created;
    });
  },
  async signPrescription(id: string, actor: Actor) {
    if (!prescribingRoles.includes(actor.role)) throw new HttpError(403, 'Only doctors or clinic administrators can sign prescriptions');
    const prescription = await patient360Repository.findPrescription(id); if (!prescription) throw new HttpError(404, 'Prescription not found');
    await requirePatient(prescription.patientId, actor);
    if (prescription.status !== 'DRAFT') throw new HttpError(409, 'Only draft prescriptions can be signed');
    const signed = await patient360Repository.signPrescription(id, actor.id);
    await audit(actor, { action: 'PRESCRIPTION_SIGNED', entity: 'Prescription', entityId: id, previousValue: { status: prescription.status }, newValue: { status: signed.status } });
    return signed;
  },
  async getPrescriptionPdf(id: string, actor: Actor, options: Omit<PrintOptions, 'preview'> = {}) {
    const prescription = await loadPrescriptionForPdf(id, actor);
    // The browser's PDF viewer can print any file it displays. Only send the calibrated overlay.
    return renderPrescription(options.test ? { ...prescription, prescriptionNo: 'TEST PRINT', patient: { ...prescription.patient, fullName: 'Sample Patient', age: 35, sex: 'FEMALE' }, diagnoses: ['Sample diagnosis'], diagnosisSummary: null, patientHistory: null, consultationNotes: null, treatments: ['Sample treatment'], suggestedTreatments: ['Sample suggested treatment'], generalSuggestions: ['Sample suggestion'], investigations: ['Sample investigation'], instructions: null, precautions: null, height: 165, weight: 65, followUpDays: 30, items: [{ medicineName: 'Sample medicine', medicineType: null, dosage: 'Sample dose', frequency: 'Once daily', duration: '7 days', instructions: null }] } : prescription, { xMm: options.xMm, yMm: options.yMm });
  },
  /** For the patient's private link: includes the letterhead, because patients have no preprinted paper. */
  async renderPatientPrescription(id: string) {
    const prescription = await patient360Repository.getPrescriptionDocument(id);
    if (!prescription) throw new HttpError(404, 'Prescription not found');
    return renderPrescription(withAgeAtIssue(prescription), { preview: true });
  },
  async getPrescriptionPreview(id: string, actor: Actor) {
    const prescription = await loadPrescriptionForPdf(id, actor);
    return renderPrescription(prescription, { preview: true });
  },

  listMedicines(search?: string) { return patient360Repository.listMedicines(search); },
  listPrescriptionSuggestions(type?: Parameters<typeof patient360Repository.listPrescriptionSuggestions>[0], search?: string, includeInactive = false) { return patient360Repository.listPrescriptionSuggestions(type, search, includeInactive); },
  async createPrescriptionSuggestion(input: z.infer<typeof prescriptionSuggestionSchema>, actor: Actor) {
    if (!prescribingRoles.includes(actor.role)) throw new HttpError(403, 'Only doctors or clinic administrators can save prescription suggestions');
    const suggestion = await patient360Repository.upsertPrescriptionSuggestion(input.type, input.value, actor.id);
    await audit(actor, { action: 'PRESCRIPTION_SUGGESTION_SAVED', entity: 'PrescriptionSuggestion', entityId: suggestion.id, newValue: { type: suggestion.type, value: suggestion.value } });
    return suggestion;
  },
  async removePrescriptionSuggestion(input: z.infer<typeof prescriptionSuggestionSchema>, actor: Actor) {
    if (!prescribingRoles.includes(actor.role)) throw new HttpError(403, 'You do not have permission to remove prescription options');
    const suggestion = await patient360Repository.upsertPrescriptionSuggestion(input.type, input.value, actor.id, false);
    await audit(actor, { action: 'PRESCRIPTION_SUGGESTION_REMOVED', entity: 'PrescriptionSuggestion', entityId: suggestion.id, newValue: { type: suggestion.type, value: suggestion.value, active: false } });
    return suggestion;
  },
  listTemplates(branchId?: string) { return patient360Repository.listTemplates(branchId); },
};
