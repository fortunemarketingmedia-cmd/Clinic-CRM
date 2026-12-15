import { intakeAttestation, legacyDeclaration, profileDemographics, profileMedicalFields } from './client-profile.service.js';
import type { ClientProfileValues } from '../shared/client-profile.js';
import crypto from 'node:crypto';
import type { z } from 'zod';
import { prisma, type DbTransaction } from '../config/db.js';
import { normalizeEmail, normalizeMobile } from '../utils/identity.js';
import type { AuditContext } from './audit.service.js';
import type { patientDetailsSchema, createPatientSchema } from '../validations/patient.validation.js';
import { additionalRegistrationFields, registrationProfile, type RegistrationInput } from './patient-registration-fields.js';
import type { EnquirySource, LeadStatus as LeadStatusType, Prisma, Role, Sex } from '@prisma/client';
import { LeadStatus, Role as RoleEnum } from '@prisma/client';
import { branchRepository } from '../repositories/branch.repository.js';
import { leadRepository } from '../repositories/lead.repository.js';
import { patientRepository, registrationSubmissionQuery, type MedicalProfileData } from '../repositories/patient.repository.js';
import { timelineRepository } from '../repositories/timeline.repository.js';
import { HttpError } from '../utils/http-error.js';
import { personService } from './person.service.js';
import { formsRepository } from '../repositories/forms.repository.js';
import { validateSubmission, type SnapshotField } from './form-policy.js';
import { accessService } from './access.service.js';
import { settingsService } from './settings.service.js';
import { appointmentRepository } from '../repositories/appointment.repository.js';
import { patientAge, patientAgeChange } from '../utils/patient-age.js';

function requireBranchForReceptionist(role: Role, branchId?: string) {
  void role;
  void branchId;
}

async function ensureBranchExists(branchId?: string) {
  if (!branchId) return;
  const branch = await branchRepository.exists(branchId);
  if (!branch) throw new HttpError(404, 'Branch not found');
}

const staffRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];

async function registrationTemplate(branchId?: string) { return formsRepository.findPublishedRegistrationTemplate(branchId); }

async function validateRegistrationSubmission(branchId: string | undefined, values: Record<string, unknown>) {
  const template = await registrationTemplate(branchId); if (!template?.versions[0]) return null;
  const snapshot = template.versions[0].snapshot as { fields?: SnapshotField[] }; validateSubmission(snapshot.fields ?? [], values);
  return template;
}

async function recordRegistrationSubmission(patientId: string, branchId: string | undefined, values: Record<string, unknown>, metadata?: { ipAddress?: string; deviceMetadata?: string }) {
  const template = await validateRegistrationSubmission(branchId, values); if (!template?.versions[0]) return;
  await formsRepository.createSubmission({ templateId: template.id, templateVersionId: template.versions[0].id, patientId, values: JSON.parse(JSON.stringify(values)) as Prisma.InputJsonValue, status: 'SUBMITTED', ipAddress: metadata?.ipAddress, deviceMetadata: metadata?.deviceMetadata });
}

async function bookQrAppointment(patient: { id: string; patientNo: string; leadId?: string | null }, submittedAt: Date) {
  const result = await appointmentRepository.createForQrSubmission(patient.id, submittedAt);
  if (result.created) {
    await timelineRepository.create({
      leadId: result.appointment.leadId,
      patientId: patient.id,
      type: 'APPOINTMENT_BOOKED',
      title: 'Appointment booked from QR registration',
      description: submittedAt.toISOString(),
    });
  }
  return result.appointment;
}

function registrationDemographics(input: RegistrationInput) {
  const { fullName, mobile, email, age, dateOfBirth, sex, address, maritalStatus, occupation } = input;
  return { fullName, mobile, email, age, dateOfBirth, sex, address, maritalStatus, occupation };
}

