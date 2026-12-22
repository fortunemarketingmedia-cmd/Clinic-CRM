import crypto from 'node:crypto';
import { env } from '../config/env.js';

export type SharedDocumentKind = 'bill' | 'prescription';

const secret = env.FILE_ACCESS_SECRET ?? env.JWT_ACCESS_SECRET;
export const sharedDocumentDays = 7;

function signature(kind: SharedDocumentKind, id: string, expiresAt: number) {
  // The prefix keeps these signatures separate from the file-download signatures that use the same secret.
  return crypto.createHmac('sha256', secret).update(`patient-document:${kind}:${id}:${expiresAt}`).digest('base64url');
}

/** A link only the patient receives: it cannot be guessed or altered, opens one document and stops working on expiry. */
export function createDocumentLink(kind: SharedDocumentKind, id: string, now = Date.now()) {
  const expiresAt = now + sharedDocumentDays * 24 * 60 * 60_000;
  const token = `${kind}.${id}.${expiresAt}.${signature(kind, id, expiresAt)}`;
  return { url: `${env.BACKEND_PUBLIC_URL.replace(/\/$/, '')}/api/public/documents/${token}`, token, expiresAt: new Date(expiresAt).toISOString() };
}

export function readDocumentToken(token: string, now = Date.now()) {
  const [kind, id, expiry, given, ...rest] = token.split('.');
  if ((kind !== 'bill' && kind !== 'prescription') || !id || !expiry || !given || rest.length) return null;
  const expected = Buffer.from(signature(kind, id, Number(expiry)));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  return { kind: kind as SharedDocumentKind, id, expired: Number(expiry) <= now };
}
