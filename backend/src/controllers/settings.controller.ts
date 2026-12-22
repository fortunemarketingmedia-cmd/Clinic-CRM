import type { Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { settingsService } from '../services/settings.service.js';
import { settingsSchema } from '../validations/settings.validation.js';

// Billing and tax settings belong to Finance, which stays administrator-only.
const financeSettingKeys = ['gstNumber', 'defaultSacCode', 'invoicePrefix', 'gstPercent', 'invoiceTerms', 'invoiceSignature', 'invoiceFooter', 'paymentInstructions', 'invoiceTemplate'] as const;

export const settingsController = {
  async get(_req: Request, res: Response) {
    const settings = await settingsService.getSettings();
    return res.json({ data: settings });
  },

  async update(req: Request, res: Response) {
    const input = settingsSchema.parse(req.body);
    if (req.user?.role !== 'ADMIN') for (const key of financeSettingKeys) delete input[key];
    const settings = await settingsService.updateSettings({
      ...input,
      patientFormConfig: input.patientFormConfig as Prisma.InputJsonValue | undefined,
    });
    return res.json({ data: settings });
  },
};