type RegistrationRequest = { key: string; digest: string };
type StaffActor = AuditContext & { userId: string; role: Role };
type StandardIntake = { profile: ClientProfileValues; actor?: StaffActor };


async function createDirectRegistration(tx: DbTransaction, input: RegistrationInput, branchId: string, request?: RegistrationRequest, standard?: { demographics: ReturnType<typeof profileDemographics>; medical: MedicalProfileData }) {
  await patientRepository.assertUniqueContact(tx, input);
  const demographics = { ...registrationDemographics(input), ...standard?.demographics };
  const person = await personService.findOrCreate({
    fullName: demographics.fullName, primaryMobile: demographics.mobile, email: demographics.email,
    address: demographics.address ?? undefined, sex: demographics.sex ?? undefined,
    dateOfBirth: demographics.dateOfBirth, preferredBranchId: branchId,
  }, tx);
  await tx.$executeRaw`SELECT id FROM "Person" WHERE id = ${person.id} FOR UPDATE`;
  if (await tx.patient.findUnique({ where: { personId: person.id }, select: { id: true } })) {
    throw new HttpError(409, 'A patient profile already exists with the same mobile or email');
  }
  return patientRepository.createFromClinicQr({
    ...demographics, branchId, personId: person.id, patientNo: await patientRepository.nextPatientNo(tx),
    qrToken: patientRepository.createQrToken(), medicalProfile: standard?.medical ?? registrationProfile(input),
    registrationRequestKey: request?.key, registrationRequestDigest: request?.digest,
  }, tx);
}

