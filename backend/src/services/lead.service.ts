import type { LeadPriority, LeadStatus, Prisma, Role } from '@prisma/client';
import type { EnquirySource } from '@prisma/client';
import { Role as RoleEnum } from '@prisma/client';
import { branchRepository } from '../repositories/branch.repository.js';
import { leadRepository } from '../repositories/lead.repository.js';
import { timelineRepository } from '../repositories/timeline.repository.js';
import { HttpError } from '../utils/http-error.js';
import { personService } from './person.service.js';
import { auditService, type AuditContext } from './audit.service.js';
import { validateLeadTransition } from './lead-stage-policy.js';
import { leadScoringService } from './lead-scoring.service.js';
import { accessService } from './access.service.js';
import { automationService } from './automation.service.js';
import { integrationService } from './integration.service.js';
import { followUpRepository } from '../repositories/follow-up.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { prisma, type DbTransaction } from '../config/db.js';
import { isSameName, normalizeMobile } from '../utils/identity.js';
import { parseLeadImport } from '../utils/lead-import.js';
import type { z } from 'zod';
import type { createLeadSchema } from '../validations/lead.validation.js';

type LeadInput = Omit<z.output<typeof createLeadSchema>, 'priority'> & { priority?: LeadPriority; createdById: string; role?: Role };


const globalRoles: Role[] = [RoleEnum.ADMIN, RoleEnum.RECEPTIONIST];

function requireBranchForReceptionist(role: Role, branchId?: string) {
  if (!globalRoles.includes(role) && !branchId) {
    throw new HttpError(400, 'Branch-scoped requests must include a branchId');
  }
}

async function ensureBranchExists(branchId?: string) {
  if (!branchId) {
    return;
  }

  const branch = await branchRepository.exists(branchId);

  if (!branch) {
    throw new HttpError(404, 'Branch not found');
  }
}

async function createLeadFollowUp(
  lead: {
    id: string;
    personId: string | null;
    branchId: string;
    ownerId: string | null;
    patient?: { id: string } | null;
    priority: LeadPriority;
  },
  dueAt: Date,
  createdById: string,
  notes?: string,
) {
  if (!lead.personId) return;
  const reminderAt = new Date(Math.max(Date.now(), dueAt.getTime() - 15 * 60_000));
  await followUpRepository.schedule({
    personId: lead.personId,
    leadId: lead.id,
    patientId: lead.patient?.id,
    assignedUserId: lead.ownerId ?? createdById,
    branchId: lead.branchId,
    activityType: 'Lead follow-up',
    channel: 'CALL',
    direction: 'OUTBOUND',
    dueAt,
    reminderAt,
    notes,
    priority: lead.priority,
    source: 'LEAD_NEXT_FOLLOW_UP',
    createdById,
  });
}

async function persistLead(input: LeadInput, audit?: AuditContext, db: DbTransaction = prisma) {
  const leadInput = { ...input };
  delete leadInput.role;
  const person = await personService.findOrCreate({
    fullName: input.name,
    primaryMobile: input.mobile,
    email: input.email,
    address: input.address,
    preferredBranchId: input.branchId,
  }, db);
  const lead = await leadRepository.create({
    ...leadInput,
    qrToken: leadRepository.createQrToken(),
    personId: person.id,
    ownerId: input.ownerId ?? input.createdById,
    nextAction: input.nextAction ?? 'Initial contact',
    nextActionDueAt: input.nextActionDueAt ?? input.nextFollowupAt ?? new Date(),
  }, db);
  await timelineRepository.create({
    leadId: lead.id,
    type: 'LEAD_CREATED',
    title: 'Lead created',
    description: `${lead.source.replace('_', ' ')} enquiry added`,
    createdById: input.createdById,
    personId: person.id,
  }, db);
  if (audit)
    await auditService.record(
      { ...audit, branchId: input.branchId },
      { action: 'LEAD_CREATED', entity: 'Lead', entityId: lead.id },
      db,
    );
  return lead;
}

