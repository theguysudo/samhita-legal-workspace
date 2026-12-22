'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessLevel,
  ActivityItem,
  AI_PROPOSALS,
  ArchiveItem,
  Block,
  Branch,
  Comment,
  DEMO_CONTEXT,
  DEMO_PASSWORD,
  FindingValue,
  Matter,
  Role,
  SEED_ACTIVITY,
  SEED_BRANCHES,
  SEED_COMMENTS,
  SEED_FILES,
  SEED_FINDINGS,
  SEED_REVISIONS,
  SEED_TEAM,
  SeedFile,
  TeamMember,
  USERS,
  User,
  MATTERS,
  blockText,
  htmlToRuns,
} from './demo';
import { api, ApiFailure, clearAuth, getStoredUser, getToken, isDemoForced, probeBackend, storeAuth } from './api';
import { DEFAULT_WORKSPACE_CONFIG, type WorkspaceConfig } from './workspaceConfig';

export type AiStatus = 'queued' | 'running' | 'failed' | 'waiting_review' | 'completed' | 'cancelled' | 'stale' | 'rejected' | 'blocked';
export type AiScenario = 'NORMAL' | 'DELAYED_RESULT' | 'DUPLICATE_RESULT' | 'CANCELLED' | 'RETRY_OLD_REPLY' | 'ACCESS_REMOVED' | 'CONTEXT_REMOVED' | 'FAILED';

export type AiRequest = {
  id: string;
  scenario: AiScenario;
  attempt: number;
  attemptToken: number;
  status: AiStatus;
  matterId: string;
  docId: string;
  branchId: string;
  blockId: string;
  start: number;
  end: number;
  selection: string;
  instruction: string;
  inputRev: number;
  inputRevId: string;
  inputTextHash: string;
  contextVersion: number;
  proposed?: string;
  proposalId?: string;
  deliveredProposals: string[];
  statusNote: string;
  log: { at: number; text: string; tone?: 'ok' | 'warn' | 'bad' }[];
  feedback?: 'up' | 'down';
  createdAt: number;
  appliedRevId?: string;
  requesterId: string;
};

export type MergeResolution = { conflictId: string; choice: 'ours' | 'theirs' | 'both' | 'custom'; custom?: string; reason: string; by: string; at: string };

export type MergeConflict = {
  id: string;
  blockId: string;
  kind: 'text' | 'delete-vs-edit';
  clauseLabel: string;
  base?: Block;
  ours?: Block;
  theirs?: Block;
};

export type MergePreview = {
  id: string;
  docId: string;
  targetBranchId: string;
  sourceBranchId: string;
  baseRevId: string;
  baseRev: number;
  oursRevId: string;
  oursRev: number;
  theirsRevId: string;
  theirsRev: number;
  conflicts: MergeConflict[];
  mergedBlocks: Block[];
  resolutions: MergeResolution[];
  openComments: { id: string; blockId: string | null; quote: string; body: string; author: string; locationUnresolved: boolean }[];
  combinedHash: string;
  reviewRequestId: string;
  createdAt: number;
  createdBy: string;
  status: 'open' | 'approved' | 'merged' | 'superseded';
};

export type Approval = {
  id: string;
  previewId: string;
  reviewRequestId: string;
  docId: string;
  targetBranchId: string;
  sourceBranchId: string;
  baseRevId: string;
  oursRevId: string;
  oursRev: number;
  theirsRevId: string;
  theirsRev: number;
  combinedHash: string;
  approvedBy: string;
  approvedAt: number;
  status: 'active' | 'stale' | 'merged';
  staleReason?: string;
};

export type ReviewRequest = {
  id: string;
  docId: string;
  title: string;
  description: string;
  targetBranchId: string;
  sourceBranchId: string;
  targetRevId: string;
  sourceRevId: string;
  status: 'Draft' | 'In Review' | 'Changes Requested' | 'Approved' | 'Merged';
  requestedBy: string;
  requestedAt: number;
  previewId?: string;
  approvalId?: string;
  mergedRevId?: string;
  mergedAt?: number;
};

export type MergeRecord = {
  id: string;
  docId: string;
  previewId: string;
  approvalId: string;
  targetBranchId: string;
  sourceBranchId: string;
  mergedRevId: string;
  mergedRev: number;
  parents: { target: { revId: string; rev: number }; source: { revId: string; rev: number } };
  baseRev: number;
  combinedHash: string;
  mergedBy: string;
  mergedAt: number;
};

export type Invitation = {
  id: string;
  token: string;
  matterId: string;
  email: string;
  role: Role;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
  usedBy?: string;
  revoked?: boolean;
};

export type Toast = { id: string; tone: 'ok' | 'warn' | 'bad' | 'info'; title: string; body?: string };

export type State = {
  files: SeedFile[];
  comments: Comment[];
  findings: FindingValue[];
  branches: Branch[];
  revisions: BranchRevision[];
  team: TeamMember[];
  activity: ActivityItem[];
  context: Record<string, { text: string; source: string; version: number; deleted?: boolean; editedBy?: string }[]>;
  contextVersion: Record<string, number>;
  ai: AiRequest[];
  previews: MergePreview[];
  approvals: Approval[];
  reviewRequests: ReviewRequest[];
  merges: MergeRecord[];
  invitations: Invitation[];
  branchesVersion: number;
};

export type BranchRevision = {
  id: string;
  branchId: string;
  docId: string;
  rev: number;
  authorId: string;
  note: string;
  parents: string[];
  blocks: Block[];
  created: number;
  kind: 'import' | 'edit' | 'branch' | 'restore' | 'merge' | 'ai_accept' | 'ai_undo' | 'resolution';
};

const STORAGE_KEY = 'samhita_state_v4';
const SESSION_KEY = 'samhita_session_v1';

const nowStr = () =>
  new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ',');

export function hashText(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12);
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function mergeWorkspaceConfig(raw: Partial<WorkspaceConfig> | null | undefined): WorkspaceConfig {
  if (!raw || typeof raw !== 'object' || !raw.features) return DEFAULT_WORKSPACE_CONFIG;
  return {
    workspace_name: raw.workspace_name || DEFAULT_WORKSPACE_CONFIG.workspace_name,
    welcome_note: raw.welcome_note || '',
    features: { ...DEFAULT_WORKSPACE_CONFIG.features, ...raw.features },
    custom_features: Array.isArray(raw.custom_features) ? raw.custom_features : [],
    feature_catalog: Array.isArray(raw.feature_catalog) && raw.feature_catalog.length ? raw.feature_catalog : DEFAULT_WORKSPACE_CONFIG.feature_catalog,
  };
}

/** Build a workspace User from a backend login/me payload, keeping local demo fields where useful. */
function backendToUser(raw: unknown, fallback?: User | null): User | null {
  const r = (raw || {}) as Record<string, unknown>;
  if (!r.id && !r.email) return fallback || null;
  const email = String(r.email || fallback?.email || '').toLowerCase();
  const base = fallback || USERS.find((x) => x.id === r.id || x.email.toLowerCase() === email) || null;
  const name = String(r.name || base?.name || email || r.username || 'Workspace user');
  const parts = name.trim().split(/\s+/);
  const rawMatters = Array.isArray(r.matters) ? r.matters : null;
  const matters = rawMatters
    ? rawMatters.map((m) => (typeof m === 'string' ? m : String((m as { id?: string })?.id || ''))).filter(Boolean)
    : base?.matters || [];
  return {
    id: String(r.id || base?.id || `u-${email}`),
    name,
    first: parts[0] || name,
    email,
    role: ((r.role || base?.role || 'editor') as Role),
    firm_id: String(r.firm_id || base?.firm_id || ''),
    firm: base?.firm || '',
    title: String(base?.title || r.designation || r.role || 'Member'),
    matters,
    username: String(r.username || base?.username || email.split('@')[0]),
    password: base?.password || '',
    designation: String(r.designation || base?.designation || ''),
    accessLevel: ((r.access_level || base?.accessLevel || 'standard') as AccessLevel),
    powers: base?.powers || 'Workspace access',
    isAdmin: Boolean(r.is_admin || base?.isAdmin),
  };
}

