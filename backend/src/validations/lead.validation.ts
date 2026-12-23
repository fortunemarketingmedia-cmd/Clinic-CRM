import { AppointmentType, EnquirySource, LeadPriority, LeadStatus } from '@prisma/client';
import { z } from 'zod';
import { clinicDate } from '../utils/clinic-time.js';

export const createLeadSchema = z.object({
  name: z.string().min(2),
  mobile: z.string().min(8),
  email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().email().optional()),
  address: z.string().optional(),
  source: z.nativeEnum(EnquirySource),
  priority: z.nativeEnum(LeadPriority).default(LeadPriority.MEDIUM),
  nextFollowupAt: clinicDate().optional(),
  lastContactedAt: clinicDate().optional(),
  followupNotes: z.string().optional(),
  interestedTreatment: z.string().optional(),
  branchId: z.string().min(1),
  appointmentType: z.enum([AppointmentType.CLINIC_VISIT, AppointmentType.VIDEO_CONSULTATION]).default(AppointmentType.CLINIC_VISIT),
  appointmentAt: clinicDate().optional(),
  ownerId: z.string().optional(),
  nextAction: z.string().min(1).optional(),
  nextActionDueAt: clinicDate().optional(),
});

export const websiteLeadSchema = z.object({
  name: z.string().min(2).max(120),
  mobile: z.string().min(8).max(32),
  email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().email().optional()),
  branchId: z.string().min(1).optional(),
  branchName: z.string().min(1).max(120).optional(),
  interestedTreatment: z.string().max(160).optional(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  message: z.string().max(2_000).optional(),
  formName: z.string().max(120).optional(),
  pageUrl: z.string().url().max(1_000).optional(),
  utmSource: z.string().max(160).optional(),
  utmMedium: z.string().max(160).optional(),
  utmCampaign: z.string().max(160).optional(),
  privacyConsent: z.literal(true),
  consentAt: z.string().datetime(),
  website: z.string().max(0).optional(),
});

export const updateLeadSchema = createLeadSchema
  .partial()
  .extend({
    status: z.nativeEnum(LeadStatus).optional(),
    qualificationStatus: z.string().optional(),
    qualificationNotes: z.string().optional(),
    leadScore: z.coerce.number().int().min(0).max(100).optional(),
    lostReason: z.string().optional(),
    lostNotes: z.string().optional(),
    disqualificationReason: z.string().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const leadQuerySchema = z.object({
  branchId: z.string().optional(),
  status: z.nativeEnum(LeadStatus).optional(),
  source: z.nativeEnum(EnquirySource).optional(),
  search: z.string().optional(),
  createdFrom: clinicDate().optional(),
  createdTo: clinicDate().optional(),
  includeClosed: z.coerce.boolean().optional(),
  view: z.enum(['ACTIVE', 'ARCHIVED', 'MANUAL']).optional(),
  archiveOutcome: z.enum(['WON', 'LOST']).optional(),
  ownerId: z.string().optional(),
  interestedTreatment: z.string().trim().optional(),
  lostReason: z.string().trim().optional(),
  closedFrom: clinicDate().optional(),
  closedTo: clinicDate().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const duplicateLeadQuerySchema = z.object({
  mobile: z.string().optional(),
  email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().email().optional()),
  branchId: z.string().optional(),
}).refine((value) => Boolean(value.mobile || value.email), 'Mobile or email is required');
