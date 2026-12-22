import { latestIntakeAttestation, type IntakeAttestation } from '../services/client-profile.service.js';
import type { EnquirySource, LeadStatus, Prisma, Sex } from '@prisma/client';
import crypto from 'node:crypto';
import { prisma, type DbTransaction } from '../config/db.js';
import { isSameName, normalizeEmail, normalizeMobile } from '../utils/identity.js';
import { HttpError } from '../utils/http-error.js';
import { normalizeSearchTerm, textSearchVariants } from '../utils/search.js';
import { patientAge, patientAgeChange, type AgeRecord } from '../utils/patient-age.js';

type PatientInput = {
  personId?: string;
  fullName: string;
  mobile: string;
  email?: string | null;
  age?: number | null;
  dateOfBirth?: Date | null;
  sex?: Sex | null;
  address?: string | null;
  occupation?: string | null;
  maritalStatus?: string | null;
};

export type MedicalProfileData = Partial<{
  referredBy: string; skinConcern: string; hairConcern: string; medicalHistory: string; surgicalHistory: string;
  currentMedications: string; allergyToDrugs: string; productAllergies: string; foodAllergies: string;
  keloidOrHypertrophicScar: string; previousAestheticProcedures: string; productsCurrentlyUsed: string;
  hairProductsUsed: string; menstrualHistory: string; pregnancyStatus: string; breastfeedingStatus: string;
  familyHistory: string; smokingStatus: string; alcoholHistory: string; clinicalAlerts: string; criticalAlert: boolean; notes: string;
}>;

export function formatPatientNo(year: number, serial: number) {
  return `${year}-${String(serial).padStart(4, '0')}`;
}

function currentPatientNumberYear(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(now));
}

export const registrationSubmissionQuery = {
  where: { template: { type: 'PATIENT_REGISTRATION' as const } },
  select: { values: true, templateVersion: { select: { snapshot: true } } },
  orderBy: [{ submittedAt: 'desc' as const }, { id: 'desc' as const }],
  take: 1,
};

