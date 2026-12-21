import {
  ClinicalConsentStatus,
  EncounterStatus,
  EncounterType,
  PatientAcceptanceStatus,
  PrescriptionStatus,
  PrescriptionSuggestionType,
  ProcedureSessionStatus,
  TreatmentPlanStatus,
} from '@prisma/client';
import { z } from 'zod';
import { clinicDate } from '../utils/clinic-time.js';

const optionalText = z.string().trim().optional();

export const clinicalListQuerySchema = z.object({ branchId: z.string().optional(), date: clinicDate().optional() });
export const treatmentCatalogueQuerySchema = z.object({ branchId: z.string().trim().min(1).optional() });
export const patientTreatmentQuerySchema = treatmentCatalogueQuerySchema.extend({
  view: z.enum(['ongoing', 'history']).default('ongoing'),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const encounterSchema = z.object({
  appointmentId: z.string().optional(), branchId: z.string().min(1), doctorId: z.string().min(1), therapistId: z.string().optional(),
  type: z.nativeEnum(EncounterType), visitDate: clinicDate(), chiefComplaint: optionalText, history: optionalText,
  examination: optionalText, assessment: optionalText, diagnosis: optionalText, treatmentAdvised: optionalText,
  procedurePerformed: optionalText, followUpPlan: optionalText, clinicalNotes: optionalText, templateKey: optionalText,
  attachments: z.array(z.object({ name: z.string(), url: z.string(), category: z.string().optional() })).optional(),
  status: z.nativeEnum(EncounterStatus).refine((value) => value === 'DRAFT' || value === 'COMPLETED', 'New encounters must be draft or completed').default('DRAFT'),
});

export const encounterUpdateSchema = encounterSchema.omit({ branchId: true, doctorId: true }).partial();
export const addendumSchema = z.object({ content: z.string().trim().min(3) });

const treatmentPlanItemSchema = z.object({
  serviceId: z.string().optional(), name: z.string().trim().min(2), plannedSessions: z.coerce.number().int().positive(),
  completedSessions: z.coerce.number().int().min(0).default(0), frequency: optionalText, practitionerId: z.string().optional(),
  estimatedAmount: z.coerce.number().min(0).optional(), notes: optionalText,
});

export const treatmentPlanSchema = z.object({
  branchId: z.string().min(1), concern: z.string().trim().min(2), diagnosis: optionalText, goals: optionalText,
  assignedDoctorId: z.string().min(1), assignedTherapistId: z.string().optional(), estimatedStartDate: clinicDate().optional(),
  estimatedEndDate: clinicDate().optional(), estimatedCost: z.coerce.number().min(0).optional(),
  status: z.nativeEnum(TreatmentPlanStatus).refine((value) => value === 'DRAFT', 'New treatment plans must begin as drafts').default('DRAFT'), patientAcceptance: z.nativeEnum(PatientAcceptanceStatus).default('PENDING'),
  consentStatus: z.nativeEnum(ClinicalConsentStatus).default('PENDING'), reviewDate: clinicDate().optional(), outcome: optionalText,
  notes: optionalText, items: z.array(treatmentPlanItemSchema).min(1),
});

export const treatmentPlanUpdateSchema = z.object({
  status: z.nativeEnum(TreatmentPlanStatus).optional(), patientAcceptance: z.nativeEnum(PatientAcceptanceStatus).optional(),
  consentStatus: z.nativeEnum(ClinicalConsentStatus).optional(), reviewDate: clinicDate().optional(), outcome: optionalText, notes: optionalText,
});

const strokes = z.array(z.object({ points: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(1).max(1000) })).max(200);

export const treatmentVisibilitySchema = z.object({
  treatmentName: z.string().min(1).max(200).refine((name) => Boolean(name.trim()), 'Choose a treatment'),
  removed: z.boolean(),
});

export const procedureSessionSchema = z.object({
  appointmentId: z.string().optional(), encounterId: z.string().optional(), treatmentPlanId: z.string().optional(),
  treatmentPlanItemId: z.string().optional(), packageId: z.string().optional(), branchId: z.string().min(1),
  procedureName: z.string().trim().min(2), treatmentArea: optionalText,
  treatmentAreas: z.array(z.enum(['FACE', 'BODY', 'NECK', 'SCALP', 'OTHER'])).max(5).transform((areas) => [...new Set(areas)]).optional(), practitionerId: z.string().min(1), assistantId: z.string().optional(),
  roomId: z.string().optional(), deviceId: z.string().optional(), deviceSerialNumber: optionalText,
  deviceParameters: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  consumables: z.array(z.object({ name: z.string(), quantity: z.number().positive(), unit: z.string().optional() })).optional(),
  batchNumbers: z.array(z.string()).optional(), preProcedureChecklist: z.record(z.string(), z.boolean()).optional(),
  consentVerified: z.boolean().default(false), anaesthesia: optionalText, procedureNotes: optionalText, patientTolerance: optionalText,
  immediateReaction: optionalText, complication: optionalText, postCareInstructions: optionalText, followUpDate: clinicDate().optional(),
  beforeImages: z.array(z.string()).optional(), afterImages: z.array(z.string()).optional(), adverseEventFlag: z.boolean().default(false),
  status: z.nativeEnum(ProcedureSessionStatus).default('PLANNED'), performedAt: clinicDate().optional(),
  // Sitting record chart (clinic "Stages" sheets): named face/body chart, HIFU face & neck KJ boxes, or manual details.
  sittingName: z.string().trim().min(1).max(120).optional(),
  sittingNumber: z.number().int().min(1).max(500).optional(), chartType: z.enum(['FACE', 'BODY', 'HIFU', 'OTHER']).optional(),
  chartMarkings: z.union([strokes, z.partialRecord(z.enum(['FACE', 'BODY', 'NECK', 'SCALP', 'OTHER']), strokes)]).optional(),
  // HIFU "Face & Neck Patient Record": KJ written in each box, keyed by box id (depth, side, number), e.g. "d45-R1".
  chartValues: z.record(z.string().regex(/^d(45|30|15)-[RLC]\d{1,2}$/), z.string().trim().min(1).max(12))
    .refine((values) => Object.keys(values).length <= 100, 'Too many chart values').optional(),
});

// Editing a recorded sitting: the record details only. Status and package deduction are set when it is recorded.
export const procedureSessionUpdateSchema = procedureSessionSchema.pick({
  sittingName: true, sittingNumber: true, chartType: true, chartMarkings: true, chartValues: true, deviceParameters: true,
  treatmentArea: true, treatmentAreas: true, procedureNotes: true, postCareInstructions: true, performedAt: true, practitionerId: true,
}).partial().refine((value) => Object.keys(value).length > 0, 'At least one field is required');

const prescriptionItemSchema = z.object({
  medicineId: z.string().optional(), medicineName: z.string().trim().min(2).max(160), saveToCatalogue: z.boolean().optional(), genericName: optionalText, strength: optionalText,
  medicineType: optionalText, strengthUnit: optionalText,
  dosage: z.string().trim().default(''), frequency: z.string().trim().default(''), duration: z.string().trim().default(''),
  route: optionalText, timing: optionalText, instructions: optionalText,
}).superRefine((item, context) => {
  const form = item.medicineType?.trim().toLowerCase() ?? '';
  const route = item.route?.trim().toLowerCase() ?? '';
  const topical = ['cream', 'gel', 'lotion', 'serum', 'shampoo', 'conditioner', 'ointment'].includes(form);
  const oral = ['tablet', 'capsule'].includes(form);
  const conflict = (message: string, path: string) => context.addIssue({ code: 'custom', path: [path], message });
  if ((topical && ['oral', 'by mouth', 'intravenous', 'intramuscular'].includes(route)) || (oral && ['intravenous', 'intramuscular'].includes(route)) || (form === 'injection' && ['oral', 'by mouth'].includes(route))) conflict('Route conflicts with medicine type; review both fields.', 'route');
  if ((form === 'tablet' && /^capsules?$/i.test(item.strengthUnit ?? '')) || (form === 'capsule' && /^tablets?$/i.test(item.strengthUnit ?? ''))) conflict('Strength unit conflicts with medicine type; review both fields.', 'strengthUnit');
});

const optionalNumber = z.preprocess((value) => (value === '' || value === null || value === undefined ? undefined : value), z.coerce.number().positive().optional());
const optionalList = z.array(z.string().trim().min(1).max(200)).max(30).optional().default([]);

export const prescriptionSchema = z.object({
  printLanguage: z.enum(['en', 'mr']).default('en'),
  encounterId: z.string().optional(), doctorId: z.string().min(1), prescribedAt: clinicDate().optional(),
  consultationType: optionalText, consultationSummary: optionalText, consultationNotes: optionalText, diagnosisSummary: optionalText,
  diagnoses: optionalList, treatments: optionalList, suggestedTreatments: optionalList, patientHistory: optionalText, height: optionalNumber, weight: optionalNumber,
  generalSuggestions: optionalList, investigations: optionalList, instructions: optionalText, precautions: optionalText,
  followUpDays: z.coerce.number().int().positive().max(3650).optional(), followUpDate: clinicDate().optional(),
  status: z.nativeEnum(PrescriptionStatus).refine((value) => value === 'DRAFT', 'New prescriptions must be drafts').default('DRAFT'),
  items: z.array(prescriptionItemSchema).default([]),
});

export const prescriptionSuggestionQuerySchema = z.object({
  type: z.nativeEnum(PrescriptionSuggestionType).optional(),
  search: z.string().trim().max(200).optional(),
  includeInactive: z.literal('1').optional(),
}).refine(({ type, includeInactive }) => !includeInactive || Boolean(type), 'Select an option type to include removed entries');
export const prescriptionSuggestionSchema = z.object({ type: z.nativeEnum(PrescriptionSuggestionType), value: z.string().trim().min(2).max(200) });
export const prescriptionSuggestionRemoveSchema = prescriptionSuggestionSchema.extend({ active: z.literal(false) });

export const medicineQuerySchema = z.object({ search: z.string().optional() });
