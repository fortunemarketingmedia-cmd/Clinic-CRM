import { renderPrescriptionTest } from '../services/prescription-letterhead.js';
import type { Request, Response } from 'express';
import { patient360Service } from '../services/patient-360.service.js';
import { HttpError } from '../utils/http-error.js';
import {
  patientTreatmentQuerySchema,
  treatmentCatalogueQuerySchema,
  addendumSchema,
  clinicalListQuerySchema,
  encounterSchema,
  encounterUpdateSchema,
  medicineQuerySchema,
  prescriptionSchema,
  prescriptionSuggestionQuerySchema,
  prescriptionSuggestionRemoveSchema,
  prescriptionSuggestionSchema,
  procedureSessionSchema,
  procedureSessionUpdateSchema,
  treatmentPlanSchema,
  treatmentPlanUpdateSchema,
  treatmentVisibilitySchema,
} from '../validations/patient-360.validation.js';

function actor(req: Request) {
  if (!req.user) throw new HttpError(401, 'Authentication required');
  return { id: req.user.id, role: req.user.role, userId: req.user.id, ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId };
}

export const patient360Controller = {
  async listTreatments(req: Request, res: Response) { return res.json(await patient360Service.listTreatments(patientTreatmentQuerySchema.parse(req.query), actor(req))); },
  async listTreatmentCatalogue(req: Request, res: Response) { const { branchId } = treatmentCatalogueQuerySchema.parse(req.query); return res.json({ data: await patient360Service.listTreatmentCatalogue(branchId, actor(req)) }); },
  async getPatient360(req: Request, res: Response) { return res.json({ data: await patient360Service.getPatient360(req.params.patientId, actor(req)) }); },
  async listEncounters(req: Request, res: Response) { return res.json({ data: await patient360Service.listEncounters(req.params.patientId, actor(req)) }); },
  async createEncounter(req: Request, res: Response) { return res.status(201).json({ data: await patient360Service.createEncounter(req.params.patientId, encounterSchema.parse(req.body), actor(req)) }); },
  async updateEncounter(req: Request, res: Response) { return res.json({ data: await patient360Service.updateEncounter(req.params.id, encounterUpdateSchema.parse(req.body), actor(req)) }); },
  async signEncounter(req: Request, res: Response) { return res.json({ data: await patient360Service.signEncounter(req.params.id, actor(req)) }); },
  async addAddendum(req: Request, res: Response) { const input = addendumSchema.parse(req.body); return res.status(201).json({ data: await patient360Service.addAddendum(req.params.id, input.content, actor(req)) }); },
  async listTreatmentPlans(req: Request, res: Response) { return res.json({ data: await patient360Service.listTreatmentPlans(req.params.patientId, actor(req)) }); },
  async createTreatmentPlan(req: Request, res: Response) { return res.status(201).json({ data: await patient360Service.createTreatmentPlan(req.params.patientId, treatmentPlanSchema.parse(req.body), actor(req)) }); },
  async updateTreatmentPlan(req: Request, res: Response) { return res.json({ data: await patient360Service.updateTreatmentPlan(req.params.id, treatmentPlanUpdateSchema.parse(req.body), actor(req)) }); },
  async setTreatmentVisibility(req: Request, res: Response) {
    await patient360Service.setTreatmentVisibility(req.params.patientId, treatmentVisibilitySchema.parse(req.body), actor(req));
    return res.status(204).send();
  },
  async listProcedureSessions(req: Request, res: Response) { return res.json({ data: await patient360Service.listProcedureSessions(req.params.patientId, actor(req)) }); },
  async updateProcedureSession(req: Request, res: Response) { return res.json({ data: await patient360Service.updateProcedureSession(req.params.id, procedureSessionUpdateSchema.parse(req.body), actor(req)) }); },
  async createProcedureSession(req: Request, res: Response) { return res.status(201).json({ data: await patient360Service.createProcedureSession(req.params.patientId, procedureSessionSchema.parse(req.body), actor(req)) }); },
  async listPrescriptions(req: Request, res: Response) { return res.json({ data: await patient360Service.listPrescriptions(req.params.patientId, actor(req)) }); },
  async createPrescription(req: Request, res: Response) { return res.status(201).json({ data: await patient360Service.createPrescription(req.params.patientId, prescriptionSchema.parse(req.body), actor(req)) }); },
  async signPrescription(req: Request, res: Response) { return res.json({ data: await patient360Service.signPrescription(req.params.id, actor(req)) }); },
  async prescriptionTestPrint(req: Request, res: Response) { const buffer = await renderPrescriptionTest({ xMm: Math.max(-5, Math.min(5, Number(req.query.x) || 0)), yMm: Math.max(-5, Math.min(5, Number(req.query.y) || 0)) }); res.type('application/pdf'); return res.send(buffer); },
  async prescriptionPreview(req: Request, res: Response) {
    const buffer = await patient360Service.getPrescriptionPreview(req.params.id, actor(req));
    res.setHeader('Cache-Control', 'private, no-store');
    res.type('application/octet-stream');
    return res.send(buffer);
  },
  async prescriptionPdf(req: Request, res: Response) {
    const buffer = await patient360Service.getPrescriptionPdf(req.params.id, actor(req), {
      test: req.query.test === '1',
      xMm: Math.max(-5, Math.min(5, Number(req.query.x) || 0)),
      yMm: Math.max(-5, Math.min(5, Number(req.query.y) || 0)),
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="prescription-${req.params.id}.pdf"`);
    return res.send(buffer);
  },
  async listMedicines(req: Request, res: Response) { const query = medicineQuerySchema.parse(req.query); return res.json({ data: await patient360Service.listMedicines(query.search) }); },
  async listPrescriptionSuggestions(req: Request, res: Response) { const query = prescriptionSuggestionQuerySchema.parse(req.query); return res.json({ data: await patient360Service.listPrescriptionSuggestions(query.type, query.search, query.includeInactive === '1') }); },
  async createPrescriptionSuggestion(req: Request, res: Response) { return res.status(201).json({ data: await patient360Service.createPrescriptionSuggestion(prescriptionSuggestionSchema.parse(req.body), actor(req)) }); },
  async removePrescriptionSuggestion(req: Request, res: Response) { return res.json({ data: await patient360Service.removePrescriptionSuggestion(prescriptionSuggestionRemoveSchema.parse(req.body), actor(req)) }); },
  async listTemplates(req: Request, res: Response) { const query = clinicalListQuerySchema.pick({ branchId: true }).parse(req.query); return res.json({ data: await patient360Service.listTemplates(query.branchId) }); },
};
