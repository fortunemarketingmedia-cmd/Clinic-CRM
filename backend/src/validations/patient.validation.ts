import { clientProfileSchema } from '../shared/client-profile.js';
import { EnquirySource, LeadStatus, Sex } from '@prisma/client';
import { z } from 'zod';

export const convertLeadSchema = z.object({
  leadId: z.string().min(1),
  fullName: z.string().min(2).optional(),
  mobile: z.string().min(8).optional(),
  email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().email().optional()),
  age: z.coerce.number().int().positive().optional(),
  sex: z.nativeEnum(Sex).optional(),
  address: z.string().optional(),
  occupation: z.string().optional(),
  maritalStatus: z.string().optional(),
});

export const birthDateSchema = z.iso.date()
  .refine((value) => value >= '1000-01-01' && value <= new Date().toISOString().slice(0, 10), 'Enter a valid date of birth')
  .transform((value) => new Date(value));

// Unlike lead conversion, editing must also support clearing an optional value.
export const updatePatientSchema = z.object({
  fullName: z.string().trim().min(2).optional(),
  mobile: z.string().trim().min(8).optional(),
  email: z.preprocess((value) => typeof value === 'string' ? value.trim() || null : value, z.email().nullable().optional()),
  branchId: z.string().min(1).optional(),
  dateOfBirth: birthDateSchema.nullable().optional(),
  age: z.coerce.number().int().positive().nullable().optional(),
  sex: z.nativeEnum(Sex).nullable().optional(),
  address: z.string().nullable().optional(),
  occupation: z.string().nullable().optional(),
  maritalStatus: z.string().nullable().optional(),
});

export const createPatientSchema = z.object({
  branchId: z.string().min(1),
  dateOfBirth: birthDateSchema.optional(),
  referredBy: z.string().optional(),
  fullName: z.string().min(2),
  email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().email().optional()),
  age: z.coerce.number().int().positive().optional(),
  sex: z.nativeEnum(Sex).optional(),
  mobile: z.string().min(8),
  address: z.string().optional(),
  maritalStatus: z.string().optional(),
  occupation: z.string().optional(),
  skinConcern: z.string().optional(),
  hairConcern: z.string().optional(),
  medicalHistory: z.string().optional(),
  currentMedications: z.string().optional(),
  allergyToDrugs: z.string().optional(),
  surgicalHistory: z.string().optional(),
  productAllergies: z.string().optional(),
  foodAllergies: z.string().optional(),
  previousAestheticProcedures: z.string().optional(),
  hairProductsUsed: z.string().optional(),
  breastfeedingStatus: z.string().optional(),
  familyHistory: z.string().optional(),
  smokingStatus: z.string().optional(),
  alcoholHistory: z.string().optional(),
  clinicalAlerts: z.string().optional(),
  criticalAlert: z.boolean().optional(),
  keloidOrHypertrophicScar: z.string().optional(),
  productsCurrentlyUsed: z.string().optional(),
  menstrualHistory: z.string().optional(),
  pregnancyStatus: z.string().optional(),
  notes: z.string().optional(),
});

export const medicalProfileSchema = z.object({
  reasonForChange: z.preprocess((value) => value === '' ? undefined : value, z.string().trim().min(2).optional()),
  referredBy: z.string().optional(),
  skinConcern: z.string().optional(),
  hairConcern: z.string().optional(),
  medicalHistory: z.string().optional(),
  currentMedications: z.string().optional(),
  allergyToDrugs: z.string().optional(),
  surgicalHistory: z.string().optional(),
  productAllergies: z.string().optional(),
  foodAllergies: z.string().optional(),
  previousAestheticProcedures: z.string().optional(),
  hairProductsUsed: z.string().optional(),
  breastfeedingStatus: z.string().optional(),
  familyHistory: z.string().optional(),
  smokingStatus: z.string().optional(),
  alcoholHistory: z.string().optional(),
  clinicalAlerts: z.string().optional(),
  criticalAlert: z.boolean().optional(),
  keloidOrHypertrophicScar: z.string().optional(),
  productsCurrentlyUsed: z.string().optional(),
  menstrualHistory: z.string().optional(),
  pregnancyStatus: z.string().optional(),
  notes: z.string().optional(),
});

export const patientDetailsSchema = updatePatientSchema.extend({
  medicalProfile: medicalProfileSchema.optional(),
  registrationOverrides: z.record(z.string().max(100), z.union([z.string().max(4000), z.boolean(), z.array(z.string().max(400)).max(50), z.null()])).optional(),
});

export const clientProfileUpdateSchema = z.object({
  branchId: z.string().min(1).optional(),
  clientProfile: clientProfileSchema,
});

export const patientNoteSchema = z.object({ content: z.string().trim().min(1).max(4000) });

export const patientQuerySchema = z.object({
  branchId: z.string().optional(),
  search: z.string().optional(),
  leadStatus: z.nativeEnum(LeadStatus).optional(),
  leadSource: z.nativeEnum(EnquirySource).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const importPatientsSchema = z.object({
  branchId: z.string().min(1),
  rows: z.array(z.object({
    fullName: z.string().trim().min(2),
    mobile: z.string().trim().min(8),
    email: z.string().trim().email().optional(),
    age: z.coerce.number().int().positive().max(120).optional(),
    sex: z.nativeEnum(Sex).optional(),
    address: z.string().trim().optional(),
    occupation: z.string().trim().optional(),
    maritalStatus: z.string().trim().optional(),
    referredBy: z.string().trim().optional(),
    medicalHistory: z.string().trim().optional(),
    notes: z.string().trim().optional(),
  })).min(1).max(5000),
});
