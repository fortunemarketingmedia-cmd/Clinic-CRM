import type { Request, Response } from 'express';
import { patientService, registrationDigest } from '../services/patient.service.js';
import { HttpError } from '../utils/http-error.js';
import {
  convertLeadSchema,
  medicalProfileSchema,
  patientQuerySchema,
  importPatientsSchema,
  patientDetailsSchema,
  patientNoteSchema,
} from '../validations/patient.validation.js';
import { qrBatchSchema, qrRegistrationSchema } from '../validations/qr.validation.js';
import { auditService } from '../services/audit.service.js';
import { accessService } from '../services/access.service.js';
import { leadService } from '../services/lead.service.js';

import { patientNotesService } from '../services/patient-notes.service.js';

function staffActor(req: Request) {
  if (!req.user) throw new HttpError(401, 'Authentication required');
  return { userId: req.user.id, role: req.user.role, ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId };
}

export const patientController = {
  async list(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const query = patientQuerySchema.parse(req.query);
    await accessService.assertBranchAccess(req.user.id, req.user.role, query.branchId);
    const patients = await patientService.listPatients({ ...query, role: req.user.role });
    return res.json({ data: patients.items, meta: { total: patients.total, page: patients.page, pageSize: patients.pageSize, totalPages: Math.ceil(patients.total / patients.pageSize) } });
  },

  async get(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const patient = await patientService.getPatient(req.params.id, req.user.role);
    await accessService.assertBranchAccess(req.user.id, req.user.role, patient.branchId);
    return res.json({ data: patient });
  },

  async timeline(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const patient = await patientService.getPatient(req.params.id, req.user.role);
    await accessService.assertBranchAccess(req.user.id, req.user.role, patient.branchId);
    const timeline = await patientService.getPatientTimeline(req.params.id);
    return res.json({ data: timeline });
  },

  async convertLead(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const input = convertLeadSchema.parse(req.body);
    await leadService.getLead(input.leadId, req.user);
    const patient = await patientService.convertLead(input, req.user);
    return res.status(201).json({ data: patient });
  },

  async import(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const input = importPatientsSchema.parse(req.body);
    await accessService.assertBranchAccess(req.user.id, req.user.role, input.branchId);
    const result = await patientService.importPatients(input);
    await auditService.record(
      { userId: req.user.id, branchId: input.branchId, ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId },
      { action: 'PATIENT_DATA_IMPORTED', entity: 'Patient', newValue: { received: input.rows.length, imported: result.imported, skipped: result.skipped } },
    );
    return res.status(201).json({ data: result });
  },

  async update(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const existing = await patientService.getPatient(req.params.id, req.user.role);
    await accessService.assertBranchAccess(req.user.id, req.user.role, existing.branchId);
    const input = patientDetailsSchema.parse(req.body);
    const patient = await patientService.updatePatient(req.params.id, input, staffActor(req));
    return res.json({ data: patient });
  },

  async upsertMedicalProfile(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const existing = await patientService.getPatient(req.params.id, req.user.role);
    await accessService.assertBranchAccess(req.user.id, req.user.role, existing.branchId);
    const input = medicalProfileSchema.parse(req.body);
    const profile = await patientService.upsertMedicalProfile(req.params.id, input, req.user.id);
    await auditService.record({ userId: req.user.id, ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId }, { action: 'MEDICAL_PROFILE_UPDATED', entity: 'Patient', entityId: req.params.id });
    return res.json({ data: profile });
  },

  async listNotes(req: Request, res: Response) {
    return res.json({ data: await patientNotesService.list(req.params.id, staffActor(req)) });
  },

  async saveNote(req: Request, res: Response) {
    const { content } = patientNoteSchema.parse(req.body);
    const note = await patientNotesService.save(req.params.id, content, staffActor(req), req.params.noteId);
    return res.status(req.params.noteId ? 200 : 201).json({ data: note });
  },

  async submitQrBatch(req: Request, res: Response) {
    const { registrations } = qrBatchSchema.parse(req.body);
    await patientService.assertClinicQrEnabled();
    const results = [];
    for (const { key, values } of registrations) {
      const parsed = qrRegistrationSchema.safeParse(values);
      if (!parsed.success) {
        results.push({ key, submitted: false, message: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(' · ') });
        continue;
      }
      try {
        const patient = await patientService.submitQrRegistration('clinic', parsed.data,
          { ipAddress: req.ip, deviceMetadata: req.header('user-agent') }, { key, digest: registrationDigest(values) });
        results.push({ key, submitted: true, patientNo: patient.patientNo });
      } catch (error) {
        results.push({ key, submitted: false, message: error instanceof HttpError && error.statusCode < 500
          ? error.message : 'Registration could not be saved. Please try again.' });
      }
    }
    return res.json({ data: results });
  },

  async getQrRegistration(req: Request, res: Response) {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const registration = await patientService.getQrRegistration(req.params.token, branchId);
    return res.json({ data: registration });
  },

  async submitQrRegistration(req: Request, res: Response) {
    const input = qrRegistrationSchema.parse(req.body);
    const patient = await patientService.submitQrRegistration(req.params.token, input, { ipAddress: req.ip, deviceMetadata: req.header('user-agent') });
    return res.json({ data: { patientNo: patient.patientNo, submitted: true } });
  },
};
