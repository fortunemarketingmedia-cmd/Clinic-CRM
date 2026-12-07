import { Router } from 'express';
import { clinicalController } from '../controllers/clinical.controller.js';
import { patientController } from '../controllers/patient.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import { Role } from '@prisma/client';

export const patientRoutes = Router();

patientRoutes.use(requireAuth);

patientRoutes.get('/', (req, res, next) => {
  patientController.list(req, res).catch(next);
});

patientRoutes.post('/registration', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.submitManualBatch(req, res).catch(next);
});

patientRoutes.post('/import', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.import(req, res).catch(next);
});

patientRoutes.post('/convert', (req, res, next) => {
  patientController.convertLead(req, res).catch(next);
});

patientRoutes.get('/:id', (req, res, next) => {
  patientController.get(req, res).catch(next);
});

patientRoutes.get('/:id/timeline', (req, res, next) => {
  patientController.timeline(req, res).catch(next);
});

patientRoutes.patch('/:id', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.update(req, res).catch(next);
});

patientRoutes.get('/:id/notes', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.listNotes(req, res).catch(next);
});

patientRoutes.post('/:id/notes', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.saveNote(req, res).catch(next);
});

patientRoutes.patch('/:id/notes/:noteId', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.saveNote(req, res).catch(next);
});

patientRoutes.put('/:id/medical-profile', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  patientController.upsertMedicalProfile(req, res).catch(next);
});

patientRoutes.get('/:id/sessions', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  clinicalController.listSessions(req, res).catch(next);
});

patientRoutes.post('/:id/sessions', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  clinicalController.createSession(req, res).catch(next);
});

patientRoutes.patch('/:id/sessions/:sessionId', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  clinicalController.updateSession(req, res).catch(next);
});

patientRoutes.delete('/:id/sessions/:sessionId', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  clinicalController.deleteSession(req, res).catch(next);
});

patientRoutes.get('/:id/packages', (req, res, next) => {
  clinicalController.listPackages(req, res).catch(next);
});

patientRoutes.post('/:id/packages', (req, res, next) => {
  clinicalController.createPackage(req, res).catch(next);
});

patientRoutes.get('/:id/files', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  clinicalController.listFiles(req, res).catch(next);
});

patientRoutes.post('/:id/files', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  clinicalController.createFile(req, res).catch(next);
});
