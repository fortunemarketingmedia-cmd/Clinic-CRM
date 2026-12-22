import { Router } from 'express';
import { adLeadController } from '../controllers/ad-lead.controller.js';
import { patientController } from '../controllers/patient.controller.js';
import { leadController } from '../controllers/lead.controller.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { requireSharedSecret } from '../middleware/shared-secret.js';
import { env } from '../config/env.js';
import { documentShareController } from '../controllers/document-share.controller.js';
import { formsController } from '../controllers/forms.controller.js';

export const publicRoutes = Router();

publicRoutes.use(rateLimit({ windowMs: 60 * 1000, max: 60 }));

// The clinic QR is intentionally public for patient self-registration, so it
// receives a stricter per-IP limit than the shared public integration routes.
publicRoutes.use('/qr', rateLimit({ windowMs: 60 * 1000, max: 12, keyPrefix: 'qr-registration' }));

publicRoutes.get('/qr/:token', (req, res, next) => {
  patientController.getQrRegistration(req, res).catch(next);
});

publicRoutes.post('/qr/clinic/batch', (req, res, next) => {
  patientController.submitQrBatch(req, res).catch(next);
});

publicRoutes.post('/qr/:token', (req, res, next) => {
  patientController.submitQrRegistration(req, res).catch(next);
});

publicRoutes.use('/consents', rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: 'public-consents' }));
publicRoutes.get('/consents/:token', (req, res, next) => {
  formsController.getPublicConsent(req, res).catch(next);
});
publicRoutes.post('/consents/:token/sign', (req, res, next) => {
  formsController.submitPublicConsent(req, res).catch(next);
});

publicRoutes.get('/documents/:token', rateLimit({ windowMs: 60 * 1000, max: 30, keyPrefix: 'public-documents' }), (req, res, next) => {
  documentShareController.open(req, res).catch(next);
});

publicRoutes.post('/ads/google', requireSharedSecret(env.GOOGLE_ADS_INGEST_SECRET), (req, res, next) => {
  adLeadController.createPublic({ ...req.body, platform: 'GOOGLE', rawPayload: req.body }, res).catch(next);
});

publicRoutes.post('/ads/meta', requireSharedSecret(env.META_ADS_INGEST_SECRET), (req, res, next) => {
  adLeadController.createPublic({ ...req.body, platform: 'META', rawPayload: req.body }, res).catch(next);
});

publicRoutes.post(
  '/website-leads',
  rateLimit({ windowMs: 60 * 1000, max: 12, keyPrefix: 'website-leads' }),
  requireSharedSecret(env.WEBSITE_LEAD_INGEST_SECRET),
  (req, res, next) => {
    leadController.createWebsiteLead(req, res).catch(next);
  },
);
