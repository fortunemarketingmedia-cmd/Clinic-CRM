import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import type { Request, Response, Router } from 'express';
import { errorHandler } from '../middleware/error.js';
import { requireAuth } from '../middleware/auth.js';
import { analyticsController } from '../controllers/analytics.controller.js';
import { billingController } from '../controllers/billing.controller.js';
import { patient360Controller } from '../controllers/patient-360.controller.js';
import { patient360Repository } from '../repositories/patient-360.repository.js';
import { auditService } from '../services/audit.service.js';
import { recordDeletionService, type DeletableRecord } from '../services/record-deletion.service.js';
import { analyticsRoutes } from './analytics.routes.js';
import { billingRoutes } from './billing.routes.js';
import { patient360Routes } from './patient-360.routes.js';
import { recordRoutes } from './record.routes.js';

// Remove only authentication in this isolated router test; preserve every role middleware.
function withoutAuthentication(router: Router) {
  const layers = (router as unknown as { stack: Array<{ handle: unknown }> }).stack;
  const index = layers.findIndex((layer) => layer.handle === requireAuth);
  if (index !== -1) layers.splice(index, 1);
  return router;
}

async function request(role: 'ADMIN' | 'RECEPTIONIST' | 'DEVELOPER', path: string, method = 'GET') {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: 'test-user', role }; next(); });
  app.use('/api/analytics', withoutAuthentication(analyticsRoutes));
  app.use('/api/billing', withoutAuthentication(billingRoutes));
  app.use('/api/clinical', withoutAuthentication(patient360Routes));
  app.use('/api/records', withoutAuthentication(recordRoutes));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object');
    return await fetch(`http://127.0.0.1:${address.port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: '{}' }) });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('receptionist cannot directly call finance or approval URLs; admin retains access', async (t) => {
  for (const name of ['overview', 'exportFinance', 'emailFinance', 'financeRecipients'] as const) {
    t.mock.method(analyticsController, name, async (_req: Request, res: Response) => res.json({ data: 'admin' }));
  }
  for (const name of ['outstanding', 'listCashClosings', 'decideDiscount', 'createPackageMaster'] as const) {
    t.mock.method(billingController, name, async (_req: Request, res: Response) => res.json({ data: 'admin' }));
  }
  const restricted: Array<[string, string]> = [
    ['GET', '/api/analytics'],
    ['GET', '/api/analytics/finance/export'],
    ['POST', '/api/analytics/finance/export/email'],
    ['GET', '/api/analytics/finance/export/recipients'],
    ['GET', '/api/billing/outstanding'],
    ['GET', '/api/billing/cash-closings'],
    ['POST', '/api/billing/discount-approvals/approval-1/decision'],
    ['POST', '/api/billing/package-masters'],
  ];
  for (const [method, path] of restricted) {
    const denied = await request('RECEPTIONIST', path, method);
    assert.equal(denied.status, 403, `${method} ${path}`);
    const allowed = await request('ADMIN', path, method);
    assert.equal(allowed.status, 200, `${method} ${path}`);
  }
});

test('receptionist can call operational analytics and billing URLs', async (t) => {
  t.mock.method(analyticsController, 'operations', async (_req: Request, res: Response) => res.json({ data: { analytics: { leads: {} } } }));
  t.mock.method(billingController, 'listInvoices', async (_req: Request, res: Response) => res.json({ data: [] }));
  t.mock.method(billingController, 'listPayments', async (_req: Request, res: Response) => res.json({ data: [] }));
  t.mock.method(billingController, 'listPatientPackages', async (_req: Request, res: Response) => res.json({ data: [] }));
  for (const path of ['/api/analytics/operations?branchId=branch-1', '/api/billing/invoices?branchId=branch-1&patientId=patient-1', '/api/billing/payments?branchId=branch-1&patientId=patient-1', '/api/billing/patient-packages?branchId=branch-1&patientId=patient-1']) {
    assert.equal((await request('RECEPTIONIST', path)).status, 200, path);
  }
});

test('receptionists can delete bills and packages require administrator access', async (t) => {
  const remove = t.mock.method(recordDeletionService, 'softDelete', async (kind: DeletableRecord, id: string) => ({ kind, id, deleted: true, cascaded: {} }));
  const bill = '/api/records/invoice/bill-1';
  const treatmentPackage = '/api/records/package/package-1';

  assert.equal((await request('RECEPTIONIST', bill, 'DELETE')).status, 200);
  assert.equal((await request('RECEPTIONIST', treatmentPackage, 'DELETE')).status, 403);
  assert.equal((await request('DEVELOPER', bill, 'DELETE')).status, 403);
  assert.equal((await request('ADMIN', treatmentPackage, 'DELETE')).status, 200);
  assert.deepEqual(remove.mock.calls.map(({ arguments: args }) => args.slice(0, 3)), [
    ['invoice', 'bill-1', 'test-user'],
    ['package', 'package-1', 'test-user'],
  ]);
});

test('receptionist can view, create and sign prescriptions like an administrator', async (t) => {
  t.mock.method(patient360Controller, 'prescriptionPdf', async (_req: Request, res: Response) => res.type('application/pdf').send('pdf'));
  t.mock.method(patient360Controller, 'listPrescriptions', async (_req: Request, res: Response) => res.json({ data: [] }));
  t.mock.method(patient360Controller, 'createPrescription', async (_req: Request, res: Response) => res.status(201).json({ data: {} }));
  t.mock.method(patient360Controller, 'signPrescription', async (_req: Request, res: Response) => res.json({ data: {} }));

  assert.equal((await request('RECEPTIONIST', '/api/clinical/patients/patient-1/prescriptions')).status, 200);
  assert.equal((await request('RECEPTIONIST', '/api/clinical/prescriptions/prescription-1/pdf')).status, 200);
  assert.equal((await request('RECEPTIONIST', '/api/clinical/patients/patient-1/prescriptions', 'POST')).status, 201);
  assert.equal((await request('RECEPTIONIST', '/api/clinical/prescriptions/prescription-1/sign', 'POST')).status, 200);
});

test('prescription PDF requests use the print overlay even with the legacy preview flag', async (t) => {
  const medicine = { medicineName: 'Sample medicine', dosage: 'Apply as directed', frequency: 'Morning', duration: '7 days' };
  const record = {
    patientId: 'patient-1',
    patient: { fullName: 'Sample Patient', age: 35, sex: 'FEMALE' },
    ageAtIssue: 35,
    prescriptionNo: 'RX-SAMPLE',
    prescribedAt: new Date('2026-12-21T00:00:00Z'),
    diagnoses: ['Sample diagnosis'],
    treatments: [],
    generalSuggestions: [],
    investigations: [],
    items: Array.from({ length: 40 }, () => medicine),
  };
  t.mock.method(patient360Repository, 'getPrescriptionDocument', async () => record);
  t.mock.method(patient360Repository, 'findPatientAccess', async () => ({ id: record.patientId, branchId: 'branch-1', leadId: null, personId: null }));
  t.mock.method(auditService, 'record', async () => undefined);

  const path = '/api/clinical/prescriptions/prescription-1/pdf';
  const [print, legacyPreview, preview] = await Promise.all([
    request('RECEPTIONIST', `${path}?x=2&y=-1`),
    request('RECEPTIONIST', `${path}?x=2&y=-1&preview=1`),
    request('RECEPTIONIST', '/api/clinical/prescriptions/prescription-1/preview'),
  ]);
  for (const response of [print, legacyPreview, preview]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(preview.headers.get('content-type'), 'application/octet-stream');
  const [printPdf, legacyPdf, previewPdf] = await Promise.all([print, legacyPreview, preview].map(async (response) => Buffer.from(await response.arrayBuffer()).toString('latin1')));
  assert.ok((legacyPdf.match(/\/Type \/Page\b/g) ?? []).length > 1);
  assert.doesNotMatch(printPdf, /\/Subtype \/Image/);
  assert.doesNotMatch(legacyPdf, /\/Subtype \/Image/);
  assert.match(previewPdf, /\/Subtype \/Image/);
  // PDF IDs and creation timestamps can differ. The printed page streams must match.
  const streams = (pdf: string) => [...pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((match) => match[1]);
  assert.ok(streams(printPdf).length > 0);
  assert.deepEqual(streams(legacyPdf), streams(printPdf));
});


test('treatment visibility uses the existing clinical role boundary', async (t) => {
  t.mock.method(patient360Controller, 'setTreatmentVisibility', async (_req: Request, res: Response) => res.status(204).send());
  const path = '/api/clinical/patients/patient-1/treatment-visibility';
  assert.equal((await request('ADMIN', path, 'PATCH')).status, 204);
  assert.equal((await request('RECEPTIONIST', path, 'PATCH')).status, 204);
  assert.equal((await request('DEVELOPER', path, 'PATCH')).status, 403);
});

test('the treatments workspace uses the existing clinical role boundary', async (t) => {
  t.mock.method(patient360Controller, 'listTreatments', async (_req: Request, res: Response) => res.json({ data: [] }));
  t.mock.method(patient360Controller, 'listTreatmentCatalogue', async (_req: Request, res: Response) => res.json({ data: [] }));
  for (const path of ['/api/clinical/treatments', '/api/clinical/treatments?view=history', '/api/clinical/treatment-catalogue']) {
    assert.equal((await request('ADMIN', path)).status, 200);
    assert.equal((await request('RECEPTIONIST', path)).status, 200);
    assert.equal((await request('DEVELOPER', path)).status, 403);
  }
});

test('prescription alignment test print is available only to administrators', async () => {
  const path = '/api/clinical/prescription-test-print?x=1&y=-1';
  assert.equal((await request('RECEPTIONIST', path)).status, 403);
  assert.equal((await request('DEVELOPER', path)).status, 403);
  const response = await request('ADMIN', path);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /application\/pdf/);
  assert.ok((await response.arrayBuffer()).byteLength > 500);
});
