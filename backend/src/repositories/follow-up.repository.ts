import type { ActivityChannel, ActivityDirection, LeadStatus, WorkPriority, WorkStatus } from '@prisma/client';
import { prisma, type DbTransaction } from '../config/db.js';

const clientPipelineLeadStatuses: LeadStatus[] = ['APPOINTMENT_BOOKED', 'BOOKED', 'CONFIRMED', 'ARRIVED', 'CONVERTED'];

const openStatuses: WorkStatus[] = ['OPEN', 'IN_PROGRESS', 'OVERDUE'];
// A lead has one next follow-up date, so these all describe the same open reminder.
const leadNextFollowUpSources = ['LEAD_NEXT_FOLLOW_UP', 'SALES_PIPELINE', 'FOLLOW_UP_NEXT_ACTION'];
const followUpInclude = { person: true, lead: true, patient: true, assignedUser: { select: { id: true, name: true } }, branch: true } as const;

type FollowUpCreate = {
  personId: string; leadId?: string; patientId?: string; assignedUserId: string; branchId: string;
  activityType: string; channel: ActivityChannel; direction: ActivityDirection; dueAt: Date; notes?: string;
  reminderAt?: Date; priority: WorkPriority; source?: string; relatedAppointmentId?: string; createdById: string;
};