function initialState(): State {
  const rev1: BranchRevision = {
    id: 'rev-main-1',
    branchId: 'br-main',
    docId: 'doc-agreement',
    rev: 1,
    authorId: 'A-PARTNER',
    note: 'Import of first Sahyadri agreement (source V1).',
    parents: [],
    blocks: clone(SEED_FILES[0].blocks),
    created: Date.parse('2027-06-14T10:00:00+05:30'),
    kind: 'import',
  };
  const main: Branch = {
    id: 'br-main',
    doc_id: 'doc-agreement',
    name: 'main',
    head_rev: 1,
    parent_rev: null,
    author_id: 'A-PARTNER',
    state: 'Draft',
    updated: '14 June 2027',
    note: 'Source V1 imported as the starting draft.',
    base_branch: undefined,
  };
  return {
    files: clone(SEED_FILES),
    comments: clone(SEED_COMMENTS),
    findings: clone(SEED_FINDINGS),
    branches: [main],
    revisions: [rev1],
    team: clone(SEED_TEAM),
    activity: clone(SEED_ACTIVITY),
    context: Object.fromEntries(
      Object.entries(DEMO_CONTEXT).map(([k, v]) => [k, v.map((c) => ({ ...c, version: 1 }))]),
    ),
    contextVersion: { 'A-ACQ-001': 1, 'B-MATTER-001': 1 },
    ai: [],
    previews: [],
    approvals: [],
    reviewRequests: [],
    merges: [],
    invitations: [
      { id: 'inv-seed-1', token: 'kabir-invite-2027', matterId: 'A-ACQ-001', email: 'kabir@reviewer.example', role: 'invited_reviewer', createdBy: 'A-PARTNER', createdAt: Date.parse('2027-06-17T09:00:00+05:30'), expiresAt: Date.parse('2027-06-18T09:00:00+05:30'), usedAt: Date.parse('2027-06-17T11:20:00+05:30'), usedBy: 'A-REVIEWER' },
    ],
    branchesVersion: 1,
  };
}

function loadState(): State {
  if (typeof window === 'undefined') return initialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return initialState();
    const parsed = JSON.parse(raw) as State;
    if (!parsed.files || !parsed.branches) return initialState();
    return parsed;
  } catch {
    return initialState();
  }
}

type Ctx = {
  ready: boolean;
  backendOnline: boolean;
  demoMode: boolean;
  user: User | null;
  state: State;
  users: User[];
  matters: Matter[];
  workspaceConfig: WorkspaceConfig;
  refreshWorkspace: () => Promise<void>;
  setWorkspaceConfig: React.Dispatch<React.SetStateAction<WorkspaceConfig>>;
  login: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  adminLogin: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  resetDemo: () => void;
  canSeeMatter: (matterId: string) => boolean;
  isMember: (matterId: string, userId?: string) => boolean;
  roleIn: (matterId: string, userId?: string) => Role | null;
  myMatters: () => Matter[];
  getMatter: (id: string) => Matter | undefined;
  updateState: (fn: (s: State) => State) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  toasts: Toast[];
  dismissToast: (id: string) => void;
  logActivity: (matterId: string, action: string, detail: string, kind: ActivityItem['kind'], actorId?: string) => void;
  // doc helpers
  getDoc: (docId: string) => SeedFile | undefined;
  branchHead: (branchId: string) => BranchRevision | undefined;
  branchBlocks: (branchId: string) => Block[];
  saveRevision: (opts: { branchId: string; blocks: Block[]; note: string; kind?: BranchRevision['kind']; authorId?: string; extraParents?: string[]; markReview?: boolean }) => BranchRevision | null;
  // team
  removeMember: (matterId: string, userId: string) => void;
  setMemberRole: (matterId: string, userId: string, role: Role) => void;
  addMember: (matterId: string, userId: string, role: Role) => void;
  createInvite: (matterId: string, email: string, role: Role, ttlHours: number) => Invitation | null;
  acceptInvite: (token: string) => { ok: boolean; error?: string; matterId?: string };
  // AI
  startAi: (opts: { scenario: AiScenario; docId: string; branchId: string; blockId: string; start: number; end: number; selection: string; instruction: string }) => string | null;
  cancelAi: (id: string) => void;
  retryAi: (id: string) => void;
  acceptAi: (id: string) => { ok: boolean; error?: string };
  rejectAi: (id: string) => void;
  feedbackAi: (id: string, fb: 'up' | 'down') => void;
  undoAi: (id: string) => void;
  clearAi: (id: string) => void;
  // context
  setContext: (matterId: string, next: { text: string; source: string }[]) => void;
  contextOf: (matterId: string) => { text: string; source: string; version: number; deleted?: boolean; editedBy?: string }[];
  // files
  importReplacement: (matterId: string, name: string, kind: 'docx' | 'pdf', blocks: Block[], sourceId?: string) => SeedFile;
  archiveFile: (fileId: string) => void;
  ensureDocBranch: (docId: string) => void;
  // assistant / automation helpers
  createDocument: (opts: { title: string; matterId: string; content?: string }) => string | null;
  appendTextToDoc: (docId: string, text: string) => boolean;
  // after access removal hook
  afterRevoke?: (userId: string, matterId: string) => void;
  setAfterRevoke: (fn: ((userId: string, matterId: string) => void) | undefined) => void;
};

const SamhitaContext = createContext<Ctx | null>(null);

export function useSamhita(): Ctx {
  const ctx = useContext(SamhitaContext);
  if (!ctx) throw new Error('useSamhita must be used inside SamhitaProvider');
  return ctx;
}

