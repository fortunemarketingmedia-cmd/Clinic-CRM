const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
export const apiAssetUrl = (path: string) => `${API_URL}${path}`;
const ACCESS_TOKEN_KEY = 'revive_access_token';
export const AUTH_UNAUTHORIZED_EVENT = 'revive:auth-unauthorized';
export const DATA_CHANGED_EVENT = 'revive:data-changed';
const REQUEST_TIMEOUT_MS = 20_000;

export type DataChangeDetail = {
  path: string;
  method: string;
};

function notifyDataChanged(path: string, method: string) {
  if (typeof window === 'undefined' || method === 'GET' || method === 'HEAD' || path.startsWith('/auth/')) return;
  window.dispatchEvent(new CustomEvent<DataChangeDetail>(DATA_CHANGED_EVENT, { detail: { path, method } }));
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly correlationId?: string,
    readonly issues?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function userSafeApiMessage(message?: string) {
  const fallback = 'Something went wrong. Please try again.';
  if (!message) return fallback;
  if (/^Route\s+\w+\s+\/api\//i.test(message)) return 'This information could not be loaded. Please try again.';
  if (/prisma|database|sql|stack|validation error count|schema/i.test(message)) return fallback;
  return message;
}

let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

async function fetchWithTimeout(url: string, init?: RequestInit) {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abort = () => controller.abort();
  init?.signal?.addEventListener('abort', abort, { once: true });
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !init?.signal?.aborted)
      throw new ApiError('The server took too long to respond. Please try again.', 408);
    if (error instanceof ApiError) throw error;
    throw new ApiError('Unable to reach the server. Check your connection and try again.', 503);
  } finally {
    globalThis.clearTimeout(timeout);
    init?.signal?.removeEventListener('abort', abort);
  }
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function setAccessToken(accessToken: string | null) {
  inMemoryAccessToken = accessToken;

  if (typeof window === 'undefined') {
    return;
  }

  // Access tokens intentionally remain in memory. Remove tokens persisted by older builds.
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
}

function notifyUnauthorized() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
  }
}

const wait = (ms: number) => new Promise((resolve) => globalThis.setTimeout(resolve, ms));

// Every tab shares the same refresh cookie. When two tabs renew at the same moment, the server accepts the first and
// rejects the second, but the first one's reply has already stored the new cookie. One retry after a short pause picks
// it up, so the second tab stays signed in. A genuinely expired or revoked session is rejected again and signs out.
async function postRefresh() {
  const send = () => fetchWithTimeout(`${API_URL}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const response = await send();
  if (response.status !== 401 && response.status !== 403) return response;
  await wait(400);
  return send();
}

async function performTokenRefresh() {
  const response = await postRefresh();

  // Only a rejected refresh token ends the session. A busy or briefly unavailable server (429/5xx) must not sign the
  // user out in the middle of their work: the failed request reports the error and the next one tries again.
  if (response.status === 401 || response.status === 403) {
    setAccessToken(null);
    notifyUnauthorized();
    return null;
  }
  if (!response.ok) throw new ApiError('The server is busy. Please try again in a moment.', response.status, response.headers.get('x-correlation-id') ?? undefined);

  const session = (await response.json()) as { accessToken: string };
  setAccessToken(session.accessToken);
  return session.accessToken;
}

let restorePromise: Promise<unknown> | null = null;

// Shared so that simultaneous callers (React strict mode runs effects twice in development) use one refresh request:
// the server rotates the refresh token on every use, so two parallel refreshes would race each other.
export function restoreSession<T>() {
  if (!restorePromise) restorePromise = performSessionRestore<T>().finally(() => { restorePromise = null; });
  return restorePromise as Promise<(T & { accessToken: string }) | null>;
}

async function performSessionRestore<T>() {
  // Retries briefly on a busy/unavailable server so a page reload during a hiccup does not drop the user to the login screen.
  let response: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await wait(attempt * 1_000);
    try {
      response = await postRefresh();
    } catch (error) {
      if (attempt === 2) throw error;
      continue;
    }
    if (response.ok || response.status === 401 || response.status === 403) break;
  }
  if (!response || response.status === 401 || response.status === 403) {
    setAccessToken(null);
    return null;
  }
  if (!response.ok) throw new ApiError('The server is busy. Please try again in a moment.', response.status);
  const session = (await response.json()) as T & { accessToken: string };
  setAccessToken(session.accessToken);
  return session;
}

function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = performTokenRefresh().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAccessToken();
  const isPublicPath = path.startsWith('/public/');

  const request = (accessToken: string | null) =>
    fetchWithTimeout(`${API_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...init?.headers,
      },
    });

  let response = await request(token);

  if (response.status === 401 && !isPublicPath && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      response = await request(refreshedToken);
    }
  }

  if (!response.ok) {
    const error = (await response.json().catch(() => ({ message: 'Request failed' }))) as {
      message?: string;
      correlationId?: string;
      issues?: unknown;
    };
    throw new ApiError(
      userSafeApiMessage(error.message),
      response.status,
      error.correlationId ?? response.headers.get('x-correlation-id') ?? undefined,
      error.issues,
    );
  }

  if (response.status === 204) {
    notifyDataChanged(path, (init?.method ?? 'GET').toUpperCase());
    return undefined as T;
  }

  const data = (await response.json()) as T;
  notifyDataChanged(path, (init?.method ?? 'GET').toUpperCase());
  return data;
}

