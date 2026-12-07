import { chmod, readFile, unlink } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { doctorSignatureDataUrl } from '../assets/doctor-signature.js';
import type { Request, Response } from 'express';
import { formsService } from '../services/forms.service.js';
import { HttpError } from '../utils/http-error.js';
import { completePendingConsentSchema, consentInvitationSchema, consentSignSchema, consentTemplateSchema, consentTemplateUpdateSchema, consentWithdrawalSchema, fileQuerySchema, formSubmissionSchema, formTemplateQuerySchema, formTemplateSchema, formTemplateUpdateSchema, publicConsentSignSchema, secureFileMetadataSchema, secureFileSchema } from '../validations/forms.validation.js';

function actor(req: Request) { if (!req.user) throw new HttpError(401, 'Authentication required'); return { id: req.user.id, role: req.user.role, userId: req.user.id, ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId }; }

export const formsController = {
  async listFormTemplates(req: Request, res: Response) { return res.json({ data: await formsService.listFormTemplates(formTemplateQuerySchema.parse(req.query), actor(req)) }); },
  async createFormTemplate(req: Request, res: Response) { return res.status(201).json({ data: await formsService.createFormTemplate(formTemplateSchema.parse(req.body), actor(req)) }); },
  async updateFormTemplate(req: Request, res: Response) { return res.json({ data: await formsService.updateFormTemplate(req.params.id, formTemplateUpdateSchema.parse(req.body), actor(req)) }); },
  async submitForm(req: Request, res: Response) { return res.status(201).json({ data: await formsService.submitForm(formSubmissionSchema.parse(req.body), actor(req)) }); },
  async listSubmissions(req: Request, res: Response) { return res.json({ data: await formsService.listSubmissions(req.params.patientId, actor(req)) }); },
  async listConsentTemplates(req: Request, res: Response) { const query = formTemplateQuerySchema.pick({ branchId: true }).parse(req.query); return res.json({ data: await formsService.listConsentTemplates(query.branchId, actor(req)) }); },
  async createConsentTemplate(req: Request, res: Response) { return res.status(201).json({ data: await formsService.createConsentTemplate(consentTemplateSchema.parse(req.body), actor(req)) }); },
  async updateConsentTemplate(req: Request, res: Response) { return res.json({ data: await formsService.updateConsentTemplate(req.params.id, consentTemplateUpdateSchema.parse(req.body), actor(req)) }); },
  async signConsent(req: Request, res: Response) { return res.status(201).json({ data: await formsService.signConsent(consentSignSchema.parse(req.body), actor(req)) }); },
  async doctorSignature(_req: Request, res: Response) { res.setHeader('Cache-Control', 'private, no-store'); return res.json({ data: { dataUrl: doctorSignatureDataUrl } }); },
  async createConsentInvitation(req: Request, res: Response) { return res.status(201).json({ data: await formsService.createConsentInvitation(consentInvitationSchema.parse(req.body), actor(req)) }); },
  async revokeConsentInvitation(req: Request, res: Response) { return res.json({ data: await formsService.revokeConsentInvitation(req.params.id, actor(req)) }); },
  async completePendingConsent(req: Request, res: Response) { return res.json({ data: await formsService.completePendingConsent(req.params.id, completePendingConsentSchema.parse(req.body), actor(req)) }); },
  async getPublicConsent(req: Request, res: Response) { return res.json({ data: await formsService.getPublicConsent(req.params.token) }); },
  async submitPublicConsent(req: Request, res: Response) { return res.status(201).json({ data: await formsService.submitPublicConsent(req.params.token, publicConsentSignSchema.parse(req.body), { ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId }) }); },
  async listConsentRecords(req: Request, res: Response) { return res.json({ data: await formsService.listConsentRecords(req.params.patientId, actor(req)) }); },
  async withdrawConsent(req: Request, res: Response) { const input = consentWithdrawalSchema.parse(req.body); return res.json({ data: await formsService.withdrawConsent(req.params.id, input.reason, actor(req)) }); },
  async consentSignature(req: Request, res: Response) { const signer = req.params.signer; if (signer !== 'patient' && signer !== 'doctor' && signer !== 'guardian') throw new HttpError(404, 'Unknown signer'); const { buffer, mimeType } = await formsService.consentSignature(req.params.id, signer, actor(req)); res.setHeader('Content-Type', mimeType); res.setHeader('Cache-Control', 'private, no-store'); return res.send(buffer); },
  async consentPdf(req: Request, res: Response) { const buffer = await formsService.consentPdf(req.params.id, actor(req)); res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="consent-${req.params.id}.pdf"`); return res.send(buffer); },
  async uploadFile(req: Request, res: Response) {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length > 1) {
      let metadata: unknown;
      try { metadata = JSON.parse(String(req.body.metadata ?? '{}')); }
      catch { throw new HttpError(400, 'Upload metadata must be valid JSON'); }
      const input = secureFileMetadataSchema.parse(metadata);
      const uploaded = [];
      try {
        for (const file of files) {
          await chmod(file.path, 0o600);
          if (file.mimetype !== input.mimeType) throw new HttpError(400, 'Uploaded file type does not match its metadata');
          uploaded.push(await formsService.uploadFile({ ...input, originalFilename: file.originalname, mimeType: file.mimetype, idempotencyKey: undefined }, actor(req), await readFile(file.path)));
        }
      } finally { await Promise.all(files.map((file) => unlink(file.path).catch(() => undefined))); }
      return res.status(201).json({ data: uploaded });
    }
    const file = files[0] ?? req.file;
    if (file) {
      try {
        await chmod(file.path, 0o600);
        let metadata: unknown;
        try { metadata = JSON.parse(String(req.body.metadata ?? '{}')); }
        catch { throw new HttpError(400, 'Upload metadata must be valid JSON'); }
        const input = secureFileMetadataSchema.parse(metadata);
        if (file.mimetype !== input.mimeType) throw new HttpError(400, 'Uploaded file type does not match its metadata');
        const buffer = await readFile(file.path);
        return res.status(201).json({ data: await formsService.uploadFile(input, actor(req), buffer) });
      } finally { await unlink(file.path).catch(() => undefined); }
    }
    return res.status(201).json({ data: await formsService.uploadFile(secureFileSchema.parse(req.body), actor(req)) });
  },
  async listFiles(req: Request, res: Response) { return res.json({ data: await formsService.listFiles(fileQuerySchema.parse(req.query), actor(req)) }); },
  async fileContent(req: Request, res: Response) { const file = await formsService.fileContent(req.params.id, actor(req)); res.setHeader('Content-Type', file.mimeType); res.setHeader('Content-Disposition', `inline; filename="${file.filename.replace(/[\r\n"]/g, '_')}"`); res.setHeader('ETag', `"${file.checksum}"`); res.setHeader('Cache-Control', 'private, no-store'); try {
      if (req.header('if-none-match') === `"${file.checksum}"`) { file.stream.destroy(); return res.status(304).end(); }
      await pipeline(file.stream, res);
    } finally { await file.cleanup(); }
  },
};
