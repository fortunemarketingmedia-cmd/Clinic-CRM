import { rateLimit } from '../middleware/rate-limit.js';
import { Router } from 'express';
import { formsController } from '../controllers/forms.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { patientFileUpload } from '../middleware/file-upload.js';

export const formRoutes = Router();
formRoutes.use(requireAuth);
formRoutes.get('/templates', (req, res, next) => { formsController.listFormTemplates(req, res).catch(next); });
formRoutes.post('/templates', (req, res, next) => { formsController.createFormTemplate(req, res).catch(next); });
formRoutes.patch('/templates/:id', (req, res, next) => { formsController.updateFormTemplate(req, res).catch(next); });
formRoutes.post('/submissions', (req, res, next) => { formsController.submitForm(req, res).catch(next); });
formRoutes.get('/patients/:patientId/submissions', (req, res, next) => { formsController.listSubmissions(req, res).catch(next); });

export const consentRoutes = Router();
consentRoutes.use(requireAuth);
consentRoutes.get('/templates', (req, res, next) => { formsController.listConsentTemplates(req, res).catch(next); });
consentRoutes.post('/templates', (req, res, next) => { formsController.createConsentTemplate(req, res).catch(next); });
consentRoutes.patch('/templates/:id', (req, res, next) => { formsController.updateConsentTemplate(req, res).catch(next); });
consentRoutes.get('/doctor-signature', (req, res, next) => { formsController.doctorSignature(req, res).catch(next); });
consentRoutes.post('/sign', (req, res, next) => { formsController.signConsent(req, res).catch(next); });
consentRoutes.post('/invitations', (req, res, next) => { formsController.createConsentInvitation(req, res).catch(next); });
consentRoutes.post('/invitations/:id/revoke', (req, res, next) => { formsController.revokeConsentInvitation(req, res).catch(next); });
consentRoutes.get('/patients/:patientId', (req, res, next) => { formsController.listConsentRecords(req, res).catch(next); });
consentRoutes.post('/:id/complete', (req, res, next) => { formsController.completePendingConsent(req, res).catch(next); });
consentRoutes.post('/:id/withdraw', (req, res, next) => { formsController.withdrawConsent(req, res).catch(next); });
consentRoutes.get('/:id/signatures/:signer', (req, res, next) => { formsController.consentSignature(req, res).catch(next); });
consentRoutes.get('/:id/pdf', (req, res, next) => { formsController.consentPdf(req, res).catch(next); });

export const fileRoutes = Router();
fileRoutes.use(requireAuth);
fileRoutes.get('/:id/content', (req, res, next) => { formsController.fileContent(req, res).catch(next); });
fileRoutes.get('/', (req, res, next) => { formsController.listFiles(req, res).catch(next); });
fileRoutes.post('/', rateLimit({ windowMs: 60_000, max: 40, keyPrefix: 'file-upload', key: (req) => req.user!.id }), patientFileUpload.array('file', 20), (req, res, next) => { formsController.uploadFile(req, res).catch(next); });