export const followUpRepository = {
  findAssignableUser(userId: string, branchId: string) {
    return prisma.user.findFirst({
      where: {
        id: userId,
        status: 'ACTIVE',
        role: { in: ['ADMIN', 'RECEPTIONIST'] },
        branchAccess: { some: { branchId } },
      },
      select: { id: true },
    });
  },
  updateLeadNextAction(leadId: string, nextAction: string, dueAt: Date) {
    return prisma.lead.update({
      where: { id: leadId },
      data: { nextAction, nextActionDueAt: dueAt, nextFollowupAt: dueAt },
    });
  },
  list(filters: { branchId?: string; assignedUserId?: string; status?: WorkStatus; dueFrom?: Date; dueTo?: Date; scope?: 'ACTIVE_LEADS' | 'ALL'; patientId?: string }) {
    return prisma.followUp.findMany({
      where: { branchId: filters.branchId, assignedUserId: filters.assignedUserId, status: filters.status, patientId: filters.patientId,
        OR: filters.scope === 'ALL' ? undefined : [{ leadId: null }, { lead: { status: { notIn: clientPipelineLeadStatuses } } }],
        dueAt: filters.dueFrom || filters.dueTo ? { gte: filters.dueFrom, lte: filters.dueTo } : undefined },
      include: { person: true, lead: true, patient: true, assignedUser: { select: { id: true, name: true } }, branch: true },
      orderBy: { dueAt: 'asc' },
    });
  },
  closeOpenLeadFollowUps(leadId: string, outcome: string) {
    return prisma.followUp.updateMany({
      where: { leadId, status: { in: ['OPEN', 'IN_PROGRESS', 'OVERDUE'] } },
      data: { status: 'COMPLETED', completedAt: new Date(), outcome },
    });
  },
  async rescheduleOpenLeadFollowUp(leadId: string, dueAt: Date, notes?: string) {
    const open = await prisma.followUp.findFirst({
      where: { leadId, source: { in: leadNextFollowUpSources }, status: { in: openStatuses } },
      orderBy: { dueAt: 'desc' },
      select: { id: true },
    });
    if (!open) return null;
    return prisma.followUp.update({
      where: { id: open.id },
      data: { dueAt, reminderAt: new Date(Math.max(Date.now(), dueAt.getTime() - 15 * 60_000)), status: 'OPEN', ...(notes ? { notes } : {}) },
    });
  },
  findPatient(id: string) { return prisma.patient.findUnique({ where: { id }, select: { id: true, branchId: true, personId: true, leadId: true, fullName: true, mobile: true, email: true } }); },
  findOpenByPatientSource(patientId: string, source: string, db: DbTransaction = prisma) {
    return db.followUp.findFirst({ where: { patientId, source, status: { in: ['OPEN', 'IN_PROGRESS', 'OVERDUE'] }, deletedAt: null }, orderBy: { dueAt: 'desc' } });
  },
  rescheduleOpenPatientFollowUp(id: string, dueAt: Date, notes?: string, db: DbTransaction = prisma) {
    return db.followUp.update({ where: { id }, data: { dueAt, reminderAt: new Date(Math.max(Date.now(), dueAt.getTime() - 24 * 60 * 60_000)), status: 'OPEN', ...(notes ? { notes } : {}) } });
  },
  findById(id: string) { return prisma.followUp.findUnique({ where: { id }, include: { lead: true, person: true } }); },
  create(data: FollowUpCreate, db: DbTransaction = prisma) {
    return db.followUp.create({ data, include: followUpInclude });
  },
  /**
   * Saves a follow-up once, however many times the same request arrives. The lock makes simultaneous clicks wait
   * for each other, so the later ones find the first record. A lead's open reminder is moved instead of repeated.
   */
  schedule(data: FollowUpCreate) {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`follow-up:${data.personId}`}))`;
      const minute = Math.floor(data.dueAt.getTime() / 60_000) * 60_000;
      const same = await tx.followUp.findFirst({
        where: {
          branchId: data.branchId, personId: data.personId, leadId: data.leadId ?? null, patientId: data.patientId ?? null,
          activityType: data.activityType, assignedUserId: data.assignedUserId, status: { in: openStatuses },
          dueAt: { gte: new Date(minute), lt: new Date(minute + 60_000) },
        },
        select: { id: true },
      });
      if (same) {
        // Keep anything the person corrected before saving again.
        const { channel, notes, priority, reminderAt } = data;
        return { record: await tx.followUp.update({ where: { id: same.id }, data: { channel, notes, priority, reminderAt }, include: followUpInclude }), changed: false };
      }
      if (data.leadId && data.source && leadNextFollowUpSources.includes(data.source)) {
        const open = await tx.followUp.findFirst({
          where: { leadId: data.leadId, source: { in: leadNextFollowUpSources }, status: { in: openStatuses } },
          orderBy: { dueAt: 'desc' }, select: { id: true },
        });
        if (open) {
          const { activityType, assignedUserId, channel, direction, dueAt, notes, priority, reminderAt } = data;
          const record = await tx.followUp.update({ where: { id: open.id }, data: { activityType, assignedUserId, channel, direction, dueAt, notes, priority, reminderAt, status: 'OPEN' }, include: followUpInclude });
          return { record, changed: true };
        }
      }
      return { record: await tx.followUp.create({ data, include: followUpInclude }), changed: true };
    });
  },
  update(id: string, data: { activityType?: string; channel?: ActivityChannel; dueAt?: Date; reminderAt?: Date; notes?: string; priority?: WorkPriority; assignedUserId?: string; status?: WorkStatus }) {
    return prisma.followUp.update({ where: { id }, data, include: { person: true, lead: true, patient: true, assignedUser: { select: { id: true, name: true } }, branch: true } });
  },
  /** Closes a follow-up and creates its next one together. Only the first of several clicks does anything. */
  complete(id: string, data: { outcome: string; notes?: string; nextAction?: string; nextFollowUpAt?: Date; completedById: string }, next?: FollowUpCreate) {
    return prisma.$transaction(async (tx) => {
      const closed = await tx.followUp.updateMany({ where: { id, status: { not: 'COMPLETED' } }, data: { ...data, status: 'COMPLETED', completedAt: new Date() } });
      if (closed.count && next) await tx.followUp.create({ data: next });
      const record = await tx.followUp.findUniqueOrThrow({ where: { id }, include: { lead: true, person: true } });
      return { record, changed: closed.count > 0 };
    });
  },
};
