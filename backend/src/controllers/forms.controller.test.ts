import assert from 'node:assert/strict';
import test from 'node:test';
import express, { type Request, type Response } from 'express';
import { errorHandler } from '../middleware/error.js';
import { patientFileUpload } from '../middleware/file-upload.js';
import { formsService } from '../services/forms.service.js';
import { formsController } from './forms.controller.js';

test('public consent read does not require an authenticated CRM user', async (t) => {
  t.mock.method(formsService, 'getPublicConsent', async (token: string) => ({ completed: false as const, token } as never));
  let responseBody: unknown;
  const req = { params: { token: 'patient-token' } } as unknown as Request;
  const res = { json(body: unknown) { responseBody = body; return this; } } as unknown as Response;

  await formsController.getPublicConsent(req, res);

  assert.deepEqual(responseBody, { data: { completed: false, token: 'patient-token' } });
});

test('public consent submission does not require an authenticated CRM user', async (t) => {
  t.mock.method(formsService, 'submitPublicConsent', async () => ({ completed: true as const }));
  let statusCode: number | undefined;
  let responseBody: unknown;
  const req = {
    params: { token: 'patient-token' },
    body: { signerName: 'Patient Name', signatureBase64: `data:image/png;base64,${'a'.repeat(32)}` },
    ip: '203.0.113.10',
    correlationId: 'test-correlation',
    header: () => 'mobile-browser',
  } as unknown as Request;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(body: unknown) { responseBody = body; return this; },
  } as unknown as Response;

  await formsController.submitPublicConsent(req, res);

  assert.equal(statusCode, 201);
  assert.deepEqual(responseBody, { data: { completed: true } });
});

test('a single multipart photo uploads without angle or treatment area', async (t) => {
  const upload = t.mock.method(formsService, 'uploadFile', async () => ({ id: 'photo-1' }));
  const app = express();
  app.post('/files', patientFileUpload.array('file', 20), (req, res, next) => {
    req.user = { id: 'user-1', role: 'ADMIN' };
    formsController.uploadFile(req, res).catch(next);
  });
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  const body = new FormData();
  const contents = 'Test multipart payload';
  body.set('metadata', JSON.stringify({ patientId: 'patient-1', fileType: 'BEFORE_IMAGE', originalFilename: 'photo.png', mimeType: 'image/png' }));
  body.set('file', new Blob([contents], { type: 'image/png' }), 'photo.png');
  const response = await fetch(`http://127.0.0.1:${address.port}/files`, { method: 'POST', body });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { data: { id: 'photo-1' } });
  assert.equal(upload.mock.callCount(), 1);
  const [metadata, , binary] = upload.mock.calls[0].arguments;
  assert.ok(metadata);
  assert.equal(metadata.patientId, 'patient-1');
  assert.equal(metadata.photoAngle, undefined);
  assert.equal(metadata.treatmentArea, undefined);
  assert.equal(binary?.toString(), contents);
});