export const leadService = {
  async createWebsiteLead(input: {
    name: string;
    mobile: string;
    email?: string;
    branchId?: string;
    branchName?: string;
    interestedTreatment?: string;
    preferredDate?: string;
    message?: string;
    formName?: string;
    pageUrl?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    privacyConsent: true;
    consentAt: string;
  }) {
    const requestedBranch = input.branchName
      ? await branchRepository.findByName(input.branchName)
      : undefined;
    if (input.branchName && !requestedBranch) {
      throw new HttpError(400, 'Requested clinic branch was not found');
    }
    const branchId = input.branchId ?? requestedBranch?.id ?? (await branchRepository.first())?.id;
    if (!branchId) throw new HttpError(409, 'No clinic branch is configured for website leads');

    const owner = await userRepository.firstActiveAdmin();
    if (!owner) throw new HttpError(409, 'No active Dr. Revive account is available for website leads');

    const tracking = [
      input.formName ? `Form: ${input.formName}` : undefined,
      input.preferredDate ? `Preferred date: ${input.preferredDate}` : undefined,
      input.pageUrl ? `Page: ${input.pageUrl}` : undefined,
      input.utmSource ? `UTM source: ${input.utmSource}` : undefined,
      input.utmMedium ? `UTM medium: ${input.utmMedium}` : undefined,
      input.utmCampaign ? `UTM campaign: ${input.utmCampaign}` : undefined,
      `Privacy notice accepted: ${input.consentAt}`,
      input.message ? `Message: ${input.message}` : undefined,
    ].filter(Boolean).join('\n');

    return this.createLead({
      name: input.name,
      mobile: input.mobile,
      email: input.email,
      source: 'WEBSITE',
      branchId,
      interestedTreatment: input.interestedTreatment,
      followupNotes: tracking || undefined,
      createdById: owner.id,
      ownerId: owner.id,
      appointmentType: 'CLINIC_VISIT',
      nextAction: 'Contact website enquiry',
      nextActionDueAt: new Date(),
    });
  },

  async listLeads(filters: {
    branchId?: string;
    status?: LeadStatus;
    source?: EnquirySource;
    search?: string;
    createdFrom?: Date;
    createdTo?: Date;
    includeClosed?: boolean;
    view?: 'ACTIVE' | 'ARCHIVED' | 'MANUAL';
    archiveOutcome?: 'WON' | 'LOST';
    ownerId?: string;
    interestedTreatment?: string;
    lostReason?: string;
    closedFrom?: Date;
    closedTo?: Date;
    role: Role;
    userId: string;
    page: number;
    pageSize: number;
  }) {
    requireBranchForReceptionist(filters.role, filters.branchId);
    await ensureBranchExists(filters.branchId);
    await accessService.assertBranchAccess(filters.userId, filters.role, filters.branchId);
    return leadRepository.list(filters);
  },

  async getLead(id: string, access?: { id: string; role: Role }) {
    const lead = await leadRepository.findById(id);

    if (!lead) {
      throw new HttpError(404, 'Lead not found');
    }
    if (access) await accessService.assertBranchAccess(access.id, access.role, lead.branchId);
    if (access?.role === 'RECEPTIONIST' && lead.person?.patient && lead.person.patient.branchId !== lead.branchId) {
      return { ...lead, person: { ...lead.person, patient: null } };
    }

    return lead;
  },

  async getLeadTimeline(id: string) {
    await this.getLead(id);
    return timelineRepository.listForLead(id);
  },

  async findDuplicates(input: { mobile?: string; email?: string; branchId?: string }) {
    return leadRepository.findDuplicates(input);
  },

  async createLead(input: LeadInput, audit?: AuditContext) {
    await ensureBranchExists(input.branchId);
    if (input.role)
      await accessService.assertBranchAccess(input.createdById, input.role, input.branchId);
    const lead = await persistLead(input, audit);
    await leadScoringService.recalculate(lead.id);
    if (input.nextFollowupAt) {
      await createLeadFollowUp(lead, input.nextFollowupAt, input.createdById, input.followupNotes);
    }
    await automationService.trigger('LEAD_CREATED', {
      branchId: lead.branchId,
      leadId: lead.id,
      referenceType: 'Lead',
      referenceId: lead.id,
      payload: { lead },
      actorId: input.createdById,
    });
    await integrationService.trackFunnelEvent('LEAD_CREATED', lead.id, lead.id);
    return lead;
  },

  async importLeads(file: Express.Multer.File, branchId: string, actor: { id: string; role: Role }, audit: AuditContext) {
    await accessService.assertBranchAccess(actor.id, actor.role, branchId);
    await ensureBranchExists(branchId);
    const rows = await parseLeadImport(file, branchId);
    const issues: Array<{ row: number; status: 'duplicate' | 'invalid' | 'failed'; message: string }> = [];
    let imported = 0;

    for (const row of rows) {
      if ('message' in row) {
        issues.push({ row: row.row, status: 'invalid', message: row.message });
        continue;
      }

      const input = row.lead;
      try {
        const leadId = await prisma.$transaction(async (db) => {
          // Take a transaction lock so parallel imports for this branch check and insert rows in order.
          await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lead-import:${branchId}`}, 0))`;
          const contacts = [
            { mobile: input.mobile },
            { person: { normalizedMobile: normalizeMobile(input.mobile) } },
            ...(input.email ? [{ email: { equals: input.email, mode: 'insensitive' as const } }] : []),
          ];
          const where = { branchId, OR: contacts } satisfies Prisma.LeadWhereInput & Prisma.PatientWhereInput;
          const [existingLeads, existingPatients] = await Promise.all([
            db.lead.findMany({ where, select: { name: true } }),
            db.patient.findMany({ where, select: { fullName: true } }),
          ]);
          // Family members can share a contact, so only a repeated name is a duplicate row.
          if ([...existingLeads.map((lead) => lead.name), ...existingPatients.map((patient) => patient.fullName)].some((name) => isSameName(name, input.name))) return null;
          return (await persistLead({ ...input, createdById: actor.id }, audit, db)).id;
        });
        if (!leadId) {
          issues.push({ row: row.row, status: 'duplicate', message: 'This name already exists in this branch with the same mobile or email.' });
          continue;
        }
        imported += 1;
        await leadScoringService.recalculate(leadId).catch(() => {
          console.error(JSON.stringify({ message: 'Imported lead score could not be calculated', correlationId: audit.correlationId, leadId }));
        });
      } catch (error) {
        console.error(JSON.stringify({ message: 'Lead import row failed', correlationId: audit.correlationId, row: row.row, errorType: error instanceof Error ? error.name : 'UnknownError' }));
        issues.push({ row: row.row, status: 'failed', message: 'This row could not be saved. Try importing it again.' });
      }
    }
    return { received: rows.length, imported, issues };
  },

  async updateLead(
    id: string,
    input: Partial<{
      name: string;
      mobile: string;
      email: string;
      address: string;
      source: EnquirySource;
      priority: LeadPriority;
      nextFollowupAt: Date;
      lastContactedAt: Date;
      followupNotes: string;
      interestedTreatment: string;
      branchId: string;
      appointmentType: 'CLINIC_VISIT' | 'VIDEO_CONSULTATION';
      appointmentAt: Date;
      status: LeadStatus;
      ownerId: string;
      nextAction: string;
      nextActionDueAt: Date;
      qualificationStatus: string;
      qualificationNotes: string;
      leadScore: number;
      lostReason: string;
      lostNotes: string;
      disqualificationReason: string;
    }>,
    audit?: AuditContext,
  ) {
    const lead = await this.getLead(id);
    await ensureBranchExists(input.branchId);

    validateLeadTransition(
      {
        status: lead.status,
        ownerId: lead.ownerId,
        nextAction: lead.nextAction,
        nextActionDueAt: lead.nextActionDueAt,
        appointmentCount: lead.appointments.length,
      },
      input,
    );

    const updated = await leadRepository.update(id, input);

    if (input.status && ['CONVERTED', 'LOST', 'DISQUALIFIED'].includes(input.status)) {
      await followUpRepository.closeOpenLeadFollowUps(id, `Lead closed as ${input.status.replaceAll('_', ' ').toLowerCase()}`);
    }

    if (input.status && input.status !== lead.status) {
      await timelineRepository.create({
        personId: updated.personId ?? undefined,
        leadId: id,
        patientId: updated.patient?.id,
        type: 'LEAD_STATUS_CHANGED',
        title: `Lead marked ${input.status.replace('_', ' ').toLowerCase()}`,
        description: `Previous status: ${lead.status.replace('_', ' ').toLowerCase()}`,
      });
    }

    if (audit)
      await auditService.record(
        { ...audit, branchId: updated.branchId },
        {
          action:
            input.status && input.status !== lead.status ? 'LEAD_STAGE_CHANGED' : 'LEAD_UPDATED',
          entity: 'Lead',
          entityId: id,
          previousValue: { status: lead.status },
          newValue: { status: updated.status },
        },
      );
    await leadScoringService.recalculate(id);

    if (input.ownerId && input.ownerId !== lead.ownerId)
      await automationService.trigger('LEAD_ASSIGNED', {
        branchId: updated.branchId,
        leadId: id,
        referenceType: 'Lead',
        referenceId: id,
        payload: { lead: updated, previousOwnerId: lead.ownerId },
        actorId: audit?.userId,
      });
    if (input.status && input.status !== lead.status)
      await automationService.trigger('LEAD_STAGE_CHANGED', {
        branchId: updated.branchId,
        leadId: id,
        referenceType: 'Lead',
        referenceId: id,
        payload: { lead: updated, previousStatus: lead.status, status: updated.status },
        actorId: audit?.userId,
      });
    if (input.lastContactedAt)
      await integrationService.trackFunnelEvent(
        'LEAD_CONTACTED',
        id,
        `${id}:${input.lastContactedAt.toISOString()}`,
      );
    if (input.status === 'QUALIFIED')
      await integrationService.trackFunnelEvent('QUALIFIED_LEAD', id, id);
    if (input.status === 'CONVERTED')
      await integrationService.trackFunnelEvent('LEAD_CONVERTED', id, id);

    if (input.lastContactedAt) {
      await timelineRepository.create({
        leadId: id,
        patientId: updated.patient?.id,
        type: 'CONTACT_LOGGED',
        title: 'Receptionist called',
        description: input.followupNotes ?? 'Lead contact was updated',
      });
    }

    // Editing a lead resubmits its existing follow-up date, so only act when the date actually moved (to the minute).
    const followUpMoved = input.nextFollowupAt
      && Math.floor(input.nextFollowupAt.getTime() / 60_000) !== Math.floor((lead.nextFollowupAt?.getTime() ?? 0) / 60_000);
    if (input.nextFollowupAt && followUpMoved) {
      // Reschedule the lead's open follow-up instead of piling up a duplicate reminder.
      const rescheduled = await followUpRepository.rescheduleOpenLeadFollowUp(id, input.nextFollowupAt, input.followupNotes);
      if (!rescheduled && audit?.userId) {
        await createLeadFollowUp(updated, input.nextFollowupAt, audit.userId, input.followupNotes);
      }
      await timelineRepository.create({
        leadId: id,
        patientId: updated.patient?.id,
        type: 'FOLLOW_UP_SCHEDULED',
        title: 'Follow-up scheduled',
        description: input.followupNotes,
      });
    }

    return updated;
  },
};
