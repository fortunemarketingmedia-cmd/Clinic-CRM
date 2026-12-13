import type { ActivityChannel, ActivityDirection, LeadStatus, WorkPriority, WorkStatus } from '@prisma/client';
import { prisma, type DbTransaction } from '../config/db.js';

const clientPipelineLeadStatuses: LeadStatus[] = ['APPOINTMENT_BOOKED', 'BOOKED', 'CONFIRMED', 'ARRIVED', 'CONVERTED'];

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
      where: { leadId, source: 'LEAD_NEXT_FOLLOW_UP', status: { in: ['OPEN', 'IN_PROGRESS', 'OVERDUE'] } },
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
  create(data: { personId: string; leadId?: string; patientId?: string; assignedUserId: string; branchId: string;
    activityType: string; channel: ActivityChannel; direction: ActivityDirection; dueAt: Date; notes?: string;
    reminderAt?: Date; priority: WorkPriority; source?: string; relatedAppointmentId?: string; createdById: string }, db: DbTransaction = prisma) {
    return db.followUp.create({ data, include: { person: true, lead: true, patient: true, assignedUser: { select: { id: true, name: true } }, branch: true } });
  },
  update(id: string, data: { activityType?: string; channel?: ActivityChannel; dueAt?: Date; reminderAt?: Date; notes?: string; priority?: WorkPriority; assignedUserId?: string; status?: WorkStatus }) {
    return prisma.followUp.update({ where: { id }, data, include: { person: true, lead: true, patient: true, assignedUser: { select: { id: true, name: true } }, branch: true } });
  },
  complete(id: string, data: { outcome: string; notes?: string; nextAction?: string; nextFollowUpAt?: Date; completedById: string }) {
    return prisma.followUp.update({ where: { id }, data: { ...data, status: 'COMPLETED', completedAt: new Date() }, include: { lead: true, person: true } });
  },
};
