import type { Request, Response } from 'express';
import { z } from 'zod';
import { documentShareService } from '../services/document-share.service.js';
import type { SharedDocumentKind } from '../utils/document-link.js';
import { HttpError } from '../utils/http-error.js';

const shareSchema = z.object({ channel: z.enum(['WHATSAPP', 'EMAIL']) });

export const documentShareController = {
  async share(kind: SharedDocumentKind, req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    const { channel } = shareSchema.parse(req.body);
    const actor = { id: req.user.id, role: req.user.role, userId: req.user.id, ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId };
    return res.status(201).json({ data: await documentShareService.share(kind, req.params.id, channel, actor) });
  },

  /** Opened by the patient straight from WhatsApp or email, so problems are shown as a plain sentence. */
  async open(req: Request, res: Response) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const { pdf, filename } = await documentShareService.open(req.params.token, { ipAddress: req.ip, device: req.header('user-agent'), correlationId: req.correlationId });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      return res.send(pdf);
    } catch (error) {
      if (error instanceof HttpError) return res.status(error.statusCode).type('text/plain').send(error.message);
      throw error;
    }
  },
};