export const patientRepository = {
  async list(filters: { branchId?: string; search?: string; leadStatus?: LeadStatus; leadSource?: EnquirySource; page: number; pageSize: number }) {
    const search = normalizeSearchTerm(filters.search);
    const textVariants = textSearchVariants(search);
    const where: Prisma.PatientWhereInput = {
        branchId: filters.branchId,
        lead: filters.leadStatus || filters.leadSource ? { status: filters.leadStatus, source: filters.leadSource } : undefined,
        OR: search
          ? [
              ...textVariants.map((filter) => ({ fullName: filter })),
              { mobile: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { patientNo: { contains: search, mode: 'insensitive' } },
            ]
          : undefined,
      };
    const [items, total] = await prisma.$transaction([
      prisma.patient.findMany({ where, select: { id: true, patientNo: true, fullName: true, mobile: true, email: true, age: true, ageRecordedAt: true, dateOfBirth: true, sex: true, status: true, branchId: true, createdAt: true, updatedAt: true, branch: true, lead: { select: { id: true, status: true, source: true, appointmentAt: true } } },
      orderBy: search ? [{ fullName: 'asc' }, { createdAt: 'desc' }] : { createdAt: 'desc' },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      }),
      prisma.patient.count({ where }),
    ]);
    const now = new Date();
    return {
      items: items.map(({ ageRecordedAt, dateOfBirth, ...patient }) => ({ ...patient, age: patientAge({ ...patient, ageRecordedAt, dateOfBirth }, now) })),
      total, page: filters.page, pageSize: filters.pageSize,
    };
  },

  findById(id: string) {
    return prisma.patient.findUnique({
      where: { id },
      omit: { registrationOverrides: false },
      include: {
        branch: true,
        lead: { include: { appointments: { where: { deletedAt: null } } } },
        medicalProfile: true,
        formSubmissions: registrationSubmissionQuery,
        intakeAttestations: latestIntakeAttestation,
        sessions: { where: { deletedAt: null }, orderBy: { visitDate: 'desc' } },
        packages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
        invoices: { where: { deletedAt: null }, orderBy: { invoiceDate: 'desc' } },
        files: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
      },
    });
  },

  findByLeadId(leadId: string) {
    return prisma.patient.findUnique({ where: { leadId } });
  },

  findAppointment(patient: { leadId: string | null; personId: string | null }, appointmentId: string) {
    return prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        OR: [
          ...(patient.leadId ? [{ leadId: patient.leadId }] : []),
          ...(patient.personId ? [{ lead: { personId: patient.personId } }] : []),
        ],
      },
    });
  },

  /** Next client number: "<year>-<serial>", e.g. 2026-0001. The serial restarts every calendar year (IST). */
  async nextPatientNo(db: DbTransaction = prisma) {
    const year = currentPatientNumberYear();
    const [row] = await db.$queryRaw<Array<{ lastValue: number }>>`
      INSERT INTO "PatientNumberCounter" ("year", "lastValue") VALUES (${year}, 1)
      ON CONFLICT ("year") DO UPDATE SET "lastValue" = "PatientNumberCounter"."lastValue" + 1
      RETURNING "lastValue"`;
    if (!row) throw new Error('Patient number counter did not return a value');
    return formatPatientNo(year, row.lastValue);
  },

  createQrToken() {
    return crypto.randomBytes(24).toString('hex');
  },

  convertLead(data: PatientInput & { leadId: string; branchId: string; patientNo: string; qrToken: string }) {
    return prisma.$transaction(async (tx) => {
      await this.assertUniqueContact(tx, data);
      const patient = await tx.patient.create({
        data: { ...data, ...patientAgeChange(data) },
        include: { branch: true, lead: true, medicalProfile: true },
      });

      await tx.lead.update({
        where: { id: data.leadId },
        data: { status: 'CONVERTED', convertedAt: new Date() },
      });

      return patient;
    });
  },

  convertLeadWithProfile(
    data: PatientInput & {
      leadId: string;
      branchId: string;
      patientNo: string;
      qrToken: string;
      medicalProfile: MedicalProfileData;
      attestation?: IntakeAttestation;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      if (data.attestation) await this.assertUniqueContact(tx, data);
      // Keep the patient on the same person as the enquiry, so later bookings reach this record.
      const personTaken = data.personId ? await tx.patient.findFirst({ where: { personId: data.personId, deletedAt: undefined }, select: { id: true } }) : null;
      const patient = await tx.patient.create({
        data: {
          leadId: data.leadId,
          personId: personTaken ? undefined : data.personId,
          intakeAttestations: data.attestation ? { create: data.attestation } : undefined,
          branchId: data.branchId,
          patientNo: data.patientNo,
          qrToken: data.qrToken,
          fullName: data.fullName,
          mobile: data.mobile,
          email: data.email,
          ...patientAgeChange(data),
          dateOfBirth: data.dateOfBirth,
          sex: data.sex,
          address: data.address,
          occupation: data.occupation,
          maritalStatus: data.maritalStatus,
          medicalProfile: {
            create: data.medicalProfile,
          },
        },
        include: { branch: true, lead: true, medicalProfile: true },
      });

      await tx.lead.update({
        where: { id: data.leadId },
        data: { status: 'CONVERTED', convertedAt: new Date() },
      });

      return patient;
    });
  },

  createFromClinicQr(
    data: PatientInput & {
      branchId: string;
      patientNo: string;
      qrToken: string;
      medicalProfile: MedicalProfileData;
      registrationRequestKey?: string;
      registrationRequestDigest?: string;
    },
    db: DbTransaction = prisma,
  ) {
    return db.patient.create({
      data: {
        personId: data.personId,
        branchId: data.branchId,
        patientNo: data.patientNo,
        qrToken: data.qrToken,
        fullName: data.fullName,
        mobile: data.mobile,
        email: data.email,
        ...patientAgeChange(data),
        dateOfBirth: data.dateOfBirth,
        sex: data.sex,
        address: data.address,
        occupation: data.occupation,
        maritalStatus: data.maritalStatus,
        registrationRequestKey: data.registrationRequestKey,
        registrationRequestDigest: data.registrationRequestDigest,
        registrationSource: 'DIRECT_PATIENT_REGISTRATION',
        medicalProfile: {
          create: data.medicalProfile,
        },
      },
      include: { branch: true, lead: true, medicalProfile: true },
    });
  },

  findByQrToken(qrToken: string) {
    return prisma.patient.findUnique({
      where: { qrToken },
      include: { branch: true, medicalProfile: true },
    });
  },

  submitQrProfile(
    qrToken: string,
    patientData: Partial<PatientInput>,
    medicalData: MedicalProfileData,
    attestation?: IntakeAttestation,
  ) {
    return prisma.$transaction(async (tx) => {
      let ageRecord: AgeRecord | undefined;
      if (attestation || patientData.age !== undefined || patientData.dateOfBirth !== undefined) {
        await tx.$executeRaw`SELECT id FROM "Patient" WHERE "qrToken" = ${qrToken} FOR UPDATE`;
        const current = await tx.patient.findUniqueOrThrow({ where: { qrToken } });
        ageRecord = current;
        if (attestation && ((patientData.mobile && normalizeMobile(patientData.mobile) !== normalizeMobile(current.mobile))
          || (patientData.fullName && !isSameName(patientData.fullName, current.fullName)))) {
          await this.assertUniqueContact(tx, { fullName: patientData.fullName ?? current.fullName, mobile: patientData.mobile ?? current.mobile, email: current.email }, current.id);
        }
        if (attestation && current.personId) await tx.person.update({
          where: { id: current.personId },
          data: {
            fullName: patientData.fullName, primaryMobile: patientData.mobile,
            normalizedMobile: patientData.mobile ? normalizeMobile(patientData.mobile) : undefined,
            sex: patientData.sex, address: patientData.address,
          },
        });
      }
      const patient = await tx.patient.update({
        where: { qrToken, deletedAt: null },
        data: { ...patientData, ...patientAgeChange(patientData, ageRecord), intakeAttestations: attestation ? { create: attestation } : undefined },
      });

      await tx.medicalProfile.upsert({
        where: { patientId: patient.id },
        update: medicalData,
        create: { patientId: patient.id, ...medicalData },
      });

      return tx.patient.findUniqueOrThrow({
        where: { id: patient.id },
        include: { branch: true, medicalProfile: true },
      });
    });
  },

  /** Several patients may share a mobile or email. Only the same name on the same contact is a duplicate. */
  async assertUniqueContact(tx: DbTransaction, input: { fullName: string; mobile: string; email?: string | null }, excludeId = '') {
    const mobile = normalizeMobile(input.mobile);
    const email = normalizeEmail(input.email) ?? '';
    if (mobile.length < 8) throw new HttpError(400, 'Enter a valid mobile number');
    const locks = [`patient-mobile:${mobile}`, ...(email ? [`patient-email:${email}`] : [])].sort();
    for (const key of locks) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const duplicates = await tx.$queryRaw<{ fullName: string }[]>`
      SELECT "fullName" FROM "Patient"
      WHERE "deletedAt" IS NULL AND id <> ${excludeId}
        AND (right(regexp_replace(mobile, '[^0-9]', '', 'g'), 10) = ${mobile}
          OR (${email} <> '' AND lower(trim(email)) = ${email}))`;
    if (duplicates.some((patient) => isSameName(patient.fullName, input.fullName))) throw new HttpError(409, 'A patient with this name already exists with the same mobile or email');
  },

  upsertMedicalProfile(patientId: string, data: MedicalProfileData, updatedById?: string, reason?: string, transaction?: DbTransaction) {
    const save = async (tx: DbTransaction) => {
      const previous = await tx.medicalProfile.findUnique({ where: { patientId } });
      const profile = await tx.medicalProfile.upsert({
        where: { patientId },
        update: data,
        create: { patientId, ...data },
      });
      await tx.medicalProfileVersion.create({
        data: {
          medicalProfileId: profile.id,
          previousValue: previous ?? undefined,
          updatedValue: profile,
          updatedById,
          reason,
        },
      });
      return profile;
    };
    return transaction ? save(transaction) : prisma.$transaction(save);
  },
};
