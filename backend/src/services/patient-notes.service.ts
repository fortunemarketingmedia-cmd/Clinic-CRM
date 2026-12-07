import { prisma, type DbTransaction } from '../config/db.js';
import type { Role } from '@prisma/client';
import { HttpError } from '../utils/http-error.js';
import { accessService } from './access.service.js';
import type { AuditContext } from './audit.service.js';

type Actor = AuditContext & { userId: string; role: Role };
const include = { author: { select: { id: true, name: true } } };

async function requirePatient(db: DbTransaction, patientId: string, actor: Actor) {
  if (actor.role !== 'ADMIN' && actor.role !== 'RECEPTIONIST') throw new HttpError(403, 'Patient notes are restricted to clinic staff');
  const patient = await db.patient.findUnique({ where: { id: patientId }, select: { branchId: true } });
  if (!patient) throw new HttpError(404, 'Patient not found');
  await accessService.assertBranchAccess(actor.userId, actor.role, patient.branchId);
  return patient;
}

export const patientNotesService = {
  async list(patientId: string, actor: Actor) {
    await requirePatient(prisma, patientId, actor);
    return prisma.patientNote.findMany({ where: { patientId }, include, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  },

  save(patientId: string, content: string, actor: Actor, noteId?: string) {
    return prisma.$transaction(async (tx) => {
      const { branchId } = await requirePatient(tx, patientId, actor);
      let previous;
      if (noteId) {
        await tx.$executeRaw`SELECT id FROM "PatientNote" WHERE id = ${noteId} AND "patientId" = ${patientId} FOR UPDATE`;
        previous = await tx.patientNote.findFirst({ where: { id: noteId, patientId }, include });
        if (!previous) throw new HttpError(404, 'Patient note not found');
        if (actor.role !== 'ADMIN' && previous.authorId !== actor.userId) throw new HttpError(403, 'You can only edit notes you wrote');
        if (previous.content === content) return previous;
      }
      const note = previous
        ? await tx.patientNote.update({ where: { id: previous.id }, data: { content }, include })
        : await tx.patientNote.create({ data: { patientId, content, authorId: actor.userId }, include });
      const { userId, ipAddress, device, correlationId } = actor;
      await tx.auditLog.create({ data: {
        userId, ipAddress, device, correlationId, branchId, entity: 'PatientNote', entityId: note.id,
        action: previous ? 'PATIENT_NOTE_UPDATED' : 'PATIENT_NOTE_CREATED',
        previousValue: previous ? { patientId, content: previous.content } : undefined,
        newValue: { patientId, content },
      } });
      return note;
    });
  },
};
