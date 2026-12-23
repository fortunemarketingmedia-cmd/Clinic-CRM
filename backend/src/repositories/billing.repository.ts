import { HttpError } from '../utils/http-error.js';
import crypto from 'node:crypto';
import type { CashClosingStatus, CreditNoteStatus, EstimateStatus, InvoiceStatus, PackageLedgerAction, PatientPackageStatus, PaymentMode, Prisma, RefundStatus } from '@prisma/client';
import { prisma, type DbTransaction } from '../config/db.js';
import { invoiceSettlement } from '../services/billing-policy.js';

const invoiceInclude = { patient: true, branch: true, items: { include: { service: { select: { resourceType: true } } }, orderBy: { sortOrder: 'asc' as const } }, payments: { where: { deletedAt: null }, orderBy: { paidAt: 'desc' as const } }, paymentAllocations: { include: { payment: { select: { status: true, mode: true, paymentNo: true, paidAt: true } } } }, refunds: true, creditNotes: true, discountApproval: true, createdBy: { select: { id: true, name: true } }, collectionOwner: { select: { id: true, name: true } } };
const estimateInclude = { patient: true, branch: true, items: { orderBy: { sortOrder: 'asc' as const } }, invoice: { select: { id: true, invoiceNo: true } }, createdBy: { select: { id: true, name: true } } };
const packageInclude = { patient: true, branch: true, packageMaster: true, ledgerEntries: { orderBy: { effectiveAt: 'desc' as const } } };

