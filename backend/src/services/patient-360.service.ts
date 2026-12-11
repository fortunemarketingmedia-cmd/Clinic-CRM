import { legacyDeclaration } from './client-profile.service.js';
import { additionalRegistrationFields } from './patient-registration-fields.js';
import type { Role } from '@prisma/client';
import { Role as RoleEnum } from '@prisma/client';
import type { z } from 'zod';
import { patient360Repository } from '../repositories/patient-360.repository.js';
import { followUpRepository } from '../repositories/follow-up.repository.js';
import { HttpError } from '../utils/http-error.js';
import type {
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
import PDFDocument from 'pdfkit';
import { cleanPhone } from './pdf-theme.js';
import { inventoryService } from './inventory.service.js';
import { settingsRepository } from '../repositories/settings.repository.js';
import fs from 'node:fs';
import path from 'node:path';

type Actor = AuditContext & { id: string; role: Role };
const clinicalRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];
const signingRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];
const prescribingRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];
const logoPath = path.resolve(process.cwd(), '../frontend/public/revive-logo.png');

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

export const patient360Service = {
  async getPatient360(patientId: string, actor: Actor) {
    const access = await requirePatient(patientId, actor);
    const record = await patient360Repository.getPatient360(patientId, clinicalRoles.includes(actor.role) ? undefined : access.branchId);
    if (!record) throw new HttpError(404, 'Patient not found');
    const { formSubmissions, registrationOverrides, intakeAttestations, treatmentRemovals, ...patient } = record;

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
    const created = await patient360Repository.createPrescription({ patientId, prescriptionNo, ...prescription, prescribedAt, followUpDate, status: 'SIGNED', signedById: actor.id, signedAt: new Date(), items: { create: items } });
    if (followUpDate && patient.personId) {
      const source = 'PRESCRIPTION_FOLLOW_UP';
      const notes = `Review prescription ${prescriptionNo}`;
      const existing = await followUpRepository.findOpenByPatientSource(patientId, source);
      if (existing) await followUpRepository.rescheduleOpenPatientFollowUp(existing.id, followUpDate, notes);
      else await followUpRepository.create({ personId: patient.personId, patientId, assignedUserId: actor.id, branchId: patient.branchId, activityType: 'Prescription follow-up', channel: 'INTERNAL', direction: 'INTERNAL', dueAt: followUpDate, notes, reminderAt: new Date(Math.max(Date.now(), followUpDate.getTime() - 24 * 60 * 60_000)), priority: 'MEDIUM', source, createdById: actor.id });
    }
    await timelineRepository.create({ personId: patient.personId ?? undefined, leadId: patient.leadId ?? undefined, patientId, createdById: actor.id, type: 'PRESCRIPTION_CREATED', title: 'Prescription issued', description: prescriptionNo });
    await audit(actor, { action: 'PRESCRIPTION_CREATED', entity: 'Prescription', entityId: created.id, newValue: { prescriptionNo, status: created.status } });
    return created;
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
  async getPrescriptionPdf(id: string, actor: Actor) {
    requireClinicalRole(actor); const prescription = await patient360Repository.getPrescriptionDocument(id);
    if (!prescription) throw new HttpError(404, 'Prescription not found');
    await requirePatient(prescription.patientId, actor);
    const settings = await settingsRepository.getOrCreate();
    await audit(actor, { action: 'PRESCRIPTION_PDF_VIEWED', entity: 'Prescription', entityId: id });
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true }); const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
      const brandName = settings.clinicName || 'Revive Clinic';
      const phone = cleanPhone(settings.businessPhone) || cleanPhone(prescription.patient.branch?.phone);
      const address = settings.businessAddress || prescription.patient.branch?.address || prescription.patient.branch?.name || 'Clinic address';
      const cityLine = [settings.city, settings.state, settings.postalCode].filter(Boolean).join(', ');
      const hours = settings.openingHours || 'Mon-Sat, 10:00 AM-7:00 PM';
      const drawHeader = (continuation = false) => {
        if (fs.existsSync(logoPath)) doc.image(logoPath, 48, 38, { width: 82 });
        doc.font('Helvetica-Bold').fontSize(22).fillColor('#176B78').text(brandName, 145, 40);
        doc.font('Helvetica').fontSize(9).fillColor('#5F6F7B')
          .text(address, 145, 70, { width: 360 })
          .text(cityLine || 'Nashik, Maharashtra', 145, doc.y + 2, { width: 360 })
          .text([phone ? `Phone: ${phone}` : '', settings.clinicEmail ? `Email: ${settings.clinicEmail}` : ''].filter(Boolean).join('  |  '), 145, doc.y + 2, { width: 360 })
          .text(`Timings: ${hours}${settings.website ? `  |  ${settings.website}` : ''}`, 145, doc.y + 2, { width: 360 });
        doc.moveTo(48, 132).lineTo(548, 132).lineWidth(1.2).strokeColor('#176B78').stroke();
        doc.font('Helvetica-Bold').fontSize(18).fillColor('#253640').text(continuation ? 'Rx  MEDICAL PRESCRIPTION · CONTINUED' : 'Rx  MEDICAL PRESCRIPTION', 48, 148);
        doc.font('Helvetica').fontSize(9).fillColor('#5F6F7B').text(`Prescription No: ${prescription.prescriptionNo}`, 360, 150, { width: 188, align: 'right' });
      };
      drawHeader();
      doc.roundedRect(48, 178, 500, 88, 8).strokeColor('#D5E2E4').stroke();
      doc.fontSize(10).fillColor('#253640')
        .text(`Client: ${prescription.patient.fullName}`, 64, 194)
        .text(`Client No: ${prescription.patient.patientNo}`, 64, 212)
        .text(`Mobile: ${prescription.patient.mobile}`, 64, 230)
        .text(`Age / Sex: ${prescription.patient.age ?? '-'} / ${prescription.patient.sex ?? '-'}`, 64, 248)
        .text(`Doctor: ${prescription.doctor.name}`, 330, 194)
        .text(`Date: ${prescription.prescribedAt.toLocaleDateString('en-IN')}`, 330, 212)
        .text(`Branch: ${prescription.patient.branch?.name ?? '-'}`, 330, 230)
        .text(`Consultation: ${prescription.consultationType || prescription.consultationSummary || '-'}`, 330, 248);
      let y = 290;
      const ensure = (height = 34) => {
        if (y + height <= 755) return;
        doc.addPage(); drawHeader(true); y = 185;
      };
      const section = (title: string, value?: string | null) => {
        if (!value) return;
        ensure(42);
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#253640').text(title, 48, y, { width: 120 });
        doc.font('Helvetica').fontSize(10).fillColor('#5F6F7B').text(value, 170, y, { width: 378 });
        y = doc.y + 10;
      };
      const list = (title: string, values?: string[]) => {
        if (!values?.length) return;
        ensure(36);
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#253640').text(title, 48, y); y = doc.y + 4;
        values.forEach((value, index) => { ensure(28); doc.font('Helvetica').fontSize(10).fillColor('#5F6F7B').text(`${index + 1}. ${value}`, 64, y, { width: 468 }); y = doc.y + 4; });
        y += 4;
      };
      section('Consultation notes', prescription.consultationNotes);
      section('Patient history', prescription.patientHistory);
      section('Height / Weight', prescription.height || prescription.weight ? `${prescription.height ? `${prescription.height} cm` : '-'} / ${prescription.weight ? `${prescription.weight} kg` : '-'}` : undefined);
      section('Diagnosis', prescription.diagnoses?.length ? prescription.diagnoses.join(', ') : prescription.diagnosisSummary);
      list('Treatments', prescription.treatments);
      ensure(52); doc.font('Helvetica-Bold').fontSize(15).fillColor('#253640').text('Rx', 48, y); y = doc.y + 10;
      prescription.items.forEach((item, index) => {
        ensure(68);
        const type = item.medicineType ? ` · ${item.medicineType}` : '';
        const strength = item.strength ? ` · ${item.strength}${item.strengthUnit ? ` ${item.strengthUnit}` : ''}` : '';
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#253640').text(`${index + 1}. ${item.medicineName}${type}${strength}`, 64, y, { width: 470 });
        y = doc.y + 4;
        doc.font('Helvetica').fontSize(10).fillColor('#5F6F7B').text(`${item.dosage} · ${item.frequency} · ${item.duration}`, 82, y, { width: 430 });
        y = doc.y + 4;
        if (item.instructions) { doc.fontSize(9).fillColor('#6d565a').text(item.instructions, 82, y, { width: 430 }); y = doc.y + 8; }
        else y += 6;
      });
      list('General suggestions', prescription.generalSuggestions);
      list('Investigations / Advice', prescription.investigations);
      section('Instructions', prescription.instructions);
      section('Precautions', prescription.precautions);
      if (prescription.followUpDate) section('Follow-up', `Follow up after ${prescription.followUpDays ?? ''}${prescription.followUpDays ? ' days · ' : ''}${prescription.followUpDate.toLocaleDateString('en-IN')}`);
      ensure(70); y = Math.max(y, 670);
      doc.fontSize(9).fillColor('#6d565a').text('This prescription is generated from Revive Clinic CRM and is intended only for the named client.', 48, y, { width: 300 });
      doc.fontSize(10).fillColor('#253640').text(`Prescribed by Dr. ${prescription.doctor.name}`, 350, y - 15, { width: 198, align: 'right' });
      if (prescription.signedAt) doc.fontSize(8).fillColor('#6d565a').text(prescription.signedAt.toLocaleString('en-IN'), 350, y + 2, { width: 198, align: 'right' });
      doc.end();
    });
  },

  listMedicines(search?: string) { return patient360Repository.listMedicines(search); },
  listPrescriptionSuggestions(type?: Parameters<typeof patient360Repository.listPrescriptionSuggestions>[0], search?: string) { return patient360Repository.listPrescriptionSuggestions(type, search); },
  async createPrescriptionSuggestion(input: z.infer<typeof prescriptionSuggestionSchema>, actor: Actor) {
    if (!prescribingRoles.includes(actor.role)) throw new HttpError(403, 'Only doctors or clinic administrators can save prescription suggestions');
    const suggestion = await patient360Repository.upsertPrescriptionSuggestion(input.type, input.value, actor.id);
    await audit(actor, { action: 'PRESCRIPTION_SUGGESTION_SAVED', entity: 'PrescriptionSuggestion', entityId: suggestion.id, newValue: { type: suggestion.type, value: suggestion.value } });
    return suggestion;
  },
  listTemplates(branchId?: string) { return patient360Repository.listTemplates(branchId); },
};
