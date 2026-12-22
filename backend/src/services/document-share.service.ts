import type { Role } from '@prisma/client';
import { patient360Repository } from '../repositories/patient-360.repository.js';
import { billingRepository } from '../repositories/billing.repository.js';
import { settingsRepository } from '../repositories/settings.repository.js';
import { createDocumentLink, readDocumentToken, type SharedDocumentKind } from '../utils/document-link.js';
import { HttpError } from '../utils/http-error.js';
import { accessService } from './access.service.js';
import { auditService, type AuditContext } from './audit.service.js';
import { billingService } from './billing.service.js';
import { patient360Service } from './patient-360.service.js';

type Actor = AuditContext & { id: string; role: Role };
export type ShareChannel = 'WHATSAPP' | 'EMAIL';

const entities = { bill: 'Invoice', prescription: 'Prescription' } as const;

/** Only finished documents go to patients, and a link stops working once its document is cancelled or deleted. */
async function requireShareable(kind: SharedDocumentKind, id: string) {
  const document = kind === 'bill' ? await billingRepository.findInvoice(id) : await patient360Repository.getPrescriptionDocument(id);
  const patient = document ? await patient360Repository.findPatientAccess(document.patientId) : null;
  if (!document || !patient) throw new HttpError(404, 'This document is no longer available');
  if (document.status === 'DRAFT') throw new HttpError(409, kind === 'bill' ? 'Issue this bill before sending it' : 'Sign this prescription before sending it');
  if (document.status === 'CANCELLED') throw new HttpError(409, 'This document has been cancelled');
  return patient;
}

export const documentShareService = {
  async share(kind: SharedDocumentKind, id: string, channel: ShareChannel, actor: Actor) {
    const patient = await requireShareable(kind, id);
    await accessService.assertBranchAccess(actor.id, actor.role, patient.branchId);
    const { url, expiresAt } = createDocumentLink(kind, id);
    const { userId, ipAddress, device, correlationId } = actor;
    await auditService.record({ userId, branchId: patient.branchId, ipAddress, device, correlationId }, {
      action: 'DOCUMENT_LINK_CREATED', entity: entities[kind], entityId: id, newValue: { channel, expiresAt },
    });
    return { url, expiresAt, clinicName: (await settingsRepository.getOrCreate()).clinicName };
  },

  async open(token: string, context: AuditContext) {
    const link = readDocumentToken(token);
    if (!link) throw new HttpError(404, 'This link is not valid. Please ask the clinic for a new link.');
    if (link.expired) throw new HttpError(410, 'This link has expired. Please ask the clinic for a new link.');
    const patient = await requireShareable(link.kind, link.id);
    const pdf = link.kind === 'bill' ? await billingService.renderPatientInvoice(link.id) : await patient360Service.renderPatientPrescription(link.id);
    await auditService.record({ ...context, branchId: patient.branchId }, { action: 'DOCUMENT_LINK_OPENED', entity: entities[link.kind], entityId: link.id });
    return { pdf, filename: `${link.kind}.pdf` };
  },
};