export function SamhitaProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>(() => initialState());
  const [user, setUser] = useState<User | null>(null);
  const [backendOnline, setBackendOnline] = useState(false);
  const [demoMode, setDemoMode] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [workspaceConfig, setWorkspaceConfig] = useState<WorkspaceConfig>(DEFAULT_WORKSPACE_CONFIG);
  const [extraUsers, setExtraUsers] = useState<User[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const afterRevokeRef = useRef<((userId: string, matterId: string) => void) | undefined>(undefined);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>[]>>({});

  const refreshWorkspace = useCallback(async () => {
    try {
      const res = await api<Partial<WorkspaceConfig>>('/workspace/config', { timeoutMs: 3000, silent: true });
      setWorkspaceConfig(mergeWorkspaceConfig(res));
    } catch {
      /* keep current/default configuration when offline or demo-forced */
    }
  }, []);

  // Load persisted state + session + probe backend on mount
  useEffect(() => {
    const s = loadState();
    setState(s);
    stateRef.current = s;
    void refreshWorkspace();
    try {
      const sess = localStorage.getItem(SESSION_KEY);
      if (sess) {
        const parsed = JSON.parse(sess) as { userId: string; token?: string; user?: unknown };
        const stored = parsed.user && typeof parsed.user === 'object' ? (parsed.user as User) : null;
        const local = USERS.find((x) => x.id === parsed.userId) || stored;
        const u = local || null;
        if (u) {
          setUser(u);
          if (!USERS.some((x) => x.id === u.id)) setExtraUsers([u]);
        }
        if (parsed.token && !parsed.token.startsWith('demo-')) {
          storeAuth(parsed.token, parsed.user || u);
          void api<{ user?: unknown; workspace?: Partial<WorkspaceConfig> }>('/auth/me', { timeoutMs: 3000, silent: true })
            .then((me) => {
              if (me?.workspace) setWorkspaceConfig(mergeWorkspaceConfig(me.workspace));
              const mu = backendToUser(me?.user, u);
              if (mu) {
                setUser(mu);
                if (!USERS.some((x) => x.id === mu.id)) setExtraUsers((prev) => [...prev.filter((x) => x.id !== mu.id), mu]);
                localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: mu.id, token: parsed.token, user: mu }));
              }
            })
            .catch(() => { /* keep cached session */ });
        }
      }
    } catch {
      /* ignore */
    }
    probeBackend().then((ok) => {
      setBackendOnline(ok);
      setDemoMode(!ok || isDemoForced());
      if (ok) void refreshWorkspace();
      setReady(true);
    });
  }, [refreshWorkspace]);

  // Cross-tab sync for demo mode: Maya's removal in one tab reaches Nisha's open tab (and reconnecting offline edit).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as State;
        if (parsed.files && parsed.branches && parsed.team) {
          stateRef.current = parsed;
          setState(parsed);
        }
      } catch {
        /* ignore malformed */
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Persist state
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* quota */
    }
  }, [state, ready]);

  const updateState = useCallback((fn: (s: State) => State) => {
    setState((prev) => {
      const next = fn(prev);
      stateRef.current = next;
      return next;
    });
  }, []);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 5200);
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((prev) => prev.filter((x) => x.id !== id)), []);

  const login = useCallback(async (identifier: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    const id = (identifier || '').trim().toLowerCase();
    if (!id || !password) return { ok: false, error: 'Enter your username and password.' };
    const local = USERS.find((x) => x.username.toLowerCase() === id || x.email.toLowerCase() === id)
      || extraUsers.find((x) => x.username.toLowerCase() === id || x.email.toLowerCase() === id)
      || null;

    const storeSessionUser = (finalUser: User, token: string) => {
      storeAuth(token, finalUser);
      localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: finalUser.id, token, user: finalUser }));
      if (!USERS.some((x) => x.id === finalUser.id)) {
        setExtraUsers((prev) => [...prev.filter((x) => x.id !== finalUser.id), finalUser]);
      }
      setUser(finalUser);
    };

    if (local) {
      if (local.password !== password) {
        // A password may have been changed in the Admin panel while this demo account stayed cached locally.
        if (!isDemoForced()) {
          try {
            const res = await api<{ access_token?: string; token?: string; user?: unknown }>('/auth/login', {
              body: { email: local.username || local.email, password },
              timeoutMs: 3000,
              silent: true,
            });
            const token = (res?.access_token || res?.token) as string | undefined;
            if (token) {
              let merged = backendToUser(res.user, local) as User;
              let workspace: Partial<WorkspaceConfig> | undefined;
              try {
                const me = await api<{ user?: unknown; workspace?: Partial<WorkspaceConfig> }>('/auth/me', { timeoutMs: 3000, silent: true });
                merged = (backendToUser(me.user, merged) || merged) as User;
                workspace = me.workspace;
              } catch { /* ignore */ }
              if (workspace) setWorkspaceConfig(mergeWorkspaceConfig(workspace));
              setBackendOnline(true);
              setDemoMode(false);
              storeSessionUser(merged, token);
              void refreshWorkspace();
              return { ok: true };
            }
          } catch {
            /* fall through to the local-password error */
          }
        }
        return { ok: false, error: 'Incorrect password for this account. Check the demo credential directory below.' };
      }
      let finalUser: User = local;
      let token = `demo-${local.id}`;
      // Optionally obtain a real backend JWT when the seeded backend is reachable.
      if (!isDemoForced()) {
        try {
          const res = await api<{ access_token?: string; token?: string; user?: unknown }>('/auth/login', {
            body: { email: local.username || local.email, password: DEMO_PASSWORD },
            timeoutMs: 3000,
            silent: true,
          });
          const got = (res?.access_token || res?.token) as string | undefined;
          if (got) {
            token = got;
            finalUser = (backendToUser(res.user, local) || local) as User;
            let workspace: Partial<WorkspaceConfig> | undefined;
            try {
              const me = await api<{ user?: unknown; workspace?: Partial<WorkspaceConfig> }>('/auth/me', { timeoutMs: 3000, silent: true });
              finalUser = (backendToUser(me.user, finalUser) || finalUser) as User;
              workspace = me.workspace;
            } catch { /* ignore */ }
            if (workspace) setWorkspaceConfig(mergeWorkspaceConfig(workspace));
            setBackendOnline(true);
            setDemoMode(false);
          }
        } catch {
          // backend not up or seeded password differs → keep the local demo session
        }
      }
      storeSessionUser(finalUser, token);
      void refreshWorkspace();
      return { ok: true };
    }

    // Unknown local handle: try the live backend (admin-created accounts live there).
    if (!isDemoForced()) {
      try {
        const res = await api<{ access_token?: string; token?: string; user?: unknown }>('/auth/login', {
          body: { email: id, password },
          timeoutMs: 4000,
          silent: true,
        });
        const token = (res?.access_token || res?.token) as string | undefined;
        if (token) {
          let finalUser = backendToUser(res.user, null);
          if (finalUser) {
            try {
              const me = await api<{ user?: unknown; workspace?: Partial<WorkspaceConfig> }>('/auth/me', { timeoutMs: 3000, silent: true });
              finalUser = backendToUser(me.user, finalUser) || finalUser;
              if (me.workspace) setWorkspaceConfig(mergeWorkspaceConfig(me.workspace));
            } catch { /* ignore */ }
            setBackendOnline(true);
            setDemoMode(false);
            storeSessionUser(finalUser, token);
            void refreshWorkspace();
            return { ok: true };
          }
        }
      } catch (e) {
        const msg = e instanceof ApiFailure && e.status !== 0 ? e.message : '';
        if (msg) return { ok: false, error: msg };
      }
    }
    return { ok: false, error: 'No employee account matches that username.' };
  }, [extraUsers, refreshWorkspace]);

  /** Dedicated administrator portal login — only a backend-verified is_admin account can succeed. */
  const adminLogin = useCallback(async (identifier: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    const ident = (identifier || '').trim();
    if (!ident || !password) return { ok: false, error: 'Enter your administrator username or email and password.' };
    if (isDemoForced()) return { ok: false, error: 'The admin portal requires the live backend on localhost:8000.' };
    try {
      const res = await api<{ access_token?: string; token?: string; user?: unknown }>('/admin/auth/login', {
        body: { identifier: ident, password },
        timeoutMs: 6000,
        silent: true,
      });
      const token = (res?.access_token || res?.token) as string | undefined;
      let finalUser = backendToUser(res?.user, null);
      if (!token || !finalUser || !finalUser.isAdmin) {
        return { ok: false, error: 'Invalid administrator credentials.' };
      }
      try {
        const me = await api<{ user?: unknown; workspace?: Partial<WorkspaceConfig> }>('/auth/me', { timeoutMs: 3000, silent: true });
        finalUser = backendToUser(me.user, finalUser) || finalUser;
        if (me.workspace) setWorkspaceConfig(mergeWorkspaceConfig(me.workspace));
      } catch { /* the admin token is valid; /auth/me is only profile enrichment */ }
      const verified = finalUser;
      storeAuth(token, verified);
      localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: verified.id, token, user: verified }));
      setExtraUsers((prev) => [...prev.filter((x) => x.id !== verified.id), verified]);
      setBackendOnline(true);
      setDemoMode(false);
      setUser(verified);
      void refreshWorkspace();
      return { ok: true };
    } catch (e) {
      const msg = e instanceof ApiFailure && e.status !== 0 ? e.message : '';
      return { ok: false, error: msg || 'Invalid administrator credentials.' };
    }
  }, [refreshWorkspace]);

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    clearAuth();
    setUser(null);
    Object.values(timers.current).flat().forEach(clearTimeout);
    timers.current = {};
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = initialState();
    setState(fresh);
    stateRef.current = fresh;
    toast({ tone: 'info', title: 'Demo data reset', body: 'Users, permissions, documents, branches and the Archive are back to the seeded state.' });
  }, [toast]);

  const isMember = useCallback(
    (matterId: string, userId?: string) => {
      const uid = userId ?? userRef.current?.id;
      if (!uid) return false;
      if (userRef.current?.isAdmin && (!userId || userId === userRef.current.id)) return true;
      return stateRef.current.team.some((m) => m.matter_id === matterId && m.user_id === uid && m.status === 'Active');
    },
    [],
  );

  const canSeeMatter = useCallback((matterId: string) => isMember(matterId), [isMember]);

  const roleIn = useCallback(
    (matterId: string, userId?: string): Role | null => {
      const uid = userId ?? userRef.current?.id;
      if (!uid) return null;
      if (userRef.current?.isAdmin && (!userId || userId === userRef.current.id)) return 'partner';
      const m = stateRef.current.team.find((x) => x.matter_id === matterId && x.user_id === uid && x.status === 'Active');
      return m ? m.role : null;
    },
    [],
  );

  const myMatters = useCallback(() => {
    const uid = userRef.current?.id;
    if (!uid) return [];
    if (userRef.current?.isAdmin) return MATTERS;
    return MATTERS.filter((m) => stateRef.current.team.some((t) => t.matter_id === m.id && t.user_id === uid && t.status === 'Active'));
  }, []);

  const getMatter = useCallback((id: string) => MATTERS.find((m) => m.id === id), []);

  const logActivity = useCallback((matterId: string, action: string, detail: string, kind: ActivityItem['kind'], actorId?: string) => {
    const actor = USERS.find((u) => u.id === (actorId || userRef.current?.id)) || USERS[0];
    const item: ActivityItem = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      at: nowStr(),
      actor: actor.name,
      actor_id: actor.id,
      action,
      detail,
      kind,
      matterId,
    };
    setState((prev) => {
      const next = { ...prev, activity: [item, ...prev.activity] };
      stateRef.current = next;
      return next;
    });
  }, []);

  const getDoc = useCallback((docId: string) => stateRef.current.files.find((f) => f.id === docId), []);

  const branchHead = useCallback((branchId: string) => {
    const s = stateRef.current;
    const br = s.branches.find((b) => b.id === branchId);
    if (!br) return undefined;
    const head = s.revisions.find((r) => r.id === br.head_id);
    if (head) return head;
    // legacy: find latest revision on branch
    const revs = s.revisions.filter((r) => r.branchId === branchId).sort((a, b) => b.rev - a.rev);
    return revs[0];
  }, []);

  const branchBlocks = useCallback(
    (branchId: string) => {
      const head = branchHead(branchId);
      return head ? head.blocks : [];
    },
    [branchHead],
  );

  const saveRevision = useCallback(
    (opts: { branchId: string; blocks: Block[]; note: string; kind?: BranchRevision['kind']; authorId?: string; extraParents?: string[]; markReview?: boolean }) => {
      const s = stateRef.current;
      const br = s.branches.find((b) => b.id === opts.branchId);
      if (!br) return null;
      const head = branchHead(opts.branchId);
      const authorId = opts.authorId || userRef.current?.id || 'A-EDITOR-1';
      if (!head) return null;
      const rev: BranchRevision = {
        id: `rev-${br.id}-${head.rev + 1}-${Math.random().toString(36).slice(2, 6)}`,
        branchId: br.id,
        docId: br.doc_id,
        rev: head.rev + 1,
        authorId,
        note: opts.note,
        parents: [head.id, ...(opts.extraParents || [])],
        blocks: clone(opts.blocks),
        created: Date.now(),
        kind: opts.kind || 'edit',
      };
      setState((prev) => {
        const next: State = {
          ...prev,
          revisions: [...prev.revisions, rev],
          branches: prev.branches.map((b) =>
            b.id === br.id
              ? {
                  ...b,
                  head_rev: rev.rev,
                  head_id: rev.id,
                  author_id: authorId,
                  updated: nowStr(),
                  note: opts.note,
                  state: opts.markReview ? 'In Review' : b.state === 'Approved' || b.state === 'Merged' || b.state === 'Changes Requested' || b.state === 'In Review' ? 'Draft' : b.state,
                }
              : b,
          ),
        };
        stateRef.current = next;
        return next;
      });
      return rev;
    },
    [branchHead],
  );

  // Team management (partner only, checked by caller UI + here)
  const removeMember = useCallback(
    (matterId: string, userId: string) => {
      const actor = userRef.current;
      const s = stateRef.current;
      const m = MATTERS.find((x) => x.id === matterId);
      if (!actor || !m || actor.role !== 'partner') return;
      if (!isMember(matterId, actor.id)) return;
      if (userId === actor.id) return;
      setState((prev) => {
        const next = {
          ...prev,
          team: prev.team.map((t) => (t.matter_id === matterId && t.user_id === userId ? { ...t, status: 'Removed' as const } : t)),
        };
        stateRef.current = next;
        return next;
      });
      logActivity(matterId, 'Access removed', `${USERS.find((u) => u.id === userId)?.name || userId} removed from ${m.name}. Open tabs and reconnects now receive a denial.`, 'access', actor.id);
      const cb = afterRevokeRef.current;
      if (cb) cb(userId, matterId);
    },
    [isMember, logActivity],
  );

  const setMemberRole = useCallback(
    (matterId: string, userId: string, role: Role) => {
      const actor = userRef.current;
      if (!actor || actor.role !== 'partner' || !isMember(matterId, actor.id)) return;
      if (userId === actor.id) return;
      setState((prev) => {
        const next = {
          ...prev,
          team: prev.team.map((t) => (t.matter_id === matterId && t.user_id === userId ? { ...t, role } : t)),
        };
        stateRef.current = next;
        return next;
      });
      logActivity(matterId, 'Role changed', `${USERS.find((u) => u.id === userId)?.name || userId} is now ${role.replace('_', ' ')}.`, 'access', actor.id);
    },
    [isMember, logActivity],
  );

  const addMember = useCallback(
    (matterId: string, userId: string, role: Role) => {
      setState((prev) => {
        const exists = prev.team.find((t) => t.matter_id === matterId && t.user_id === userId);
        const team = exists
          ? prev.team.map((t) => (t.matter_id === matterId && t.user_id === userId ? { ...t, role, status: 'Active' as const } : t))
          : [...prev.team, { user_id: userId, matter_id: matterId, role, status: 'Active' as const, added: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) }];
        const next = { ...prev, team };
        stateRef.current = next;
        return next;
      });
    },
    [],
  );

  const createInvite = useCallback(
    (matterId: string, email: string, role: Role, ttlHours: number): Invitation | null => {
      const actor = userRef.current;
      if (!actor || actor.role !== 'partner' || !isMember(matterId, actor.id)) return null;
      const token = `inv-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
      const inv: Invitation = {
        id: `inv-${Date.now()}`,
        token,
        matterId,
        email: email.trim().toLowerCase(),
        role,
        createdBy: actor.id,
        createdAt: Date.now(),
        expiresAt: Date.now() + Math.max(1, ttlHours) * 3600 * 1000,
      };
      updateState((prev) => ({ ...prev, invitations: [inv, ...prev.invitations] }));
      logActivity(matterId, 'Invitation created', `Single-use link for ${inv.email} as ${role.replace('_', ' ')}. Expires in ${ttlHours}h.`, 'access', actor.id);
      return inv;
    },
    [isMember, logActivity, updateState],
  );

  const acceptInvite = useCallback(
    (token: string): { ok: boolean; error?: string; matterId?: string } => {
      const actor = userRef.current;
      if (!actor) return { ok: false, error: 'Sign in to accept this invitation.' };
      const inv = stateRef.current.invitations.find((i) => i.token === token);
      if (!inv) return { ok: false, error: 'This invitation link is not valid.' };
      if (inv.revoked) return { ok: false, error: 'This invitation was revoked.' };
      if (inv.usedAt) return { ok: false, error: 'This invitation was already used. Invitation links work only once.' };
      if (Date.now() > inv.expiresAt) return { ok: false, error: 'This invitation has expired. Ask a partner for a fresh link.' };
      if (inv.email !== actor.email.toLowerCase()) return { ok: false, error: `This invitation was issued to ${inv.email}. Sign in with that account to accept.` };
      updateState((prev) => {
        const exists = prev.team.find((t) => t.matter_id === inv.matterId && t.user_id === actor.id);
        const team = exists
          ? prev.team.map((t) => (t.matter_id === inv.matterId && t.user_id === actor.id ? { ...t, role: inv.role, status: 'Active' as const } : t))
          : [...prev.team, { user_id: actor.id, matter_id: inv.matterId, role: inv.role, status: 'Active' as const, added: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }), invited_by: inv.createdBy }];
        return {
          ...prev,
          team,
          invitations: prev.invitations.map((i) => (i.id === inv.id ? { ...i, usedAt: Date.now(), usedBy: actor.id } : i)),
        };
      });
      logActivity(inv.matterId, 'Invitation accepted', `${actor.name} joined with role ${inv.role.replace('_', ' ')}. The link is now spent.`, 'access', actor.id);
      return { ok: true, matterId: inv.matterId };
    },
    [logActivity, updateState],
  );

  // ---------- AI ----------
  const buildProposal = (docId: string, blockId: string, selection: string): string => {
    const list = AI_PROPOSALS[blockId];
    if (list && list.length) return list[0];
    return selection.replace(/\bshall not exceed\b/i, 'is limited to').replace(/\bshall\b/g, 'must');
  };

  const pushAiLog = (id: string, text: string, tone?: 'ok' | 'warn' | 'bad') => {
    updateState((prev) => ({
      ...prev,
      ai: prev.ai.map((r) => (r.id === id ? { ...r, log: [...r.log, { at: Date.now(), text, tone }] } : r)),
    }));
  };

  const schedule = (key: string, fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current[key] = (timers.current[key] || []).filter((x) => x !== t);
      fn();
    }, ms);
    timers.current[key] = [...(timers.current[key] || []), t];
  };

  /** Called by timers. Checks current access / version / attempt / cancel state. */
  const deliverReply = (reqId: string, attemptToken: number, proposedText: string, opts: { fail?: boolean; duplicate?: boolean } = {}) => {
    const s = stateRef.current;
    const req = s.ai.find((r) => r.id === reqId);
    if (!req) return;
    const actor = USERS.find((u) => u.id === req.requesterId);
    // 1. attempt identity
    if (attemptToken !== req.attemptToken) {
      pushAiLog(reqId, `Old reply from attempt ${Math.ceil(attemptToken / 100)} discarded (current attempt is ${req.attempt}).`, 'warn');
      return;
    }
    // 2. cancelled?
    if (req.status === 'cancelled') {
      pushAiLog(reqId, 'Reply arrived after cancel — discarded. Draft untouched.', 'warn');
      return;
    }
    // 3. still running/failed/queued?
    if (req.status !== 'running' && req.status !== 'failed' && req.status !== 'queued') {
      pushAiLog(reqId, `Reply ignored in state “${req.status.replace('_', ' ')}”.`, 'warn');
      return;
    }
    // 4. permission re-check
    const stillMember = s.team.some((t) => t.matter_id === req.matterId && t.user_id === req.requesterId && t.status === 'Active');
    if (!stillMember) {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === reqId
            ? { ...r, status: 'blocked', statusNote: 'Access removed — request blocked. No draft change was made.', log: [...r.log, { at: Date.now(), text: 'Permission check failed: requester is no longer a member of this matter.', tone: 'bad' }] }
            : r,
        ),
      }));
      return;
    }
    if (opts.fail) {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === reqId
            ? { ...r, status: 'failed', statusNote: 'Demo AI service returned an error (503). The current draft is unchanged.', log: [...r.log, { at: Date.now(), text: 'Demo service error (503): prepared reply failed validation.', tone: 'bad' }] }
            : r,
        ),
      }));
      return;
    }
    const proposalId = `prop-${reqId}-a${req.attempt}`;
    // 5. duplicate reply (same proposal id already delivered)
    const already = req.deliveredProposals.includes(proposalId) || req.proposalId === proposalId;
    if (already) {
      pushAiLog(reqId, `Duplicate reply received for ${proposalId} — ignored. Proposal stays single.`, 'warn');
      return;
    }
    // 6. context changed?
    const ctxVersion = s.contextVersion[req.matterId] || 1;
    if (ctxVersion !== req.contextVersion) {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: 'stale',
                proposed: proposedText,
                statusNote: 'Case context changed while the request was running. This reply used an outdated context — review the context, then run again.',
                log: [...r.log, { at: Date.now(), text: `Context version moved from v${r.contextVersion} to v${ctxVersion}; reply marked stale.`, tone: 'warn' }],
              }
            : r,
        ),
      }));
      return;
    }
    // 7. input version / selection changed?
    const branch = s.branches.find((b) => b.id === req.branchId);
    const head = branch ? s.revisions.find((r) => r.id === branch.head_id) || s.revisions.filter((r) => r.branchId === branch.id).sort((a, b) => b.rev - a.rev)[0] : undefined;
    const inputTextNow = head ? head.blocks.map((b) => b.id + ':' + blockText(b)).join('\n') : '';
    if (!head || head.id !== req.inputRevId) {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: 'stale',
                proposed: proposedText,
                statusNote: `Newer draft exists. Reply was prepared for revision ${r.inputRev}; the branch is now at revision ${head?.rev ?? '?'}. It was not applied.`,
                log: [...r.log, { at: Date.now(), text: `Input revision drifted: r${r.inputRev} → r${head?.rev ?? '?'}. Reply kept for reference only.`, tone: 'warn' }],
              }
            : r,
        ),
      }));
      return;
    }
    // 8. selection text still present?
    const block = head.blocks.find((b) => b.id === req.blockId);
    if (!block || !blockText(block).includes(req.selection)) {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: 'stale',
                proposed: proposedText,
                statusNote: 'The selected text has changed since the request started. Reply not applied — select the sentence again and re-run.',
                log: [...r.log, { at: Date.now(), text: 'Selection no longer matches the current block text.', tone: 'warn' }],
              }
            : r,
        ),
      }));
      return;
    }
    void inputTextNow;
    updateState((prev) => ({
      ...prev,
      ai: prev.ai.map((r) =>
        r.id === reqId
          ? {
              ...r,
              status: 'waiting_review',
              proposed: proposedText,
              proposalId,
              deliveredProposals: [...r.deliveredProposals, proposalId],
              statusNote: 'Proposal ready — review against the current draft before accepting.',
              log: [...r.log, { at: Date.now(), text: `Reply delivered as ${proposalId} for revision ${r.inputRev}.`, tone: 'ok' }],
            }
          : r,
      ),
    }));
  };

  const startAi = useCallback(
    (opts: { scenario: AiScenario; docId: string; branchId: string; blockId: string; start: number; end: number; selection: string; instruction: string }): string | null => {
      const actor = userRef.current;
      if (!actor) return null;
      const s = stateRef.current;
      const branch = s.branches.find((b) => b.id === opts.branchId);
      const doc = s.files.find((f) => f.id === opts.docId);
      if (!branch || !doc) return null;
      const head = branchHead(opts.branchId);
      if (!head) return null;
      if (!s.team.some((t) => t.matter_id === doc.matter_id && t.user_id === actor.id && t.status === 'Active')) return null;
      if (roleIn(doc.matter_id, actor.id) === 'invited_reviewer') return null;
      const id = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const req: AiRequest = {
        id,
        scenario: opts.scenario,
        attempt: 1,
        attemptToken: 100,
        status: 'queued',
        matterId: doc.matter_id,
        docId: opts.docId,
        branchId: opts.branchId,
        blockId: opts.blockId,
        start: opts.start,
        end: opts.end,
        selection: opts.selection,
        instruction: opts.instruction,
        inputRev: head.rev,
        inputRevId: head.id,
        inputTextHash: hashText(head.blocks.map((b) => blockText(b)).join('\n')),
        contextVersion: s.contextVersion[doc.matter_id] || 1,
        deliveredProposals: [],
        statusNote: 'Queued — waiting for the demo engine.',
        log: [{ at: Date.now(), text: `Queued for revision ${head.rev} (${opts.scenario.toLowerCase().replace(/_/g, ' ')}).`, tone: 'ok' }],
        createdAt: Date.now(),
        requesterId: actor.id,
      };
      updateState((prev) => ({ ...prev, ai: [req, ...prev.ai] }));

      const text = buildProposal(opts.docId, opts.blockId, opts.selection);
      schedule(id, () => {
        const cur = stateRef.current.ai.find((r) => r.id === id);
        if (!cur || cur.status !== 'queued') return;
        updateState((prev) => ({
          ...prev,
          ai: prev.ai.map((r) =>
            r.id === id ? { ...r, status: 'running', statusNote: 'Running — checking case context and selection…', log: [...r.log, { at: Date.now(), text: 'Request running. Context and permission re-checked.', tone: 'ok' }] } : r,
          ),
        }));
        switch (opts.scenario) {
          case 'NORMAL':
            schedule(id, () => deliverReply(id, 100, text), 1000);
            break;
          case 'DELAYED_RESULT':
            schedule(id, () => deliverReply(id, 100, text), 4200);
            break;
          case 'DUPLICATE_RESULT':
            schedule(id, () => deliverReply(id, 100, text), 900);
            schedule(id, () => deliverReply(id, 100, text), 1900);
            break;
          case 'CANCELLED':
            schedule(id, () => deliverReply(id, 100, text), 3600);
            schedule(id, () => {
              const c = stateRef.current.ai.find((r) => r.id === id);
              // auto-cancel after 1.2s so the scenario works with one click; user may also cancel manually
              if (c && c.status === 'running') cancelAiRef.current?.(id);
            }, 1200);
            break;
          case 'RETRY_OLD_REPLY':
            schedule(id, () => deliverReply(id, 100, text, { fail: true }), 900);
            schedule(id, () => deliverReply(id, 100, text), 2800);
            break;
          case 'ACCESS_REMOVED':
            schedule(id, () => {
              const r = stateRef.current.ai.find((x) => x.id === id);
              if (!r) return;
              // Scenario simulates a partner revoking the requester's access while the request waits.
              // apply the removal directly: removeMember() refuses self-removal and non-partner actors.
              updateState((prev) => ({
                ...prev,
                team: prev.team.map((t) => (t.matter_id === r.matterId && t.user_id === r.requesterId ? { ...t, status: 'Removed' as const } : t)),
              }));
              const m = MATTERS.find((x) => x.id === r.matterId);
              logActivity(r.matterId, 'Access removed', `${USERS.find((u) => u.id === r.requesterId)?.name || r.requesterId} removed from ${m?.name || r.matterId}. Open tabs and reconnects now receive a denial.`, 'access');
              const cb = afterRevokeRef.current;
              if (cb) cb(r.requesterId, r.matterId);
            }, 600);
            schedule(id, () => deliverReply(id, 100, text), 1500);
            break;
          case 'CONTEXT_REMOVED':
            schedule(id, () => {
              const r = stateRef.current.ai.find((x) => x.id === id);
              if (!r) return;
              // simulate the client correcting the case instruction while the request runs
              updateState((prev) => {
                const list = prev.context[r.matterId] || [];
                if (!list.length) return prev;
                const nextList = list.map((c, i) => (i === 0 ? { ...c, text: c.text + ' (client withdrawn this instruction)', editedBy: 'Client update', deleted: true } : c));
                return { ...prev, context: { ...prev.context, [r.matterId]: nextList }, contextVersion: { ...prev.contextVersion, [r.matterId]: (prev.contextVersion[r.matterId] || 1) + 1 } };
              });
            }, 500);
            schedule(id, () => deliverReply(id, 100, text), 1600);
            break;
          case 'FAILED':
            schedule(id, () => deliverReply(id, 100, text, { fail: true }), 1000);
            break;
        }
      }, 550);
      return id;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const removeMemberRef = useRef<typeof removeMember | null>(null);
  const acceptAiRef = useRef<((id: string) => { ok: boolean; error?: string }) | null>(null);
  const cancelAiRef = useRef<((id: string) => void) | null>(null);
  removeMemberRef.current = removeMember;

  const cancelAi = useCallback(
    (id: string) => {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === id && ['queued', 'running'].includes(r.status)
            ? { ...r, status: 'cancelled', statusNote: 'Cancelled by you. Any late reply from this attempt will be discarded.', log: [...r.log, { at: Date.now(), text: 'Request cancelled; attempt token invalidated.', tone: 'warn' }] }
            : r,
        ),
      }));
    },
    [updateState],
  );
  cancelAiRef.current = cancelAi;

  const retryAi = useCallback(
    (id: string) => {
      const cur = stateRef.current.ai.find((r) => r.id === id);
      if (!cur) return;
      if (!['failed', 'blocked'].includes(cur.status)) return;
      const newAttempt = cur.attempt + 1;
      const token = newAttempt * 100;
      const head = branchHead(cur.branchId);
      const doc = stateRef.current.files.find((f) => f.id === cur.docId);
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === id
            ? {
                ...r,
                attempt: newAttempt,
                attemptToken: token,
                status: 'queued',
                proposed: undefined,
                proposalId: undefined,
                inputRev: head?.rev ?? r.inputRev,
                inputRevId: head?.id ?? r.inputRevId,
                contextVersion: prev.contextVersion[r.matterId] || 1,
                statusNote: `Retry queued as attempt ${newAttempt}. Previous attempt’s replies will be ignored.`,
                log: [...r.log, { at: Date.now(), text: `Retry started: attempt ${newAttempt} with a new attempt token.`, tone: 'ok' }],
              }
            : r,
        ),
      }));
      schedule(id, () => {
        const c = stateRef.current.ai.find((r) => r.id === id);
        if (!c || c.status !== 'queued' || c.attemptToken !== token) return;
        updateState((prev) => ({
          ...prev,
          ai: prev.ai.map((r) => (r.id === id ? { ...r, status: 'running', statusNote: `Running attempt ${newAttempt}…`, log: [...r.log, { at: Date.now(), text: `Attempt ${newAttempt} running.`, tone: 'ok' }] } : r)),
        }));
        schedule(id, () => deliverReply(id, token, buildProposal(cur.docId, cur.blockId, cur.selection)), 1000);
      }, 500);
      void doc;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [branchHead],
  );

  const acceptAi = useCallback(
    (id: string): { ok: boolean; error?: string } => {
      const s = stateRef.current;
      const req = s.ai.find((r) => r.id === id);
      const actor = userRef.current;
      if (!req || !actor) return { ok: false, error: 'Request not found.' };
      const fail = (note: string) => {
        updateState((prev) => ({
          ...prev,
          ai: prev.ai.map((r) => (r.id === id ? { ...r, status: 'stale', statusNote: note, log: [...r.log, { at: Date.now(), text: note, tone: 'bad' }] } : r)),
        }));
        return { ok: false, error: note };
      };
      if (req.status !== 'waiting_review') return { ok: false, error: `Proposal is not awaiting review (status: ${req.status.replace('_', ' ')}).` };
      if (req.appliedRevId) return fail('This proposal was already applied. Duplicate acceptance blocked.');
      // permission re-check
      if (!s.team.some((t) => t.matter_id === req.matterId && t.user_id === actor.id && t.status === 'Active')) {
        updateState((prev) => ({
          ...prev,
          ai: prev.ai.map((r) => (r.id === id ? { ...r, status: 'blocked', statusNote: 'Access removed — proposal cannot be applied.', log: [...r.log, { at: Date.now(), text: 'Accept blocked: no current case access.', tone: 'bad' }] } : r)),
        }));
        return { ok: false, error: 'Access removed — proposal cannot be applied.' };
      }
      if (roleIn(req.matterId, actor.id) === 'invited_reviewer') return { ok: false, error: 'Invited reviewers cannot accept AI rewrites.' };
      // context re-check
      if ((s.contextVersion[req.matterId] || 1) !== req.contextVersion) {
        return fail('Case context changed since this proposal was created. Re-run the rewrite to use the current context.');
      }
      // version + selection re-check
      const br = s.branches.find((b) => b.id === req.branchId);
      const head = br ? s.revisions.find((r) => r.id === br.head_id) || s.revisions.filter((r) => r.branchId === br.id).sort((a, b) => b.rev - a.rev)[0] : undefined;
      if (!head) return fail('Branch no longer exists.');
      if (head.id !== req.inputRevId) return fail(`Newer draft exists — revision ${head.rev} is now current (proposal was for r${req.inputRev}). Re-run against the current draft.`);
      const block = head.blocks.find((b) => b.id === req.blockId);
      if (!block || !blockText(block).includes(req.selection)) return fail('The selected text changed after the request started. Select the sentence again and re-run.');
      if (!req.proposed) return fail('No proposed text to apply.');
      // apply: replace selection inside block text; preserve block type, merge formatting from first run
      const newBlocks: Block[] = head.blocks.map((b) => {
        if (b.id !== req.blockId) return b;
        const full = blockText(b);
        const idx = full.indexOf(req.selection);
        const nextText = full.slice(0, idx) + req.proposed + full.slice(idx + req.selection.length);
        const style = b.runs[0] || {};
        return { ...b, runs: [{ text: nextText, bold: style.bold, italic: style.italic }] };
      });
      const rev = saveRevision({ branchId: req.branchId, blocks: newBlocks, note: `AI rewrite accepted (${req.scenario.toLowerCase().replace(/_/g, ' ')}): “${req.instruction.slice(0, 70)}”.`, kind: 'ai_accept', authorId: actor.id });
      if (!rev) return { ok: false, error: 'Could not save the AI rewrite.' };
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === id
            ? {
                ...r,
                status: 'completed',
                appliedRevId: rev.id,
                statusNote: `Accepted — saved as revision ${rev.rev} on the selected branch (normal revision, same review rules).`,
                log: [...r.log, { at: Date.now(), text: `Accepted: created revision ${rev.rev} (${rev.id}).`, tone: 'ok' }],
              }
            : r,
        ),
      }));
      logActivity(req.matterId, 'AI rewrite accepted', `Proposal ${req.proposalId} applied as revision ${rev.rev}.`, 'ai', actor.id);
      return { ok: true };
    },
    [logActivity, roleIn, saveRevision, updateState],
  );
  acceptAiRef.current = acceptAi;

  const rejectAi = useCallback(
    (id: string) => {
      updateState((prev) => ({
        ...prev,
        ai: prev.ai.map((r) =>
          r.id === id && r.status === 'waiting_review'
            ? { ...r, status: 'rejected', statusNote: 'Rejected by reviewer. The draft was not changed.', log: [...r.log, { at: Date.now(), text: 'Proposal rejected.', tone: 'warn' }] }
            : r,
        ),
      }));
    },
    [updateState],
  );

  const feedbackAi = useCallback(
    (id: string, fb: 'up' | 'down') => {
      updateState((prev) => ({ ...prev, ai: prev.ai.map((r) => (r.id === id ? { ...r, feedback: fb } : r)) }));
    },
    [updateState],
  );

  const undoAi = useCallback(
    (id: string) => {
      const s = stateRef.current;
      const req = s.ai.find((r) => r.id === id);
      const actor = userRef.current;
      if (!req || !actor || req.status !== 'completed' || !req.appliedRevId) return;
      const applied = s.revisions.find((r) => r.id === req.appliedRevId);
      if (!applied) return;
      const prev = s.revisions.find((r) => r.id === applied.parents[0]);
      if (!prev) return;
      const br = s.branches.find((b) => b.id === req.branchId);
      const head = br ? s.revisions.find((r) => r.id === br.head_id) : undefined;
      if (!head || head.id !== applied.id) {
        toast({ tone: 'bad', title: 'Undo blocked', body: 'The branch changed after the AI revision. Undo would overwrite newer work — restore an older revision from History instead.' });
        return;
      }
      const rev = saveRevision({ branchId: req.branchId, blocks: prev.blocks, note: `Undo AI rewrite (reverts revision ${applied.rev} as a new revision).`, kind: 'ai_undo', authorId: actor.id });
      if (!rev) return;
      updateState((prevS) => ({
        ...prevS,
        ai: prevS.ai.map((r) =>
          r.id === id
            ? { ...r, statusNote: `Undone — revision ${rev.rev} restores the text from revision ${prev.rev}. Revision ${applied.rev} stays in history.`, log: [...r.log, { at: Date.now(), text: `Undo created revision ${rev.rev}.`, tone: 'warn' }] }
            : r,
        ),
      }));
      logActivity(req.matterId, 'AI rewrite undone', `Undo recorded as revision ${rev.rev}.`, 'ai', actor.id);
      toast({ tone: 'ok', title: `Undone as revision ${rev.rev}`, body: `Revision ${applied.rev} stays in history.` });
    },
    [logActivity, saveRevision, toast, updateState],
  );

  const clearAi = useCallback(
    (id: string) => updateState((prev) => ({ ...prev, ai: prev.ai.filter((r) => r.id !== id) })),
    [updateState],
  );

  const setContext = useCallback(
    (matterId: string, next: { text: string; source: string }[]) => {
      const actor = userRef.current;
      updateState((prev) => ({
        ...prev,
        context: { ...prev.context, [matterId]: next.map((c) => ({ ...c, version: (prev.contextVersion[matterId] || 1) + 1, editedBy: actor?.name })) },
        contextVersion: { ...prev.contextVersion, [matterId]: (prev.contextVersion[matterId] || 1) + 1 },
      }));
    },
    [updateState],
  );
  const contextOf = useCallback((matterId: string) => stateRef.current.context[matterId] || [], []);

  const importReplacement = useCallback(
    (matterId: string, name: string, kind: 'docx' | 'pdf', blocks: Block[], sourceId?: string): SeedFile => {
      const file: SeedFile = {
        id: `doc-${Date.now()}`,
        matter_id: matterId,
        source_id: sourceId || `SRC-UPLOAD-${Date.now()}`,
        rev: 1,
        name,
        filename: name.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.' + kind,
        mime: kind === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
        kind,
        status: 'Current',
        issued: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
        size: `${Math.max(1, Math.round(JSON.stringify(blocks).length / 1024))} KB`,
        folder: 'Uploads',
        summary: 'Uploaded document. Original kept unchanged.',
        blocks: clone(blocks),
      };
      updateState((prev) => {
        const next = { ...prev, files: [...prev.files, file] };
        stateRef.current = next;
        return next;
      });
      logActivity(matterId, 'File uploaded', `${name} (${file.filename}) imported with ${blocks.length} blocks.`, 'file');
      return file;
    },
    [logActivity, updateState],
  );

  const archiveFile = useCallback(
    (fileId: string) => {
      const f = stateRef.current.files.find((x) => x.id === fileId);
      if (!f) return;
      updateState((prev) => ({ ...prev, files: prev.files.map((x) => (x.id === fileId ? { ...x, status: x.status === 'Current' ? 'Older version' : x.status, archived: true } as SeedFile : x)) }));
      logActivity(f.matter_id, 'File archived', `${f.name} archived. Earlier citations keep pointing at the original and are labelled “Older version”.`, 'file');
    },
    [logActivity, updateState],
  );

  // Any imported DOCX without a branch yet gets a default main branch + r1 from its source blocks.
  const ensureDocBranch = useCallback((docId: string) => {
    const s0 = stateRef.current;
    if (s0.branches.some((b) => b.doc_id === docId)) return;
    const doc = s0.files.find((f) => f.id === docId);
    if (!doc || doc.kind !== 'docx' || !doc.blocks?.length) return;
    const br: Branch = { id: `br-${doc.id}-main`, doc_id: doc.id, name: 'main', head_rev: 1, parent_rev: null, author_id: 'A-PARTNER', state: 'Draft', updated: doc.issued, note: `Imported ${doc.name} as the starting draft.`, head_id: `rev-${doc.id}-1` };
    const rev: BranchRevision = { id: br.head_id!, branchId: br.id, docId: doc.id, rev: 1, authorId: 'A-PARTNER', note: br.note, parents: [], blocks: clone(doc.blocks), created: Date.parse('2027-06-19T10:00:00+05:30') || Date.now(), kind: 'import' };
    updateState((prev) => (prev.branches.some((b) => b.doc_id === docId) ? prev : { ...prev, branches: [...prev.branches, br], revisions: [...prev.revisions, rev] }));
  }, [updateState]);

  const createDocument = useCallback((opts: { title: string; matterId: string; content?: string }): string | null => {
    const actor = userRef.current;
    const s = stateRef.current;
    const matter = MATTERS.find((m) => m.id === opts.matterId);
    if (!actor || !matter) return null;
    const title = (opts.title || 'Untitled document').trim().slice(0, 140) || 'Untitled document';
    const stamp = Date.now();
    const docId = `doc-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    const paragraphs = (opts.content || '').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
    const blocks: Block[] = [
      { id: `b-${stamp}-title`, type: 'title', runs: [{ text: title }] },
      ...(paragraphs.length ? paragraphs : ['Draft created in the Samhita workspace.']).map((text, i) => ({
        id: `b-${stamp}-${i + 1}`, type: 'paragraph' as const, runs: [{ text }],
      })),
    ];
    const file: SeedFile = {
      id: docId,
      matter_id: opts.matterId,
      source_id: `SRC-DRAFT-${stamp}`,
      rev: 1,
      name: title,
      filename: title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 60) + '.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      kind: 'docx',
      status: 'Current',
      issued: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
      size: `${Math.max(1, Math.round(JSON.stringify(blocks).length / 1024))} KB`,
      folder: 'Drafts',
      summary: 'Document created in the workspace by the Assistant.',
      blocks: clone(blocks),
    };
    const branchId = `br-${docId}-main`;
    const revId = `rev-${docId}-1`;
    const branch: Branch = {
      id: branchId, doc_id: docId, name: 'main', head_rev: 1, parent_rev: null,
      author_id: actor.id, state: 'Draft', updated: nowStr(), note: 'Created in the workspace.',
      head_id: revId,
    };
    const rev: BranchRevision = {
      id: revId, branchId, docId, rev: 1, authorId: actor.id, note: 'Created in the workspace.',
      parents: [], blocks: clone(blocks), created: stamp, kind: 'import',
    };
    updateState((prev) => {
      const next: State = {
        ...prev,
        files: [...prev.files, file],
        branches: [...prev.branches, branch],
        revisions: [...prev.revisions, rev],
        branchesVersion: (prev.branchesVersion || 1) + 1,
      };
      stateRef.current = next;
      return next;
    });
    logActivity(opts.matterId, 'Document created', `${actor.name} created “${title}” in ${matter.name}.`, 'file', actor.id);
    return docId;
  }, [logActivity, updateState]);

  const appendTextToDoc = useCallback((docId: string, text: string): boolean => {
    const actor = userRef.current;
    const s = stateRef.current;
    const doc = s.files.find((f) => f.id === docId || f.name.toLowerCase() === docId.toLowerCase());
    if (!actor || !doc) return false;
    const branch = s.branches.find((b) => b.doc_id === doc.id) || s.branches.find((b) => b.id === `br-${doc.id}-main`);
    const head = branch ? branchHead(branch.id) : undefined;
    const baseBlocks = head?.blocks || doc.blocks || [];
    const clean = text.trim();
    if (!clean) return false;
    const newBlocks: Block[] = [
      ...clone(baseBlocks),
      { id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, type: 'paragraph', runs: [{ text: clean }] },
    ];
    const stamp = Date.now();
    if (branch && head) {
      const rev: BranchRevision = {
        id: `rev-${branch.id}-${head.rev + 1}-${Math.random().toString(36).slice(2, 5)}`,
        branchId: branch.id, docId: doc.id, rev: head.rev + 1, authorId: actor.id,
        note: 'Text appended by the Assistant.', parents: [head.id], blocks: clone(newBlocks),
        created: stamp, kind: 'edit',
      };
      updateState((prev) => {
        const next: State = {
          ...prev,
          revisions: [...prev.revisions, rev],
          branches: prev.branches.map((b) => b.id === branch.id
            ? { ...b, head_rev: rev.rev, head_id: rev.id, updated: nowStr(), note: rev.note, state: 'Draft' }
            : b),
          files: prev.files.map((f) => f.id === doc.id ? { ...f, blocks: clone(newBlocks), rev: (f.rev || 1) + 1 } : f),
          branchesVersion: (prev.branchesVersion || 1) + 1,
        };
        stateRef.current = next;
        return next;
      });
    } else {
      const branchId = `br-${doc.id}-main`;
      const revId = `rev-${doc.id}-1`;
      const newBranch: Branch = { id: branchId, doc_id: doc.id, name: 'main', head_rev: 1, parent_rev: null, author_id: actor.id, state: 'Draft', updated: nowStr(), note: 'Text appended by the Assistant.', head_id: revId };
      const rev: BranchRevision = { id: revId, branchId, docId: doc.id, rev: 1, authorId: actor.id, note: newBranch.note, parents: [], blocks: clone(newBlocks), created: stamp, kind: 'edit' };
      updateState((prev) => {
        const next: State = {
          ...prev,
          files: prev.files.map((f) => f.id === doc.id ? { ...f, blocks: clone(newBlocks), rev: (f.rev || 1) + 1 } : f),
          branches: [...prev.branches, newBranch],
          revisions: [...prev.revisions, rev],
          branchesVersion: (prev.branchesVersion || 1) + 1,
        };
        stateRef.current = next;
        return next;
      });
    }
    logActivity(doc.matter_id, 'Document edited', `${actor.name} appended a paragraph to “${doc.name}”.`, 'edit', actor.id);
    return true;
  }, [branchHead, logActivity, updateState]);

  const value: Ctx = {
    ready,
    backendOnline,
    demoMode,
    user,
    state,
    users: [...USERS.filter((u) => !extraUsers.some((e) => e.id === u.id)), ...extraUsers],
    matters: MATTERS,
    workspaceConfig,
    refreshWorkspace,
    setWorkspaceConfig,
    login,
    adminLogin,
    logout,
    resetDemo,
    canSeeMatter,
    isMember,
    roleIn,
    myMatters,
    getMatter,
    updateState,
    toast,
    toasts,
    dismissToast,
    logActivity,
    getDoc,
    branchHead,
    branchBlocks,
    saveRevision,
    removeMember,
    setMemberRole,
    addMember,
    createInvite,
    acceptInvite,
    startAi,
    cancelAi,
    retryAi,
    acceptAi,
    rejectAi,
    feedbackAi,
    undoAi,
    clearAi,
    setContext,
    contextOf,
    importReplacement,
    archiveFile,
    ensureDocBranch,
    createDocument,
    appendTextToDoc,
    setAfterRevoke: (fn) => {
      afterRevokeRef.current = fn;
    },
  };

  return <SamhitaContext.Provider value={value}>{children}</SamhitaContext.Provider>;
}

export function useArchiveItems(): ArchiveItem[] {
  // Static collection; imported lazily to keep the store file smaller.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return (require('./demo') as typeof import('./demo')).ARCHIVE_ITEMS;
}

// Helper to parse contentEditable HTML for a block
export function editableToRuns(html: string) {
  return htmlToRuns(html);
}
