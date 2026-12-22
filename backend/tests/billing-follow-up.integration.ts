import './audit-environment.js';
import assert from 'node:assert/strict';
import test from 'node:test';

// Run with a dedicated AUDIT_DATABASE_URL after audit:setup.
await test('GST bills from settings and duplicate-safe follow-ups', async (t) => {
  const { prisma } = await import('../src/config/db.js');
  const { app } = await import('../src/app.js');
  const { signAccessToken } = await import('../src/utils/tokens.js');
  const admin = await prisma.user.findFirstOrThrow({ where: { accessLevel: 'ADMIN', status: 'ACTIVE' } });
  const patient = await prisma.patient.findUniqueOrThrow({ where: { id: 'audit-fixture-patient-0' } });
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: 'audit-fixture-lead-0' } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${signAccessToken({ sub: admin.id, role: 'ADMIN' })}` };
  const call = async (path: string, body?: unknown, method = body ? 'POST' : 'GET') => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  };
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test('five simultaneous saves keep one patient follow-up in IST', async () => {
    const activityType = `Check-up ${Date.now()}`;
    const input = { patientId: patient.id, branchId: patient.branchId, assignedUserId: admin.id, activityType, channel: 'CALL', dueAt: '2027-02-01T11:00', source: 'PATIENT_FOLLOW_UP' };
    const saved = await Promise.all(Array.from({ length: 5 }, () => call('/follow-ups', input)));
    assert.deepEqual(saved.map((item) => item.status), [201, 201, 201, 201, 201]);
    assert.equal(new Set(saved.map((item) => item.body.data.id)).size, 1);
    assert.equal(saved[0].body.data.dueAt, '2027-02-01T05:30:00.000Z');
    assert.equal(await prisma.followUp.count({ where: { activityType } }), 1);
    await call('/follow-ups', { ...input, dueAt: '2027-03-01T11:00' });
    assert.equal(await prisma.followUp.count({ where: { activityType } }), 2, 'a different date is a separate follow-up');

    const next = `Next ${activityType}`;
    const done = { outcome: 'Seen', resolution: 'NEXT_ACTION', nextAction: next, nextFollowUpAt: '2027-04-01T11:00' };
    const closed = await Promise.all(Array.from({ length: 4 }, () => call(`/follow-ups/${saved[0].body.data.id}/complete`, done)));
    assert.ok(closed.every((item) => item.status === 200));
    assert.equal(await prisma.followUp.count({ where: { activityType: next } }), 1);
  });

  await t.test('scheduling a lead again moves its open follow-up', async () => {
    await prisma.followUp.deleteMany({ where: { leadId: lead.id } });
    const input = { personId: lead.personId, leadId: lead.id, branchId: lead.branchId, assignedUserId: admin.id, activityType: 'Lead follow-up', channel: 'CALL', source: 'SALES_PIPELINE' };
    await Promise.all(['2027-02-01T10:00', '2027-02-01T10:00', '2027-02-02T10:00'].map((dueAt) => call('/follow-ups', { ...input, dueAt })));
    await call('/follow-ups', { ...input, dueAt: '2027-02-03T10:00' });
    const open = await prisma.followUp.findMany({ where: { leadId: lead.id } });
    assert.deepEqual(open.map((item) => item.dueAt.toISOString()), ['2027-02-03T04:30:00.000Z']);
  });

  await t.test('a family can share one mobile for patients and appointments', async () => {
    const mobile = `86${String(Date.now()).slice(-8)}`;
    const register = (fullName: string) => call('/patients/import', { branchId: patient.branchId, rows: [{ fullName, mobile }] });
    const book = (name: string, hours: number) => call('/appointments', { name, mobile: `+91 ${mobile}`, branchId: patient.branchId, appointmentAt: new Date(Date.now() + hours * 3_600_000).toISOString() });
    assert.equal((await register('Sunita Test')).body.data.imported, 1);
    assert.equal((await register('Rahul Test')).body.data.imported, 1);
    assert.equal((await register(' sunita  TEST')).body.data.skipped, 1, 'the same person is not registered twice');
    const mother = await prisma.patient.findFirstOrThrow({ where: { mobile, fullName: 'Sunita Test' } });
    const son = await prisma.patient.findFirstOrThrow({ where: { mobile, fullName: 'Rahul Test' } });
    assert.notEqual(mother.personId, son.personId);

    const visits = [await book('Sunita Test', 24), await book('Rahul Test', 24), await book('Rahul Test', 48), await book('Riya Test', 24)];
    assert.deepEqual(visits.map((visit) => visit.status), [201, 201, 201, 201]);
    assert.deepEqual(visits.map((visit) => visit.body.data.patientId), [mother.id, son.id, son.id, null]);

    assert.equal((await call(`/patients/${son.id}`, { fullName: 'Sunita Test' }, 'PATCH')).status, 409);
    const convert = await call('/patients/convert', { leadId: visits[3].body.data.leadId });
    assert.equal(convert.status, 201, JSON.stringify(convert.body));
    assert.equal(convert.body.data.fullName, 'Riya Test');
    const found = await call(`/patients?search=${mobile}`);
    assert.equal(found.body.data.length, 3);
  });

  await t.test('a treatment typed on a bill stays out of the catalogue', async () => {
    const before = await prisma.clinicService.count();
    const created = await call('/billing/invoices', { patientId: patient.id, branchId: patient.branchId, validUntil: '2027-06-30', items: [{ type: 'CUSTOM', description: 'One-off scar care', quantity: 1, unitPrice: 2500 }] });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const invoice = created.body.data;
    assert.deepEqual([invoice.items[0].description, invoice.items[0].serviceId, invoice.treatmentNonRefundable, invoice.validUntil.slice(0, 10)], ['One-off scar care', null, true, '2027-06-30']);
    assert.equal(await prisma.clinicService.count(), before);
  });

  await t.test('bills and prescriptions reach the patient through a private link', async () => {
    const made = await call('/billing/invoices', { patientId: patient.id, branchId: patient.branchId, items: [{ type: 'SERVICE', description: 'Consultation', quantity: 1, unitPrice: 500 }] });
    const bill = made.body.data.id as string;
    assert.equal((await call(`/billing/invoices/${bill}/share`, { channel: 'WHATSAPP' })).status, 409, 'a draft bill is not sent');
    await call(`/billing/invoices/${bill}/issue`, {});
    const prescription = await prisma.prescription.create({ data: { prescriptionNo: `RX-${Date.now()}`, patientId: patient.id, doctorId: admin.id, status: 'SIGNED', items: { create: { medicineName: 'Sample cream', dosage: 'Thin layer', frequency: 'Night', duration: '7 days' } } } });
    const open = async (url: string) => { const response = await fetch(`http://127.0.0.1:${address.port}${new URL(url).pathname}`); return { status: response.status, type: response.headers.get('content-type') ?? '', body: Buffer.from(await response.arrayBuffer()).toString('latin1') }; };
    const urls: string[] = [];
    for (const path of [`/billing/invoices/${bill}/share`, `/clinical/prescriptions/${prescription.id}/share`]) {
      const shared = await call(path, { channel: 'EMAIL' });
      assert.equal(shared.status, 201, JSON.stringify(shared.body));
      urls.push(shared.body.data.url);
      const page = await open(shared.body.data.url);
      assert.deepEqual([page.status, page.type, page.body.slice(0, 4)], [200, 'application/pdf', '%PDF']);
      assert.equal((await fetch(`http://127.0.0.1:${address.port}/api${path}`, { method: 'POST' })).status, 401);
    }
    assert.match((await open(urls[1])).body, /\/Subtype \/Image/, 'the patient copy has the letterhead');
    assert.equal((await open(urls[0].slice(0, -2) + 'xx')).status, 404);
    await prisma.invoice.update({ where: { id: bill }, data: { deletedAt: new Date() } });
    assert.equal((await open(urls[0])).status, 404, 'a deleted bill can no longer be opened');
    await prisma.prescription.delete({ where: { id: prescription.id } });
  });

  await t.test('a GST bill needs only the clinic settings', async () => {
    const bill = { patientId: patient.id, branchId: patient.branchId, invoiceDate: '2026-12-22T00:00', items: [{ type: 'SERVICE', description: 'Advance payment', quantity: 1, unitPrice: 1200, taxPercent: 5 }] };
    assert.equal((await call('/settings', { gstNumber: '' }, 'PATCH')).status, 200);
    assert.equal((await call('/billing/invoices', bill)).status, 400);
    assert.equal((await call('/settings', { gstNumber: '27AAAAA0000A1Z5', defaultSacCode: '999312' }, 'PATCH')).status, 200);
    const created = await call('/billing/invoices', bill);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const invoice = created.body.data;
    assert.deepEqual([invoice.placeOfSupplyState, invoice.placeOfSupplyCode, invoice.taxKind, invoice.items[0].sacCode], ['Maharashtra', '27', 'CGST_SGST', '999312']);
    assert.equal(Number(invoice.totalAmount), 1260);
    assert.equal((await call(`/billing/invoices/${invoice.id}/issue`, {})).status, 200);
  });
});
