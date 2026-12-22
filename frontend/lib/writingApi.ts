// Client for the server-side AI writing check (POST /api/writing/check).
// API keys stay on the backend; this file only ever sees sanitized issue data.
import { getToken, isDemoForced } from './api';
import type { GrammarIssue, IssueCategory } from './grammar';

export type WritingCheckResult = {
  issues: GrammarIssue[];
  provider: string;
  model: string;
  fallback: boolean;
  notice: string | null;
  latencyMs: number;
};

const CATEGORIES: IssueCategory[] = ['Correctness', 'Clarity', 'Engagement', 'Delivery'];
const SEVERITIES: GrammarIssue['severity'][] = ['high', 'medium', 'low'];
const AI_TIMEOUT_MS = 25000;

const localFallback = (notice: string | null, started: number): WritingCheckResult => ({
  issues: [],
  provider: 'local',
  model: 'local-rules',
  fallback: true,
  notice,
  latencyMs: Math.max(0, Math.round(performance.now() - started)),
});

function normaliseIssue(raw: unknown, idx: number): GrammarIssue | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.original !== 'string' || !r.original ||
    typeof r.offset !== 'number' || typeof r.length !== 'number' ||
    typeof r.replacement !== 'string'
  ) {
    return null;
  }
  const category = CATEGORIES.includes(r.category as IssueCategory) ? (r.category as IssueCategory) : 'Clarity';
  const severity = SEVERITIES.includes(r.severity as GrammarIssue['severity'])
    ? (r.severity as GrammarIssue['severity'])
    : 'medium';
  const rule = typeof r.rule === 'string' && r.rule ? r.rule : 'ai-suggestion';
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `ai-${idx}-${r.offset}-${rule}`,
    category,
    rule,
    message: typeof r.message === 'string' && r.message ? r.message : 'Writing suggestion',
    explanation: typeof r.explanation === 'string' ? r.explanation : '',
    offset: r.offset,
    length: r.length,
    original: r.original,
    replacement: r.replacement,
    severity,
    fixable: !!r.fixable && r.replacement !== r.original,
    source: 'ai',
  };
}

/**
 * Ask the backend to analyse the document. Never throws for network/HTTP failures:
 * returns a `provider: "local"` result so the browser rule engine remains the fallback.
 * Aborts from `signal` are re-thrown so stale requests can be ignored cleanly.
 */
export async function requestWritingCheck(text: string, signal?: AbortSignal): Promise<WritingCheckResult> {
  const started = performance.now();
  if (isDemoForced()) return localFallback(null, started);
  const token = getToken();
  if (!token || token.startsWith('demo-')) {
    return localFallback('Offline local assistant active — grammar, legal clarity, delivery and structure checks run in your browser. Sign in with an AI-configured account for model-assisted review.', started);
  }
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch('/api/writing/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text }),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return localFallback('AI writing analysis needs a firm sign-in. Using local rules.', started);
      }
      const err = (data?.error || data?.detail || {}) as { message?: string };
      if (res.status === 429) {
        return localFallback(err.message || 'Too many writing checks right now. Using local rules.', started);
      }
      return localFallback(err.message || 'AI writing analysis is unavailable. Using local rules.', started);
    }
    const rawIssues = Array.isArray(data?.issues) ? (data!.issues as unknown[]) : [];
    const issues = rawIssues
      .map((raw, idx) => normaliseIssue(raw, idx))
      .filter((i): i is GrammarIssue => i !== null);
    return {
      issues,
      provider: typeof data?.provider === 'string' ? data.provider : 'local',
      model: typeof data?.model === 'string' ? data.model : 'local-rules',
      fallback: !!data?.fallback || data?.provider === 'local',
      notice: typeof data?.notice === 'string' ? data.notice : null,
      latencyMs: Math.max(0, Math.round(performance.now() - started)),
    };
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return localFallback('AI service unreachable — offline local rules are checking grammar, legal clarity, delivery and structure.', started);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