export const billingRepository = {
  listBillingTreatments() {
    return prisma.billingTreatment.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  },
  saveBillingTreatment(name: string) {
    const nameKey = name.toLowerCase();
    return prisma.billingTreatment.upsert({
      where: { nameKey },
      create: { name, nameKey },
      update: { nameKey },
      select: { id: true, name: true },
    });
  },
  findInvoiceByRequest(idempotencyKey: string) { return prisma.invoice.findUnique({ where: { idempotencyKey }, include: invoiceInclude }); },
  findPaymentByRequest(idempotencyKey: string) { return prisma.payment.findUnique({ where: { idempotencyKey }, include: { allocations: true } }); },
  nextNumber(prefix: string) { return `${prefix}-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`; },
  async nextInvoiceNumber(configuredPrefix: string) {
    const prefix = configuredPrefix.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,4}$/.test(prefix)) throw new HttpError(400, 'Bill number prefix must contain 1 to 4 letters or digits');
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: 'numeric' }).formatToParts(new Date());
    const year = Number(parts.find((part) => part.type === 'year')?.value);
    const month = Number(parts.find((part) => part.type === 'month')?.value);
    const financialYear = month >= 4 ? year : year - 1;
    const [counter] = await prisma.$queryRaw<{ lastValue: number }[]>`
      INSERT INTO "InvoiceNumberCounter" ("prefix", "financialYear", "lastValue") VALUES (${prefix}, ${financialYear}, 1)
      ON CONFLICT ("prefix", "financialYear") DO UPDATE SET "lastValue" = "InvoiceNumberCounter"."lastValue" + 1
      RETURNING "lastValue"
    `;
    if (counter.lastValue > 999999) throw new HttpError(409, 'Bill number series is full for this financial year');
    return `${prefix}/${String(financialYear).slice(-2)}${String(financialYear + 1).slice(-2)}/${String(counter.lastValue).padStart(6, '0')}`;
  },
  findPatient(id: string) { return prisma.patient.findUnique({ where: { id }, select: { id: true, branchId: true, fullName: true, mobile: true, address: true, patientNo: true, leadId: true, personId: true } }); },
  findBranch(id: string) { return prisma.branch.findUnique({ where: { id }, select: { name: true, address: true, phone: true } }); },

  listEstimates(filters: { branchId?: string; patientId?: string; status?: EstimateStatus }) { return prisma.estimate.findMany({ where: filters, include: estimateInclude, orderBy: { estimateDate: 'desc' } }); },
  findEstimate(id: string) { return prisma.estimate.findUnique({ where: { id }, include: estimateInclude }); },
  createEstimate(data: Prisma.EstimateUncheckedCreateInput, items: Prisma.EstimateItemUncheckedCreateWithoutEstimateInput[]) { return prisma.estimate.create({ data: { ...data, items: { create: items } }, include: estimateInclude }); },
  updateEstimateStatus(id: string, status: EstimateStatus) { return prisma.estimate.update({ where: { id }, data: { status }, include: estimateInclude }); },

  listInvoices(filters: { branchId?: string; patientId?: string; status?: InvoiceStatus }) { return prisma.invoice.findMany({ where: filters, include: invoiceInclude, orderBy: { invoiceDate: 'desc' } }); },
  findInvoice(id: string) { return prisma.invoice.findUnique({ where: { id }, include: invoiceInclude }); },
  async createInvoice(data: Prisma.InvoiceUncheckedCreateInput, items: Prisma.InvoiceItemUncheckedCreateWithoutInvoiceInput[], approval?: Omit<Prisma.DiscountApprovalUncheckedCreateWithoutInvoiceInput, 'invoiceId'>) {
    return prisma.$transaction(async (tx) => {
      if (data.idempotencyKey) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice-request:${data.idempotencyKey}`}))`;
        const previous = await tx.invoice.findUnique({ where: { idempotencyKey: data.idempotencyKey }, include: invoiceInclude });
        if (previous) { if (previous.idempotencyHash !== data.idempotencyHash) throw new HttpError(409, 'Idempotency key was already used for a different request'); return { record: previous, created: false }; }
      }
      const record = await tx.invoice.create({ data: { ...data, items: { create: items }, discountApproval: approval ? { create: approval } : undefined }, include: invoiceInclude });
      return { record, created: true };
    });
  },
  convertEstimate(estimateId: string, data: Prisma.InvoiceUncheckedCreateInput, items: Prisma.InvoiceItemUncheckedCreateWithoutInvoiceInput[], approval?: Omit<Prisma.DiscountApprovalUncheckedCreateWithoutInvoiceInput, 'invoiceId'>) { return prisma.$transaction(async (tx) => { const invoice = await tx.invoice.create({ data: { ...data, estimateId, items: { create: items }, discountApproval: approval ? { create: approval } : undefined }, include: invoiceInclude }); await tx.estimate.update({ where: { id: estimateId }, data: { status: 'CONVERTED' } }); return invoice; }); },
  updateInvoice(id: string, data: Prisma.InvoiceUncheckedUpdateInput) { return prisma.invoice.update({ where: { id }, data, include: invoiceInclude }); },
  markOverdue(branchId?: string) { return prisma.invoice.updateMany({ where: { branchId, status: 'ISSUED', outstandingAmount: { gt: 0 }, dueDate: { lt: new Date() } }, data: { status: 'OVERDUE' } }); },
  listOutstanding(branchId?: string) { return prisma.invoice.findMany({ where: { branchId, status: { in: ['ISSUED', 'PARTIAL', 'OVERDUE'] }, outstandingAmount: { gt: 0 } }, include: invoiceInclude, orderBy: [{ dueDate: 'asc' }, { invoiceDate: 'asc' }] }); },

  listPayments(filters: { branchId?: string; patientId?: string; invoiceId?: string }) { return prisma.payment.findMany({ where: { branchId: filters.branchId, patientId: filters.patientId, OR: filters.invoiceId ? [{ invoiceId: filters.invoiceId }, { allocations: { some: { invoiceId: filters.invoiceId } } }] : undefined }, include: { patient: true, branch: true, allocations: { include: { invoice: { select: { id: true, invoiceNo: true } } } }, collectedBy: { select: { id: true, name: true } }, reversedBy: { select: { id: true, name: true } }, refunds: true }, orderBy: { paidAt: 'desc' } }); },
  findPayment(id: string) { return prisma.payment.findUnique({ where: { id }, include: { allocations: true, refunds: true, patient: true, branch: true } }); },
  async createPayment(data: Prisma.PaymentUncheckedCreateInput, allocations: Array<{ invoiceId: string; amount: number }>) { return prisma.$transaction(async (tx) => {
    if (data.idempotencyKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payment-request:${data.idempotencyKey}`}))`;
      const previous = await tx.payment.findUnique({ where: { idempotencyKey: data.idempotencyKey }, include: { allocations: true } });
      if (previous) { if (previous.idempotencyHash !== data.idempotencyHash) throw new HttpError(409, 'Idempotency key was already used for a different request'); return { record: previous, created: false }; }
    } for (const item of [...allocations].sort((a, b) => a.invoiceId.localeCompare(b.invoiceId))) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${item.invoiceId}`}))`;
      const current = await tx.invoice.findUniqueOrThrow({ where: { id: item.invoiceId } });
      if (current.patientId !== data.patientId || current.branchId !== data.branchId || !['ISSUED', 'PARTIAL', 'OVERDUE'].includes(current.status) || item.amount <= 0 || item.amount > Number(current.outstandingAmount)) throw new HttpError(409, 'Invoice allocation is no longer available');
    }
    const payment = await tx.payment.create({ data: { ...data, invoiceId: allocations[0]?.invoiceId, allocatedAmount: allocations.reduce((sum, item) => sum + item.amount, 0), allocations: { create: allocations } }, include: { allocations: true } }); for (const allocation of allocations) await recalculateInvoice(tx, allocation.invoiceId); return { record: payment, created: true }; }, { isolationLevel: 'ReadCommitted' }); },
  async allocatePayment(paymentId: string, invoiceId: string, amount: number) { return prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payment:${paymentId}`}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${invoiceId}`}))`;
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { allocations: true } });
    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    if (payment.status !== 'COMPLETED' || invoice.patientId !== payment.patientId || invoice.branchId !== payment.branchId || !['ISSUED', 'PARTIAL', 'OVERDUE'].includes(invoice.status) || amount <= 0 || amount > Number(payment.amount) - Number(payment.allocatedAmount) || amount > Number(invoice.outstandingAmount)) throw new HttpError(409, 'Payment or invoice balance has changed');
    const allocation = await tx.paymentAllocation.upsert({ where: { paymentId_invoiceId: { paymentId, invoiceId } }, create: { paymentId, invoiceId, amount }, update: { amount: { increment: amount } } }); await tx.payment.update({ where: { id: paymentId, deletedAt: null }, data: { allocatedAmount: { increment: amount }, invoiceId: payment.invoiceId ?? invoiceId } }); await recalculateInvoice(tx, invoiceId); return allocation; }, { isolationLevel: 'ReadCommitted' }); },
  async reversePayment(id: string, reversedById: string, reason: string) { return prisma.$transaction(async (tx) => { const payment = await tx.payment.update({ where: { id }, data: { status: 'REVERSED', reversedAt: new Date(), reversedById, reversalReason: reason }, include: { allocations: true } }); for (const allocation of payment.allocations) await recalculateInvoice(tx, allocation.invoiceId); return payment; }, { isolationLevel: 'Serializable' }); },
  async applyGatewayEvent(paymentNo: string, eventId: string, status: 'COMPLETED' | 'FAILED', reference?: string) {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gateway-event:${eventId}`}))`;
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Payment" WHERE "paymentNo" = ${paymentNo} FOR UPDATE`;
      if (!locked) throw new HttpError(404, 'Payment not found');
      const current = await tx.payment.findUniqueOrThrow({ where: { id: locked.id }, include: { allocations: true } });
      if (current.mode !== 'PAYMENT_GATEWAY' || current.deletedAt) throw new HttpError(409, 'Payment is not eligible for gateway callbacks');
      if (current.gatewayEventId === eventId) return current;
      const alreadyUsed = await tx.payment.findUnique({ where: { gatewayEventId: eventId }, select: { id: true } });
      if (alreadyUsed || current.gatewayEventId || current.status !== 'PENDING') throw new HttpError(409, 'Gateway event or payment has already been finalized');

      const allocations = current.allocations.sort((a, b) => a.invoiceId.localeCompare(b.invoiceId));
      for (const { invoiceId, amount } of allocations) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${invoiceId}`}))`;
        if (status === 'COMPLETED') {
          const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
          if (!['ISSUED', 'PARTIAL', 'OVERDUE'].includes(invoice.status) || Number(amount) > Number(invoice.outstandingAmount)) {
            throw new HttpError(409, 'Invoice allocation changed before gateway confirmation');
          }
        }
      }
      const payment = await tx.payment.update({ where: { id: current.id }, data: { gatewayEventId: eventId, gatewayVerified: true, status, reference }, include: { allocations: true } });
      for (const { invoiceId } of allocations) await recalculateInvoice(tx, invoiceId);
      return payment;
    }, { isolationLevel: 'ReadCommitted' });
  },

  listRefunds(filters: { branchId?: string; status?: RefundStatus }) { return prisma.refund.findMany({ where: filters, include: { invoice: true, payment: true, patient: true, branch: true, requestedBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } }); },
  findRefund(id: string) { return prisma.refund.findUnique({ where: { id }, include: { invoice: true, payment: { include: { refunds: true } }, patient: true, branch: true } }); },
  createRefund(data: Prisma.RefundUncheckedCreateInput) { return prisma.refund.create({ data, include: { invoice: true, payment: true, patient: true, branch: true } }); },
  decideRefund(id: string, approved: boolean, approvedById: string, notes?: string) { return prisma.refund.update({ where: { id }, data: { status: approved ? 'APPROVED' : 'REJECTED', approvedById, approvedAt: new Date(), approvalNotes: notes }, include: { invoice: true, payment: true } }); },
  async processRefund(id: string, refundMethod: PaymentMode, transactionReference: string) { return prisma.$transaction(async (tx) => { const refund = await tx.refund.update({ where: { id }, data: { status: 'PROCESSED', refundMethod, transactionReference, processedAt: new Date() }, include: { invoice: true } }); await recalculateInvoice(tx, refund.invoiceId); return refund; }); },

  listCreditNotes(filters: { branchId?: string; status?: CreditNoteStatus }) { return prisma.creditNote.findMany({ where: filters, include: { invoice: true, patient: true, branch: true, issuedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } }); },
  findCreditNote(id: string) { return prisma.creditNote.findUnique({ where: { id }, include: { invoice: true } }); },
  createCreditNote(data: Prisma.CreditNoteUncheckedCreateInput) { return prisma.creditNote.create({ data, include: { invoice: true, patient: true, branch: true } }); },
  async applyCreditNote(id: string, issuedById: string) { return prisma.$transaction(async (tx) => { const note = await tx.creditNote.update({ where: { id }, data: { status: 'APPLIED', issuedById, issuedAt: new Date(), appliedAt: new Date() }, include: { invoice: true } }); await recalculateInvoice(tx, note.invoiceId); return note; }); },

  listDiscountApprovals(branchId?: string) { return prisma.discountApproval.findMany({ where: { invoice: { branchId }, status: 'PENDING' }, include: { invoice: { include: { patient: true, branch: true } }, requestedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } }); },
  findDiscountApproval(id: string) { return prisma.discountApproval.findUnique({ where: { id }, include: { invoice: true } }); },
  decideDiscount(id: string, approved: boolean, approvedById: string, notes?: string) { return prisma.discountApproval.update({ where: { id }, data: { status: approved ? 'APPROVED' : 'REJECTED', approvedById, decisionNotes: notes, decidedAt: new Date() }, include: { invoice: true } }); },

  listPackageMasters(branchId?: string) { return prisma.packageMaster.findMany({ where: { OR: branchId ? [{ branchId: null }, { branchId }] : undefined }, include: { branch: true }, orderBy: { name: 'asc' } }); },
  findPackageMaster(id: string) { return prisma.packageMaster.findUnique({ where: { id } }); },
  createPackageMaster(data: Prisma.PackageMasterUncheckedCreateInput) { return prisma.packageMaster.create({ data, include: { branch: true } }); },
  updatePackageMaster(id: string, data: Prisma.PackageMasterUncheckedUpdateInput) { return prisma.packageMaster.update({ where: { id }, data, include: { branch: true } }); },
  listPatientPackages(filters: { patientId?: string; branchId?: string; status?: PatientPackageStatus }) { return prisma.treatmentPackage.findMany({ where: filters, include: packageInclude, orderBy: { purchaseDate: 'desc' } }); },
  updatePatientPackage(id: string, data: Prisma.TreatmentPackageUncheckedUpdateInput) { return prisma.treatmentPackage.update({ where: { id }, data, include: packageInclude }); },
  findPatientPackage(id: string) { return prisma.treatmentPackage.findUnique({ where: { id }, include: packageInclude }); },
  purchasePackage(data: Prisma.TreatmentPackageUncheckedCreateInput, actorId: string) { return prisma.$transaction(async (tx) => { const purchased = await tx.treatmentPackage.create({ data }); await tx.packageSessionLedger.create({ data: { patientPackageId: purchased.id, action: 'PURCHASE', sessionDelta: purchased.totalSessions, balanceRemaining: purchased.totalSessions, amount: purchased.amount, notes: 'Package purchased', createdById: actorId } }); return tx.treatmentPackage.findUniqueOrThrow({ where: { id: purchased.id }, include: packageInclude }); }); },
  async applyPackageAction(id: string, action: PackageLedgerAction, input: { sessions: number; procedureSessionId?: string; referencePackageId?: string; targetPatientId?: string; targetBranchId?: string; amount?: number; effectiveAt?: Date; extensionDays?: number; notes: string; metadata?: Prisma.InputJsonValue }, actorId: string) { return prisma.$transaction(async (tx) => { const current = await tx.treatmentPackage.findUniqueOrThrow({ where: { id } }); let reservedDelta = 0; let consumedDelta = 0; let completedSessions = current.completedSessions; let reservedSessions = current.reservedSessions; let status = current.status; let expiryDate = current.expiryDate; let patientId = current.patientId; let branchId = current.branchId;
      if (action === 'RESERVATION') { reservedSessions += input.sessions; reservedDelta = input.sessions; }
      if (action === 'SESSION_CONSUMPTION') { const released = Math.min(reservedSessions, input.sessions); reservedSessions -= released; reservedDelta = -released; completedSessions += input.sessions; consumedDelta = input.sessions; if (completedSessions >= current.totalSessions) status = 'COMPLETED'; }
      if (action === 'SESSION_REVERSAL') { completedSessions = Math.max(0, completedSessions - input.sessions); consumedDelta = -input.sessions; if (status === 'COMPLETED') status = 'ACTIVE'; }
      if (action === 'PAUSE') status = 'PAUSED';
      if (action === 'EXTENSION') { status = status === 'EXPIRED' || status === 'PAUSED' ? 'ACTIVE' : status; expiryDate = new Date((expiryDate ?? new Date()).getTime() + (input.extensionDays ?? 0) * 86_400_000); }
      if (action === 'TRANSFER') { patientId = input.targetPatientId ?? patientId; branchId = input.targetBranchId ?? branchId; }
      if (action === 'REFUND') status = 'REFUNDED';
      if (action === 'EXPIRY_ADJUSTMENT') status = 'EXPIRED';
      const remaining = Math.max(0, current.totalSessions - completedSessions - reservedSessions); await tx.treatmentPackage.update({ where: { id }, data: { patientId, branchId, completedSessions, reservedSessions, status, expiryDate } }); await tx.packageSessionLedger.create({ data: { patientPackageId: id, action, sessionDelta: action === 'SESSION_CONSUMPTION' ? -input.sessions : action === 'SESSION_REVERSAL' ? input.sessions : 0, reservedDelta, consumedDelta, balanceRemaining: remaining, procedureSessionId: input.procedureSessionId, referencePackageId: input.referencePackageId, amount: input.amount, effectiveAt: input.effectiveAt, notes: input.notes, metadata: input.metadata, createdById: actorId } }); return tx.treatmentPackage.findUniqueOrThrow({ where: { id }, include: packageInclude }); }, { isolationLevel: 'Serializable' }); },

  listCashClosings(filters: { branchId?: string; status?: CashClosingStatus }) { return prisma.dailyCashClosing.findMany({ where: filters, include: { branch: true, submittedBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } } }, orderBy: { closingDate: 'desc' } }); },
  findCashClosing(id: string) { return prisma.dailyCashClosing.findUnique({ where: { id }, include: { branch: true } }); },
  paymentTotals(branchId: string, start: Date, end: Date) { return prisma.payment.groupBy({ by: ['mode'], where: { branchId, status: 'COMPLETED', paidAt: { gte: start, lt: end } }, _sum: { amount: true } }); },
  refundTotal(branchId: string, start: Date, end: Date) { return prisma.refund.aggregate({ where: { branchId, status: 'PROCESSED', processedAt: { gte: start, lt: end } }, _sum: { amount: true } }); },
  createCashClosing(data: Prisma.DailyCashClosingUncheckedCreateInput) { return prisma.dailyCashClosing.create({ data, include: { branch: true } }); },
  updateCashClosing(id: string, data: Prisma.DailyCashClosingUncheckedUpdateInput) { return prisma.dailyCashClosing.update({ where: { id }, data, include: { branch: true, submittedBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } } } }); },
};

async function recalculateInvoice(tx: DbTransaction, invoiceId: string) {
  const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  const allocations = await tx.paymentAllocation.aggregate({ where: { invoiceId, payment: { status: 'COMPLETED' } }, _sum: { amount: true } });
  const refunds = await tx.refund.aggregate({ where: { invoiceId, status: 'PROCESSED' }, _sum: { amount: true } });
  const credits = await tx.creditNote.aggregate({ where: { invoiceId, status: 'APPLIED' }, _sum: { amount: true } });
  const { refundedInFull, paidAmount, outstandingAmount } = invoiceSettlement(Number(invoice.totalAmount), Number(allocations._sum.amount ?? 0), Number(refunds._sum.amount ?? 0), Number(credits._sum.amount ?? 0));
  let status: InvoiceStatus = invoice.status; if (!['DRAFT', 'CANCELLED'].includes(status)) status = refundedInFull ? 'REFUNDED' : outstandingAmount <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : invoice.dueDate && invoice.dueDate < new Date() ? 'OVERDUE' : 'ISSUED';
  await tx.invoice.update({ where: { id: invoiceId }, data: { paidAmount, outstandingAmount, status } });
}
