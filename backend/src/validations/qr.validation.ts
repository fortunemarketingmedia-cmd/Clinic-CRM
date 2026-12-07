import { newClientProfileSchema } from '../shared/client-profile.js';
import { z } from 'zod';
import { birthDateSchema, createPatientSchema } from './patient.validation.js';
import { normalizeMobile } from '../utils/identity.js';

export const qrRegistrationSchema = createPatientSchema.extend({
  branchId: z.string().min(1).optional(),
  fullName: z.string().trim().min(2),
  mobile: z.string().trim().min(8).refine((value) => normalizeMobile(value).length >= 8, 'Enter a valid mobile number'),
  dateOfBirth: z.preprocess((value) => value === '' ? undefined : value, birthDateSchema.optional()),
  age: z.preprocess((value) => value === '' ? undefined : value, z.coerce.number().int().positive().max(120).optional()),
  sex: z.preprocess((value) => value === '' ? undefined : value, createPatientSchema.shape.sex),
}).catchall(z.unknown());

export const clientProfileRegistrationSchema = z.object({
  branchId: z.string().min(1).optional(),
  clientProfile: newClientProfileSchema,
});

export const qrBatchSchema = z.object({
  registrations: z.array(z.object({ key: z.uuid(), values: z.unknown() })).min(1).max(20),
}).refine(({ registrations }) => new Set(registrations.map(({ key }) => key)).size === registrations.length, 'Each registration needs a different key');
