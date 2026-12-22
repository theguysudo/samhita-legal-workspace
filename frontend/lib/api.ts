// Thin client for the Samhita backend. Every call goes through the Next.js
// /api/* rewrite (next.config.ts -> NEXT_PUBLIC_API_URL || localhost:8000).
// ponytail: no generated SDK; fetch + a bearer token is the whole client.
// Endpoint shapes are tolerant on purpose so the UI can also run in demo mode
// when the backend is not running (NEXT_PUBLIC_DEMO_MODE=1 or auto-fallback).

export const API_BASE = '/api';
export const OFFLINE_EVENT = 'samhita:offline';
export const UNAUTHORIZED_EVENT = 'samhita:unauthorized';
export const REVOKED_EVENT = 'samhita:revoked';

export type ApiError = {
  status: number;
  code: string;
  message: string;
  offline?: boolean;
};

export class ApiFailure extends Error {
  status: number;
  code: string;
  offline?: boolean;
  constructor(e: ApiError) {
    super(e.message);
    this.status = e.status;
    this.code = e.code;
    this.offline = e.offline;
  }
}

const TOKEN_KEY = 'samhita_token';
const USER_KEY = 'samhita_user';

export const getToken = (): string | null => (typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY));
export const getStoredUser = <T,>(): T | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};
export const storeAuth = (token: string, user: unknown) => {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};
export const clearAuth = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};

export const isDemoForced = () => process.env.NEXT_PUBLIC_DEMO_MODE === '1';

/** Tracks whether the backend has been reachable; UI subscribes to show the offline strip. */
export const backendState = { reachable: true, checked: false };
export function markReachable(v: boolean) {
  const changed = backendState.reachable !== v;
  backendState.reachable = v;
  backendState.checked = true;
  if (changed && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_EVENT, { detail: { offline: !v } }));
  }
}

type ReqOpts = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  /** How long to wait before deciding the backend is unreachable. */
  timeoutMs?: number;
  /** Don't mark the backend offline on network failure (background probes). */
  silent?: boolean;
  headers?: Record<string, string>;
  form?: FormData;
};

export async function api<T = unknown>(path: string, opts: ReqOpts = {}): Promise<T> {
  if (isDemoForced()) throw new ApiFailure({ status: 0, code: 'DEMO_MODE', message: 'Demo mode', offline: true });
  const token = getToken();
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12000);
  if (opts.signal) {
    if (opts.signal.aborted) ctrl.abort();
    else opts.signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  }
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined && !opts.form) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: opts.method || (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
      headers,
      body: opts.form ? opts.form : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    });
    clearTimeout(timeout);
    markReachable(true);
    if (res.status === 401) {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      throw new ApiFailure({ status: 401, code: 'UNAUTHORIZED', message: 'Session expired. Sign in again.' });
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const d = (data || {}) as {
        detail?: string | { code?: string; message?: string };
        error?: { code?: string; message?: string };
        code?: string;
        message?: string;
      };
      const detail = typeof d.detail === 'string' ? d.detail : (d.detail?.message || d.error?.message);
      const code = (typeof d.detail === 'object' && d.detail?.code) || d.error?.code || d.code || `HTTP_${res.status}`;
      throw new ApiFailure({ status: res.status, code, message: detail || d.message || 'Request failed.' });
    }
    return data as T;
  } catch (e) {
    clearTimeout(timeout);
    if (e instanceof ApiFailure) throw e;
    const aborted = (e as Error)?.name === 'AbortError';
    if (!opts.silent) markReachable(false);
    throw new ApiFailure({
      status: 0,
      code: aborted ? 'TIMEOUT' : 'OFFLINE',
      message: aborted ? 'The server did not respond in time.' : 'Cannot reach the Samhita server.',
      offline: true,
    });
  }
}

/** Probe /health once; returns true when the backend answered. */
export async function probeBackend(): Promise<boolean> {
  if (isDemoForced()) {
    markReachable(false);
    return false;
  }
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: 'no-store' });
    const ok = res.ok;
    markReachable(ok);
    return ok;
  } catch {
    markReachable(false);
    return false;
  }
}

/** Normalised document shape the editor consumes, regardless of backend field names. */
export type ApiDoc = {
  id: string;
  matter_id?: string;
  title?: string;
  name?: string;
  filename?: string;
  mime?: string;
  kind?: string;
  blocks?: { id: string; type?: string; runs?: { text: string; bold?: boolean; italic?: boolean }[]; text?: string }[];
  head?: { revision_id?: string; revision?: number; branch_id?: string; branch?: string };
  revision?: number;
  source_rev?: number;
};

export function unwrap<T>(res: unknown, keys: string[]): T {
  if (res && typeof res === 'object') {
    for (const k of keys) {
      const v = (res as Record<string, unknown>)[k];
      if (v !== undefined) return v as T;
    }
  }
  return res as T;
}

/** WebSocket URL for live collaboration on the proxy origin. */
export function liveUrl(matterId: string, docId: string, branchId: string): string {
  if (typeof window === 'undefined') return '';
  const explicit = process.env.NEXT_PUBLIC_WS_URL;
  let origin = explicit || '';
  if (!origin) {
    const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
    origin = api.replace(/^http/, 'ws');
  }
  const token = getToken() || '';
  const q = new URLSearchParams({ token, matter_id: matterId, doc_id: docId, branch_id: branchId });
  return `${origin}/api/ws?${q.toString()}`;
}
