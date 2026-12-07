import { Role } from '@prisma/client';
import { Router } from 'express';
import { leadController } from '../controllers/lead.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import { leadImportUpload } from '../middleware/file-upload.js';

export const leadRoutes = Router();

leadRoutes.use(requireAuth);

leadRoutes.get('/', (req, res, next) => {
  leadController.list(req, res).catch(next);
});

leadRoutes.post('/', (req, res, next) => {
  leadController.create(req, res).catch(next);
});

leadRoutes.post('/import', requireRole(Role.ADMIN, Role.RECEPTIONIST), leadImportUpload.single('file'), (req, res, next) => {
  leadController.import(req, res).catch(next);
});

leadRoutes.get('/duplicates/search', (req, res, next) => {
  leadController.duplicates(req, res).catch(next);
});

leadRoutes.get('/:id', (req, res, next) => {
  leadController.get(req, res).catch(next);
});

leadRoutes.get('/:id/timeline', (req, res, next) => {
  leadController.timeline(req, res).catch(next);
});

leadRoutes.get('/:id/score-history', (req, res, next) => {
  leadController.scoreHistory(req, res).catch(next);
});

leadRoutes.post('/:id/recalculate-score', (req, res, next) => {
  leadController.recalculateScore(req, res).catch(next);
});

leadRoutes.patch('/:id', (req, res, next) => {
  leadController.update(req, res).catch(next);
});

leadRoutes.delete('/:id', requireRole(Role.ADMIN, Role.RECEPTIONIST), (req, res, next) => {
  leadController.delete(req, res).catch(next);
});