export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const request = (accessToken: string | null) =>
    fetchWithTimeout(`${API_URL}${path}`, {
      credentials: 'include',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      signal,
    });
  let response = await request(getAccessToken());
  if (response.status === 401) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) response = await request(refreshedToken);
  }
  if (!response.ok)
    throw new ApiError(
      'File download failed',
      response.status,
      response.headers.get('x-correlation-id') ?? undefined,
    );
  return response.blob();
}

export async function apiEventStream(
  path: string,
  onMessage: (data: string) => void,
  signal: AbortSignal,
) {
  const request = (accessToken: string | null) =>
    fetchWithTimeout(`${API_URL}${path}`, {
      credentials: 'include',
      headers: {
        Accept: 'text/event-stream',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      signal,
    });

  let response = await request(getAccessToken());
  if (response.status === 401 && !signal.aborted) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) response = await request(refreshedToken);
  }
  if (!response.ok || !response.body) throw new ApiError('Live updates are unavailable', response.status);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (data) onMessage(data);
    }
  }
}

export async function apiUpload<T>(
  path: string,
  file: File,
  metadata: Record<string, unknown>,
  onProgress?: (percent: number) => void,
): Promise<T> {
  const send = (accessToken: string | null) => new Promise<{ status: number; body: unknown; correlationId?: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}${path}`);
    xhr.withCredentials = true;
    if (accessToken) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new ApiError('Unable to upload the file. Check your connection and try again.', 503));
    xhr.ontimeout = () => reject(new ApiError('The upload took too long. Please try again.', 408));
    xhr.onload = () => {
      let body: unknown = undefined;
      try { body = xhr.responseText ? JSON.parse(xhr.responseText) : undefined; } catch { body = undefined; }
      resolve({ status: xhr.status, body, correlationId: xhr.getResponseHeader('x-correlation-id') ?? undefined });
    };
    xhr.timeout = 120_000;
    const form = new FormData();
    form.append('metadata', JSON.stringify(metadata));
    form.append('file', file, file.name);
    xhr.send(form);
  });

  let response = await send(getAccessToken());
  if (response.status === 401) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) response = await send(refreshedToken);
  }
  if (response.status < 200 || response.status >= 300) {
    const error = response.body as { message?: string; issues?: unknown } | undefined;
    throw new ApiError(userSafeApiMessage(error?.message), response.status, response.correlationId, error?.issues);
  }
  onProgress?.(100);
  notifyDataChanged(path, 'POST');
  return response.body as T;
}