export function registrationDigest(values: unknown) {
  const payload = Object.entries(values as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export const patientService = {
  async listPatients(filters: { branchId?: string; search?: string; leadStatus?: LeadStatusType; leadSource?: EnquirySource; page: number; pageSize: number; role: Role }) {
    requireBranchForReceptionist(filters.role, filters.branchId);
    await ensureBranchExists(filters.branchId);
    return patientRepository.list(filters);
  },

  async getPatient(id: string, role?: Role) {
    const record = await patientRepository.findById(id);
    if (!record) throw new HttpError(404, 'Patient not found');
    const { formSubmissions, registrationOverrides, intakeAttestations, ...patient } = record;
    patient.age = patientAge(patient);
    if (role && !staffRoles.includes(role)) {
      return { ...patient, medicalProfile: undefined, sessions: undefined, files: undefined };
    }
    return { ...patient, intakeAttestation: intakeAttestations[0], legacyDeclaration: legacyDeclaration(formSubmissions[0]?.values), registrationFields: additionalRegistrationFields(formSubmissions[0], registrationOverrides), files: undefined };
  },

  async getPatientTimeline(id: string) {
    await this.getPatient(id);
    return timelineRepository.listForPatient(id);
  },

  async convertLead(input: {
    leadId: string;
    fullName?: string;
    mobile?: string;
    email?: string;
    age?: number;
    sex?: Sex;
    address?: string;
    occupation?: string;
    maritalStatus?: string;
  }, actor?: { id: string; role: Role }) {
    const lead = await leadRepository.findById(input.leadId);
    if (!lead) throw new HttpError(404, 'Lead not found');

    if (lead.person?.patient) {
      if (actor) await accessService.assertBranchAccess(actor.id, actor.role, lead.person.patient.branchId);
      await leadRepository.update(lead.id, { status: LeadStatus.CONVERTED, convertedAt: new Date() });
      await timelineRepository.create({
        personId: lead.person.id,
        leadId: lead.id,
        patientId: lead.person.patient.id,
        type: 'LEAD_CONVERTED',
        title: 'Repeat enquiry connected to existing patient',
        description: lead.person.patient.patientNo,
      });
      return this.getPatient(lead.person.patient.id);
    }

    const existingPatient = await patientRepository.findByLeadId(input.leadId);
    if (existingPatient) throw new HttpError(409, 'Patient already exists for this lead');

    const duplicates = await patientRepository.findDuplicates({ mobile: input.mobile ?? lead.mobile, email: input.email ?? lead.email ?? undefined });
    if (duplicates.length) throw new HttpError(409, 'A patient profile already exists with the same mobile or email');

    const convertibleStatuses: LeadStatus[] = [LeadStatus.ARRIVED, LeadStatus.CONFIRMED, LeadStatus.BOOKED, LeadStatus.APPOINTMENT_BOOKED, LeadStatus.CONVERTED];

    if (!convertibleStatuses.includes(lead.status)) {
      throw new HttpError(409, 'Lead must be booked, confirmed, or arrived before patient conversion');
    }

    const patient = await patientRepository.convertLead({
      leadId: lead.id,
      personId: lead.personId ?? undefined,
      branchId: lead.branchId,
      patientNo: await patientRepository.nextPatientNo(),
      qrToken: patientRepository.createQrToken(),
      fullName: input.fullName ?? lead.name,
      mobile: input.mobile ?? lead.mobile,
      email: input.email ?? lead.email ?? undefined,
      age: input.age,
      sex: input.sex,
      address: input.address ?? lead.address ?? undefined,
      occupation: input.occupation,
      maritalStatus: input.maritalStatus,
    });
    await timelineRepository.create({
      leadId: lead.id,
      patientId: patient.id,
      type: 'PATIENT_CREATED',
      title: 'Lead converted to patient',
      description: patient.patientNo,
    });
    return patient;
  },

  async createPatient(input: z.infer<typeof createPatientSchema>) {
    await ensureBranchExists(input.branchId);
    return prisma.$transaction(async (tx) => {
      const patient = await createDirectRegistration(tx, input, input.branchId);
      await tx.timelineEvent.create({ data: {
        patientId: patient.id, type: 'PATIENT_CREATED', title: 'Patient created', description: patient.patientNo,
      } });
      return patient;
    });
  },

  async importPatients(input: {
    branchId: string;
    rows: Array<{
      fullName: string; mobile: string; email?: string; age?: number; sex?: Sex;
      address?: string; occupation?: string; maritalStatus?: string; referredBy?: string;
      medicalHistory?: string; notes?: string;
    }>;
  }) {
    await ensureBranchExists(input.branchId);
    const errors: Array<{ row: number; name: string; message: string }> = [];
    let imported = 0;
    let skipped = 0;
    for (const [index, row] of input.rows.entries()) {
      try {
        await this.createPatient({ ...row, branchId: input.branchId });
        imported += 1;
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 409) {
          skipped += 1;
          errors.push({ row: index + 2, name: row.fullName, message: 'Duplicate mobile or email; existing patient retained' });
          continue;
        }
        errors.push({ row: index + 2, name: row.fullName, message: error instanceof Error ? error.message : 'Import failed' });
      }
    }
    return { received: input.rows.length, imported, skipped, failed: input.rows.length - imported - skipped, errors };
  },

  async updatePatient(id: string, input: z.infer<typeof patientDetailsSchema>, actor: StaffActor, clientProfile?: ClientProfileValues) {
    if (!staffRoles.includes(actor.role)) throw new HttpError(403, 'Patient details can only be edited by clinic staff');
    const attestation = clientProfile?.signature ? await intakeAttestation(clientProfile) : undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Patient" WHERE id = ${id} FOR UPDATE`;
      const existing = await tx.patient.findUnique({
        where: { id }, omit: { registrationOverrides: false }, include: { formSubmissions: registrationSubmissionQuery, medicalProfile: true },
      });
      if (!existing) throw new HttpError(404, 'Patient not found');
      const { medicalProfile, registrationOverrides, ...details } = input;
      const submitted = clientProfile ? { ...details, ...profileDemographics(clientProfile) } : details;
      const demographics = { ...submitted, ...patientAgeChange(submitted, existing) };
      const profile = clientProfile ? profileMedicalFields(clientProfile, existing.medicalProfile) : medicalProfile;
      const branchId = demographics.branchId ?? existing.branchId;
      const transferred = branchId !== existing.branchId;
      if (transferred) {
        if (!await tx.branch.findUnique({ where: { id: branchId }, select: { id: true } })) throw new HttpError(404, 'Branch not found');
        if (actor.role === RoleEnum.RECEPTIONIST && !await tx.userBranch.findUnique({
          where: { userId_branchId: { userId: actor.userId, branchId } }, select: { userId: true },
        })) throw new HttpError(403, 'You cannot assign patients to this branch');
      }
      if ((demographics.mobile !== undefined && normalizeMobile(demographics.mobile) !== normalizeMobile(existing.mobile)) ||
          (demographics.email !== undefined && normalizeEmail(demographics.email) !== normalizeEmail(existing.email))) {
        await patientRepository.assertUniqueContact(tx, {
          mobile: demographics.mobile ?? existing.mobile, email: demographics.email === undefined ? existing.email : demographics.email,
        }, id);
      }
      const previous: Record<string, unknown> = {};
      const updated: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(demographics) as [keyof typeof demographics, unknown][]) {
        if (value === undefined || String(value) === String(existing[key])) continue;
        previous[key] = existing[key];
        updated[key] = value;
      }
      let overrides: Prisma.InputJsonValue | undefined;
      if (registrationOverrides && Object.keys(registrationOverrides).length) {
        const fields = additionalRegistrationFields(existing.formSubmissions[0], existing.registrationOverrides);
        for (const key of Object.keys(registrationOverrides)) {
          if (!fields.some((field) => field.key === key && field.editable)) throw new HttpError(400, 'Only editable registration responses can be changed');
        }
        previous.registrationOverrides = existing.registrationOverrides;
        overrides = { ...existing.registrationOverrides as Record<string, Prisma.JsonValue>, ...registrationOverrides };
        updated.registrationOverrides = overrides;
      }
      await tx.patient.update({ where: { id }, data: { ...demographics, registrationOverrides: overrides } });
      if (existing.personId) {
        await tx.person.update({ where: { id: existing.personId }, data: {
          fullName: demographics.fullName, primaryMobile: demographics.mobile,
          normalizedMobile: demographics.mobile === undefined ? undefined : normalizeMobile(demographics.mobile),
          email: demographics.email, normalizedEmail: demographics.email === undefined ? undefined : normalizeEmail(demographics.email) ?? null,
          address: demographics.address, sex: demographics.sex, dateOfBirth: demographics.dateOfBirth,
          preferredBranchId: transferred ? branchId : undefined,
        } });
      }
      if (attestation) {
        await tx.patientIntakeAttestation.create({ data: { patientId: id, ...attestation } });
        updated.intakeAttestationAdded = true;
      }
      if (profile) {
        const { reasonForChange, ...fields } = profile as MedicalProfileData & { reasonForChange?: string };
        const changes = Object.fromEntries(Object.entries(fields).filter(([key, value]) =>
          value !== undefined && value !== existing.medicalProfile?.[key as keyof MedicalProfileData]));
        if (Object.keys(changes).length) {
          await patientRepository.upsertMedicalProfile(id, changes, actor.userId, reasonForChange, tx);
          updated.medicalProfileUpdated = true;
        }
      }
      if (!Object.keys(updated).length) return;
      const { userId, ipAddress, device, correlationId } = actor;
      await tx.auditLog.create({ data: {
        userId, ipAddress, device, correlationId, branchId, entity: 'Patient', entityId: id,
        action: transferred ? 'PATIENT_BRANCH_TRANSFERRED' : 'PATIENT_UPDATED',
        previousValue: JSON.parse(JSON.stringify(previous)), newValue: JSON.parse(JSON.stringify(updated)),
      } });
      await tx.timelineEvent.create({ data: {
        patientId: id, leadId: existing.leadId, createdById: actor.userId,
        type: transferred ? 'PATIENT_BRANCH_TRANSFERRED' : 'PATIENT_UPDATED',
        title: transferred ? 'Patient branch changed' : 'Patient details updated',
      } });
    });
    return this.getPatient(id, actor.role);
  },

  async upsertMedicalProfile(patientId: string, input: MedicalProfileData & { reasonForChange?: string }, updatedById?: string) {
    await this.getPatient(patientId);
    const { reasonForChange, ...medicalData } = input;
    const profile = await patientRepository.upsertMedicalProfile(patientId, medicalData, updatedById, reasonForChange);
    const patient = await this.getPatient(patientId);
    await timelineRepository.create({
      leadId: patient.leadId ?? undefined,
      patientId,
      type: 'MEDICAL_PROFILE_UPDATED',
      title: 'Medical profile updated',
    });
    return profile;
  },

  async assertClinicQrEnabled() {
    const settings = await settingsService.getSettings();
    if (!settings.qrRegistrationEnabled) throw new HttpError(404, 'Registration link not found');
  },

  async getQrRegistration(qrToken: string, branchId?: string) {
    if (qrToken === 'clinic') {
      await this.assertClinicQrEnabled();
      await ensureBranchExists(branchId);
      return {
        patientNo: 'New walk-in patient',
        fullName: '',
        mobile: '',
        branch: null,
        branches: await branchRepository.list(),
        medicalProfile: null,
        formTemplate: await registrationTemplate(branchId),
      };
    }

    const lead = await leadRepository.findByQrToken(qrToken);

    if (lead) {
      return {
        patientNo: lead.patient?.patientNo ?? 'New patient',
        fullName: lead.patient?.fullName ?? lead.name,
        mobile: lead.patient?.mobile ?? lead.mobile,
        branch: lead.patient?.branch ?? lead.branch,
        medicalProfile: null,
        formTemplate: await registrationTemplate(lead.patient?.branchId ?? lead.branchId),
      };
    }

    const patient = await patientRepository.findByQrToken(qrToken);
    if (!patient) throw new HttpError(404, 'Registration link not found');

    return {
      patientNo: patient.patientNo,
      fullName: patient.fullName,
      mobile: patient.mobile,
      branch: patient.branch,
      medicalProfile: null,
      formTemplate: await registrationTemplate(patient.branchId),
    };
  },

  async submitQrRegistration(
    qrToken: string,
    input: RegistrationInput,
    submissionMetadata?: { ipAddress?: string; deviceMetadata?: string },
    request?: RegistrationRequest,
    intake?: StandardIntake,
  ) {
    const submittedAt = new Date();
    const values = {
      ...input,
      ...(input.dateOfBirth ? { dateOfBirth: input.dateOfBirth.toISOString().slice(0, 10) } : {}),
    };
    const attestation = intake ? await intakeAttestation(intake.profile) : undefined;
    const standardizedDemographics = intake ? profileDemographics(intake.profile) : undefined;
    const demographics = standardizedDemographics ?? registrationDemographics(input);
    const medical = intake ? profileMedicalFields(intake.profile) : registrationProfile(input);
    if (qrToken === 'clinic') {
      if (!intake?.actor) await this.assertClinicQrEnabled();
      const branchId = input.branchId;
      if (!branchId) throw new HttpError(400, 'Branch is required for clinic QR registration');

      if (intake?.actor?.role === 'RECEPTIONIST' && !await prisma.userBranch.findUnique({
        where: { userId_branchId: { userId: intake.actor.userId, branchId } },
      })) throw new HttpError(403, 'You cannot register patients at this branch');
      return prisma.$transaction(async (tx) => {
        if (request) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`patient-intake:${request.key}`}))`;
          const existing = await tx.patient.findUnique({ where: { registrationRequestKey: request.key }, select: {
            patientNo: true, registrationRequestDigest: true,
          } });
          if (existing) {
            if (existing.registrationRequestDigest !== request.digest) throw new HttpError(409, 'This registration was already submitted with different details');
            return existing;
          }
        }
        await ensureBranchExists(branchId);
        const template = intake ? null : await validateRegistrationSubmission(branchId, values);
        const patient = await createDirectRegistration(tx, input, branchId, request, standardizedDemographics ? { demographics: standardizedDemographics, medical } : undefined);
        if (attestation) await tx.patientIntakeAttestation.create({ data: { patientId: patient.id, ...attestation } });
        if (template?.versions[0]) await tx.formSubmission.create({ data: {
          templateId: template.id, templateVersionId: template.versions[0].id, patientId: patient.id,
          values: JSON.parse(JSON.stringify(values)), status: 'SUBMITTED', ...submissionMetadata,
        } });
        const { appointment, created } = await appointmentRepository.createForQrSubmission(patient.id, submittedAt, tx);
        await tx.timelineEvent.createMany({ data: [
          { patientId: patient.id, leadId: appointment.leadId, createdById: intake?.actor?.userId, type: intake?.actor ? 'PATIENT_CREATED' : 'QR_FORM_SUBMITTED',
            title: intake?.actor ? 'Patient registered by staff' : 'QR form submitted', description: patient.patientNo },
          ...(created ? [{ patientId: patient.id, leadId: appointment.leadId, type: 'APPOINTMENT_BOOKED', title: 'Appointment booked from QR registration', description: submittedAt.toISOString() }] : []),
        ] });
        return patient;
      });
    }

    const lead = await leadRepository.findByQrToken(qrToken);

    if (lead) {
      if (!intake) await validateRegistrationSubmission(lead.patient?.branchId ?? lead.branchId, values);
      if (lead.patient) {
        const patient = await patientRepository.submitQrProfile(
          lead.patient.qrToken,
          demographics,
          medical,
          attestation,
        );
        await timelineRepository.create({
          leadId: lead.id,
          patientId: patient.id,
          type: 'QR_FORM_SUBMITTED',
          title: 'QR form submitted',
        });
        if (!intake) await recordRegistrationSubmission(patient.id, patient.branchId, values, submissionMetadata);
        await bookQrAppointment(patient, submittedAt);
        return patient;
      }

      const patient = await patientRepository.convertLeadWithProfile({
        leadId: lead.id,
        personId: lead.personId ?? undefined,
        branchId: lead.branchId,
        patientNo: await patientRepository.nextPatientNo(),
        qrToken: patientRepository.createQrToken(),
        ...demographics,
        medicalProfile: medical,
        attestation,
      });
      await timelineRepository.create({
        leadId: lead.id,
        patientId: patient.id,
        type: 'QR_FORM_SUBMITTED',
        title: 'QR form submitted',
        description: patient.patientNo,
      });
      if (!intake) await recordRegistrationSubmission(patient.id, patient.branchId, values, submissionMetadata);
      await bookQrAppointment(patient, submittedAt);
      return patient;
    }

    const patient = await patientRepository.findByQrToken(qrToken);
    if (!patient) throw new HttpError(404, 'Registration link not found');
    if (!intake) await validateRegistrationSubmission(patient.branchId, values);

    const updatedPatient = await patientRepository.submitQrProfile(
      qrToken,
      demographics,
      medical,
      attestation,
    );
    await timelineRepository.create({
      leadId: updatedPatient.leadId ?? undefined,
      patientId: updatedPatient.id,
      type: 'QR_FORM_SUBMITTED',
      title: 'QR form submitted',
    });
    if (!intake) await recordRegistrationSubmission(updatedPatient.id, updatedPatient.branchId, values, submissionMetadata);
    await bookQrAppointment(updatedPatient, submittedAt);
    return updatedPatient;
  },
};
