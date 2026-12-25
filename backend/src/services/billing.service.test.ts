import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma } from '@prisma/client';
import { billingRepository } from '../repositories/billing.repository.js';
import { accessService } from './access.service.js';
import { auditService } from './audit.service.js';
import { billingService } from './billing.service.js';

test('authorised staff can issue a discounted draft with pending approval metadata', async (t) => {
  const invoiceData = {
    id: 'invoice-1',
    branchId: 'branch-1',
    status: 'DRAFT',
    discountApproval: { status: 'PENDING' },
    taxAmount: 0,
    invoiceDate: new Date('2026-12-24T00:00:00.000Z'),
    dueDate: null,
    terms: 'Terms',
  };
  const invoice = invoiceData as unknown as Awaited<ReturnType<typeof billingRepository.findInvoice>>;
  const findInvoice = t.mock.method(billingRepository, 'findInvoice', async () => invoice);
  const assertBranchAccess = t.mock.method(accessService, 'assertBranchAccess', async () => undefined);
  const updateInvoice = t.mock.method(billingRepository, 'updateInvoice', async (_id: string, data: Prisma.InvoiceUncheckedUpdateInput) => ({ ...invoiceData, ...data } as never));
  const audit = t.mock.method(auditService, 'record', async () => undefined);

  const result = await billingService.issueInvoice('invoice-1', {}, {
    id: 'receptionist-1',
    userId: 'receptionist-1',
    role: 'RECEPTIONIST',
    correlationId: 'billing-test',
  });

  assert.equal(result.status, 'ISSUED');
  assert.equal(findInvoice.mock.callCount(), 1);
  assert.equal(assertBranchAccess.mock.callCount(), 1);
  assert.equal(updateInvoice.mock.callCount(), 1);
  assert.equal(audit.mock.callCount(), 1);
  const auditCall = audit.mock.calls[0];
  assert.ok(auditCall);
  const auditEvent = auditCall.arguments[1];
  assert.ok(auditEvent);
  assert.equal(auditEvent.action, 'INVOICE_ISSUED');
});
