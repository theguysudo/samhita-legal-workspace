'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  LockKeyhole,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Send,
  Shield,
  SlidersHorizontal,
  TestTube2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { useSamhita } from '@/lib/store';
import { ApiFailure, api } from '@/lib/api';
import type { WorkspaceConfig } from '@/lib/workspaceConfig';

type AccessLevel = 'full' | 'executive' | 'standard' | 'basic' | 'reviewer';
type Role = 'partner' | 'editor' | 'invited_reviewer';

type AdminUser = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  firm_id: string | null;
  firm_name?: string | null;
  role: Role;
  access_level: AccessLevel;
  designation: string;
  is_admin: boolean;
  active: boolean;
  matters: { id: string; name: string; role: Role; firm_id?: string }[];
  created_at?: string | null;
};

type MatterOption = { id: string; name: string; firm_id: string; firm_name?: string };
type FirmOption = { id: string; name: string };

type ServiceStatus = {
  id: 'nvidia' | 'groq' | 'exa' | 'email';
  label: string;
  kind: 'ai' | 'search' | 'email';
  configured: boolean;
  source: 'admin' | 'env' | 'none';
  enabled: boolean;
  model?: string;
  has_key?: boolean;
  provider?: string;
  from_email?: string;
  from_name?: string;
  public_base_url?: string;
  updated_at?: string | null;
};

type EmailRow = { id: number; to: string; subject: string; kind: string; provider: string; status: string; detail?: string; created_at: string };

type Overview = {
  users: { total: number; active: number; admins: number };
  matters: number;
  invitations: { total: number; pending: number };
  services: ServiceStatus[];
  configured_services: number;
  workspace: WorkspaceConfig;
  feature_catalog: { id: string; label: string; href: string; description?: string }[];
  recent_emails: EmailRow[];
};

const ACCESS_LABEL: Record<string, string> = {
  full: 'Full access',
  executive: 'Executive',
  standard: 'Standard',
  basic: 'Basic',
  reviewer: 'Reviewer',
};
const ROLE_LABEL: Record<string, string> = {
  partner: 'Partner',
  editor: 'Editor',
  invited_reviewer: 'Invited reviewer',
};

const SERVICE_HELP: Record<string, string> = {
  nvidia: 'Primary drafting / reasoning model. Uses the OpenAI-compatible NVIDIA NIM endpoint.',
  groq: 'Low-latency fallback model for chat, assistant planning and drafts.',
  exa: 'Neural legal research. Once added, Information and Research query Exa automatically and fall back to DuckDuckGo only if Exa is unavailable.',
  email: 'Sends single-use invitation links and test emails. Brevo offers a free tier of 300 emails/day and needs only an API key + verified sender.',
};

function fmtDate(value?: string | null) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return value;
  }
}

function emptyUserForm(firms: FirmOption[]) {
  return {
    name: '',
    email: '',
    username: '',
    password: '',
    role: 'editor' as Role,
    access_level: 'standard' as AccessLevel,
    designation: '',
    is_admin: false,
    firm_id: firms[0]?.id || '',
    matters: {} as Record<string, Role>,
  };
}

export default function AdminPage() {
  const { user, ready, backendOnline, toast, logout, refreshWorkspace, setWorkspaceConfig } = useSamhita();
  const router = useRouter();
  const [tab, setTab] = useState<'overview' | 'users' | 'services' | 'workspace' | 'invites'>('overview');
  const [verified, setVerified] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [matters, setMatters] = useState<MatterOption[]>([]);
  const [firms, setFirms] = useState<FirmOption[]>([]);
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceConfig | null>(null);
  const [catalog, setCatalog] = useState<{ id: string; label: string; href: string; description?: string }[]>([]);
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [userForm, setUserForm] = useState<ReturnType<typeof emptyUserForm> | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [svcDraft, setSvcDraft] = useState<Record<string, { api_key: string; model?: string; enabled: boolean; provider?: string; from_email?: string; from_name?: string; public_base_url?: string }>>({});
  const [svcResult, setSvcResult] = useState<Record<string, { ok: boolean; message: string } | null>>({});

  const [wsName, setWsName] = useState('Samhita');
  const [wsNote, setWsNote] = useState('');
  const [wsFeatures, setWsFeatures] = useState<Record<string, boolean>>({});
  const [customFeatures, setCustomFeatures] = useState<WorkspaceConfig['custom_features']>([]);
  const [newFeature, setNewFeature] = useState({ label: '', href: '', description: '' });

  const [inviteMatter, setInviteMatter] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('invited_reviewer');
  const [inviteTtl, setInviteTtl] = useState(24);
  const [inviteResult, setInviteResult] = useState<{ url: string; email?: { sent: boolean; status?: string; provider?: string; message?: string } } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const applyWorkspace = useCallback((ws: WorkspaceConfig, cat: { id: string; label: string; href: string; description?: string }[]) => {
    setWorkspace(ws);
    setWsName(ws.workspace_name || 'Samhita');
    setWsNote(ws.welcome_note || '');
    setWsFeatures({ ...ws.features });
    setCustomFeatures(ws.custom_features || []);
    if (cat?.length) setCatalog(cat);
  }, []);

  const load = useCallback(async () => {
    if (!user?.isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, us, mt, sv, wp, em] = await Promise.all([
        api<Overview>('/admin/overview'),
        api<{ users: AdminUser[] }>('/admin/users'),
        api<{ matters: MatterOption[]; firms: FirmOption[] }>('/admin/matters'),
        api<{ services: ServiceStatus[] }>('/admin/services'),
        api<{ workspace: WorkspaceConfig; feature_catalog: { id: string; label: string; href: string; description?: string }[] }>('/admin/workspace'),
        api<{ emails: EmailRow[] }>('/admin/emails'),
      ]);
      setOverview(ov);
      setUsers(us.users || []);
      setMatters(mt.matters || []);
      setFirms(mt.firms || []);
      setServices(sv.services || []);
      setCatalog(wp.feature_catalog || []);
      applyWorkspace(wp.workspace, wp.feature_catalog || []);
      setEmails(em.emails || []);
      setInviteMatter((prev) => prev || mt.matters?.[0]?.id || '');
      const drafts: Record<string, { api_key: string; model?: string; enabled: boolean; provider?: string; from_email?: string; from_name?: string; public_base_url?: string }> = {};
      for (const s of sv.services || []) {
        drafts[s.id] = {
          api_key: '', model: s.model || '', enabled: s.enabled,
          provider: s.provider || 'brevo', from_email: s.from_email || '', from_name: s.from_name || '', public_base_url: s.public_base_url || '',
        };
      }
      setSvcDraft(drafts);
      setVerified(true);
    } catch (e) {
      if (e instanceof ApiFailure && (e.status === 401 || e.status === 403)) {
        setVerified(false);
        logout();
        router.replace('/admin/login');
        return;
      }
      setError(e instanceof Error ? e.message : 'Could not load the admin panel.');
    } finally {
      setLoading(false);
    }
  }, [applyWorkspace, logout, router, user?.isAdmin]);

  useEffect(() => {
    if (!ready) return;
    if (!user?.isAdmin) {
      setVerified(false);
      router.replace('/admin/login');
      return;
    }
    void load();
  }, [load, ready, router, user?.isAdmin]);

  const aiServices = useMemo(() => services.filter((s) => s.kind === 'ai'), [services]);
  const otherServices = useMemo(() => services.filter((s) => s.kind !== 'ai'), [services]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) {
      toast({ tone: 'bad', title: 'Action failed', body: e instanceof Error ? e.message : 'Request failed.' });
    } finally { setBusy(null); }
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600);
    } catch { /* clipboard unavailable */ }
  };

  if (!ready || !user?.isAdmin || !verified) {
    const denied = ready && (!user?.isAdmin || !!error);
    return (
      <div className="lg-shell lg-admin-shell relative flex min-h-screen items-center justify-center overflow-hidden bg-paper px-4 py-10 text-ink">
        <div className="lg-tint" aria-hidden="true" />
        <div className="lg-admin-login-card card relative z-10 w-full max-w-md rounded-[28px] p-7 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/20 bg-white/[0.10] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,.4)]">
            {denied ? <LockKeyhole size={23} /> : <Loader2 size={23} className="animate-spin" />}
          </div>
          <div className="eyebrow mt-5">Restricted section</div>
          <h1 className="display mt-1.5 text-[28px] leading-tight">
            {denied ? 'Administrator session required' : 'Verifying administrator session'}
          </h1>
          <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-faint" role="status">
            {error
              ? `${error}. Sign in again to continue.`
              : denied
                ? 'The admin console is available only after a verified administrator sign-in. Redirecting to the admin portal…'
                : 'Checking your credentials with the Samhita backend before loading any administration data…'}
          </p>
          {error && (
            <button className="btn btn-primary mt-5" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Retry verification
            </button>
          )}
          <div className="mt-5">
            <Link href="/admin/login" className="btn btn-sm">
              <Shield size={14} /> Go to admin sign-in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const openCreateUser = () => {
    setEditingId(null);
    setUserForm(emptyUserForm(firms));
  };

  const openEditUser = (u: AdminUser) => {
    setEditingId(u.id);
    const roleMap: Record<string, Role> = {};
    for (const m of u.matters) roleMap[m.id] = m.role;
    setUserForm({
      name: u.name, email: u.email, username: u.username || '', password: '', role: u.role,
      access_level: u.access_level, designation: u.designation || '', is_admin: u.is_admin,
      firm_id: u.firm_id || firms[0]?.id || '', matters: roleMap,
    });
  };

  const saveUser = async () => {
    if (!userForm) return;
    const payload: Record<string, unknown> = {
      name: userForm.name,
      email: userForm.email,
      username: userForm.username || '',
      role: userForm.role,
      access_level: userForm.access_level,
      designation: userForm.designation,
      is_admin: userForm.is_admin,
      firm_id: userForm.firm_id || undefined,
      matters: Object.entries(userForm.matters).map(([matter_id, role]) => ({ matter_id, role })),
    };
    if (userForm.password) payload.password = userForm.password;
    await run('save-user', async () => {
      if (editingId) {
        await api(`/admin/users/${editingId}`, { method: 'PATCH', body: payload });
        toast({ tone: 'ok', title: 'User updated', body: `${userForm.name} saved.` });
      } else {
        if (!userForm.password) throw new Error('Set an initial password (minimum 8 characters).');
        await api('/admin/users', { method: 'POST', body: payload });
        toast({ tone: 'ok', title: 'User created', body: `${userForm.name} can now sign in with ${userForm.username || userForm.email}.` });
      }
      setUserForm(null);
      setEditingId(null);
      await load();
    });
  };

  const deactivateUser = (u: AdminUser) => run(`deact-${u.id}`, async () => {
    if (u.active) await api(`/admin/users/${u.id}`, { method: 'DELETE' });
    else await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { active: true } });
    toast({ tone: 'ok', title: u.active ? 'User deactivated' : 'User reactivated', body: u.name });
    await load();
  });

  const saveService = (s: ServiceStatus) => run(`svc-${s.id}`, async () => {
    const d = svcDraft[s.id];
    if (!d) return;
    const body: Record<string, unknown> = { enabled: d.enabled };
    if (d.api_key.trim()) body.api_key = d.api_key.trim();
    if (s.kind === 'ai') body.model = d.model || '';
    if (s.kind === 'email') {
      body.provider = d.provider || 'brevo';
      body.from_email = d.from_email || '';
      body.from_name = d.from_name || '';
      body.public_base_url = d.public_base_url || '';
    }
    await api(`/admin/services/${s.id}`, { method: 'PUT', body });
    toast({ tone: 'ok', title: `${s.label} saved`, body: `${s.label} credentials updated. Keys are encrypted at rest and never shown again.` });
    await load();
    await refreshWorkspace();
  });

  const clearServiceKey = (s: ServiceStatus) => run(`svc-${s.id}`, async () => {
    await api(`/admin/services/${s.id}`, { method: 'PUT', body: { clear_key: true, enabled: false } });
    toast({ tone: 'info', title: `${s.label} key cleared` });
    await load();
    await refreshWorkspace();
  });

  const testService = (s: ServiceStatus) => run(`test-${s.id}`, async () => {
    const res = await api<{ ok: boolean; message: string }>(`/admin/services/${s.id}/test`, { method: 'POST', body: {} });
    setSvcResult((prev) => ({ ...prev, [s.id]: { ok: res.ok, message: res.message } }));
    try { setEmails((await api<{ emails: EmailRow[] }>('/admin/emails')).emails || []); } catch { /* ignore */ }
    toast({ tone: res.ok ? 'ok' : 'warn', title: `${s.label} connection test`, body: res.message });
  });

  const saveWorkspace = () => run('save-workspace', async () => {
    const res = await api<{ workspace: WorkspaceConfig; feature_catalog: { id: string; label: string; href: string; description?: string }[] }>('/admin/workspace', {
      method: 'PUT',
      body: { workspace_name: wsName, welcome_note: wsNote, features: wsFeatures, custom_features: customFeatures },
    });
    applyWorkspace(res.workspace, res.feature_catalog || catalog);
    setWorkspaceConfig({ ...res.workspace, feature_catalog: res.feature_catalog || catalog });
    toast({ tone: 'ok', title: 'Workspace saved', body: 'Navigation and feature visibility update across the workspace.' });
    await load();
  });

  const addCustomFeature = () => {
    const label = newFeature.label.trim();
    const href = newFeature.href.trim();
    if (!label || !href) { toast({ tone: 'warn', title: 'Feature needs a name and link' }); return; }
    if (!href.startsWith('/') && !href.startsWith('https://')) { toast({ tone: 'warn', title: 'Invalid link', body: 'Links must start with / or https://' }); return; }
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    if (customFeatures.some((f) => f.id === id)) { toast({ tone: 'warn', title: 'A feature with that name already exists' }); return; }
    setCustomFeatures((prev) => [...prev, { id, label, href, description: newFeature.description.trim(), enabled: true, icon: 'sparkles' }]);
    setNewFeature({ label: '', href: '', description: '' });
  };

  const sendInvite = () => run('invite', async () => {
    if (!inviteMatter || !inviteEmail.trim()) throw new Error('Choose a matter and enter an email address.');
    const res = await api<{ invite_url?: string; email_delivery?: { sent: boolean; status?: string; provider?: string; message?: string } }>(`/matters/${inviteMatter}/invitations`, {
      method: 'POST', body: { email: inviteEmail.trim(), role: inviteRole, ttl_hours: inviteTtl },
    });
    setInviteResult({ url: res.invite_url || '', email: res.email_delivery });
    toast({
      tone: res.email_delivery?.sent ? 'ok' : 'warn',
      title: res.email_delivery?.sent ? 'Invitation emailed' : 'Invitation created — email not sent',
      body: res.email_delivery?.message || 'Copy the exclusive link below.',
    });
    setInviteEmail('');
    await load();
  });

  const featureCatalog = catalog.length ? catalog : (workspace?.feature_catalog || []);

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Workspace administration</div>
          <h1 className="display mt-1 text-[34px] leading-tight">Admin panel</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Create accounts and credentials, control what each person can access, add or remove AI/API services, and shape which features the workspace offers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`chip ${backendOnline ? 'chip-moss' : 'chip-ochre'}`}>{backendOnline ? 'Backend connected' : 'Offline / demo'}</span>
          <button className="btn btn-sm" onClick={() => void load()} disabled={loading || !backendOnline}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-5 flex items-start gap-2 rounded-lg border border-seal/40 bg-seal/5 px-3.5 py-3 text-[12.5px]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div><strong>Admin API error.</strong> {error}. {!backendOnline && 'Start the FastAPI backend on localhost:8000 and sign in again.'}</div>
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-border bg-card/50 p-1.5 backdrop-blur-xl">
        {([
          ['overview', 'Overview', SlidersHorizontal],
          ['users', 'Users & access', Users],
          ['services', 'API services & keys', KeyRound],
          ['workspace', 'Workspace features', SlidersHorizontal],
          ['invites', 'Invites & email', Mail],
        ] as const).map(([id, label, I]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-medium transition ${tab === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
          >
            <I size={14} /> {label}
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <div className="flex items-center gap-2 py-20 text-[13px] text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading admin panel…</div>
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: 'Users', value: `${overview?.users.active ?? 0}/${overview?.users.total ?? 0}`, hint: `${overview?.users.admins ?? 0} administrator${(overview?.users.admins ?? 0) === 1 ? '' : 's'}`, icon: Users },
                  { label: 'Matters', value: String(overview?.matters ?? 0), hint: 'Across all firms', icon: Shield },
                  { label: 'API services', value: `${overview?.configured_services ?? 0}/4`, hint: 'Configured and enabled', icon: KeyRound },
                  { label: 'Pending invites', value: String(overview?.invitations.pending ?? 0), hint: `${overview?.invitations.total ?? 0} total single-use links`, icon: Mail },
                ].map((c) => (
                  <div key={c.label} className="card rounded-xl p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{c.label}</span>
                      <c.icon size={15} className="text-muted-foreground" />
                    </div>
                    <div className="display mt-2 text-[30px] leading-none">{c.value}</div>
                    <div className="mt-1.5 text-[11.5px] text-muted-foreground">{c.hint}</div>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
                <div className="card rounded-xl p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="display text-[20px]">Service status</h2>
                    <button className="btn btn-sm" onClick={() => setTab('services')}>Manage services</button>
                  </div>
                  <div className="mt-3 divide-y divide-border">
                    {services.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold">{s.label}</div>
                          <div className="text-[11.5px] text-muted-foreground">{s.kind === 'ai' ? 'AI model' : s.kind === 'search' ? 'Legal search' : 'Email delivery'} · {s.kind === 'email' ? `Provider: ${s.provider || 'brevo'}` : s.model ? `Model: ${s.model}` : 'No model override'}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`chip ${s.configured ? 'chip-moss' : 'chip-neutral'}`}>{s.configured ? 'Configured' : 'Not configured'}</span>
                          <span className="text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">source: {s.source}</span>
                          <span className={`size-2 rounded-full ${s.enabled ? 'bg-[#a9a9a9]' : 'bg-[#555]'}`} title={s.enabled ? 'Enabled' : 'Disabled'} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="card rounded-xl p-5">
                  <h2 className="display text-[20px]">Quick actions</h2>
                  <div className="mt-3 grid gap-2">
                    <button className="btn justify-start" onClick={() => { openCreateUser(); setTab('users'); }}><UserPlus size={14} /> Create a user</button>
                    <button className="btn justify-start" onClick={() => setTab('services')}><KeyRound size={14} /> Add an API key (Exa, NVIDIA, Groq, email)</button>
                    <button className="btn justify-start" onClick={() => setTab('workspace')}><SlidersHorizontal size={14} /> Toggle or add a workspace feature</button>
                    <button className="btn justify-start" onClick={() => setTab('invites')}><Send size={14} /> Send a single-use invite link</button>
                    <Link href="/demo" className="btn justify-start"><Shield size={14} /> Open the live demo runbook</Link>
                  </div>
                  <div className="mt-4 rounded-lg border border-border bg-secondary/40 p-3 text-[11.5px] leading-relaxed text-muted-foreground">
                    Recommendations: <strong>Exa</strong> for neural legal search, <strong>Brevo</strong> (free 300 emails/day) for invitation delivery, and the Oracle VM runbook in <span className="mono">deploy/README.md</span> for production hosting.
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="display text-[22px]">Users & access</h2>
                  <p className="text-[12.5px] text-muted-foreground">Create credentials, set roles and access tiers, and choose exactly which matters each account can open. Deactivated users lose sessions immediately.</p>
                </div>
                <button className="btn btn-primary" onClick={openCreateUser}><Plus size={14} /> New user</button>
              </div>

              {userForm && (
                <div className="card rounded-xl p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="display text-[20px]">{editingId ? 'Edit user' : 'Create user'}</h3>
                    <button className="btn btn-sm" onClick={() => { setUserForm(null); setEditingId(null); }}><X size={13} /> Close</button>
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Full name</span>
                      <input className="input" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Ananya Nair" /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Email</span>
                      <input className="input" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="ananya@firm.example" /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Username</span>
                      <input className="input" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value.toLowerCase() })} placeholder="ananya.nair" /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{editingId ? 'New password (optional)' : 'Initial password'}</span>
                      <input className="input" type="text" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="Minimum 8 characters" autoComplete="new-password" /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Designation</span>
                      <input className="input" value={userForm.designation} onChange={(e) => setUserForm({ ...userForm, designation: e.target.value })} placeholder="Associate" /></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Role</span>
                      <select className="input" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as Role })}>
                        {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Access level</span>
                      <select className="input" value={userForm.access_level} onChange={(e) => setUserForm({ ...userForm, access_level: e.target.value as AccessLevel })}>
                        {Object.entries(ACCESS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select></label>
                    <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Firm</span>
                      <select className="input" value={userForm.firm_id} onChange={(e) => setUserForm({ ...userForm, firm_id: e.target.value, matters: {} })}>
                        {firms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select></label>
                    <label className="flex items-center gap-2 self-end rounded-lg border border-border px-3 py-2.5 text-[12.5px]">
                      <input type="checkbox" checked={userForm.is_admin} onChange={(e) => setUserForm({ ...userForm, is_admin: e.target.checked })} />
                      <span><strong>Administrator</strong> — can manage the admin panel</span>
                    </label>
                  </div>
                  <div className="mt-4">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Matter access</div>
                    <div className="grid gap-2 md:grid-cols-2">
                      {matters.filter((m) => !userForm.firm_id || m.firm_id === userForm.firm_id).map((m) => {
                        const selected = userForm.matters[m.id];
                        return (
                          <div key={m.id} className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${selected ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
                            <label className="flex min-w-0 items-center gap-2 text-[12.5px]">
                              <input
                                type="checkbox"
                                checked={Boolean(selected)}
                                onChange={(e) => {
                                  const next = { ...userForm.matters };
                                  if (e.target.checked) next[m.id] = userForm.role;
                                  else delete next[m.id];
                                  setUserForm({ ...userForm, matters: next });
                                }}
                              />
                              <span className="min-w-0"><span className="block truncate font-medium">{m.name}</span><span className="text-[11px] text-muted-foreground">{m.id} · {m.firm_name}</span></span>
                            </label>
                            {selected && (
                              <select className="input !h-8 !w-auto !text-[11.5px]" value={selected} onChange={(e) => setUserForm({ ...userForm, matters: { ...userForm.matters, [m.id]: e.target.value as Role } })}>
                                {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                              </select>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-end gap-2">
                    <button className="btn" onClick={() => { setUserForm(null); setEditingId(null); }}>Cancel</button>
                    <button className="btn btn-primary" disabled={busy === 'save-user'} onClick={() => void saveUser()}>
                      {busy === 'save-user' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {editingId ? 'Save changes' : 'Create user'}
                    </button>
                  </div>
                </div>
              )}

              <div className="card overflow-hidden rounded-xl">
                <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_auto] gap-3 border-b border-border px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground lg:grid">
                  <span>User</span><span>Credentials</span><span>Access</span><span>Matters</span><span className="text-right">Actions</span>
                </div>
                <div className="divide-y divide-border">
                  {users.map((u) => (
                    <div key={u.id} className={`grid gap-2 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_auto] lg:items-center lg:gap-3 ${!u.active ? 'opacity-55' : ''}`}>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold">{u.name}</span>
                          {u.is_admin && <span className="chip chip-dark">Admin</span>}
                          {!u.active && <span className="chip chip-neutral">Deactivated</span>}
                        </div>
                        <div className="truncate text-[11.5px] text-muted-foreground">{u.designation || ROLE_LABEL[u.role]} · {u.firm_name || '—'}</div>
                      </div>
                      <div className="min-w-0 text-[11.5px]">
                        <div className="mono truncate text-foreground">{u.username || '—'}</div>
                        <div className="truncate text-muted-foreground">{u.email}</div>
                      </div>
                      <div className="flex flex-col items-start gap-1">
                        <span className="chip chip-neutral">{ACCESS_LABEL[u.access_level]}</span>
                        <span className="text-[11px] text-muted-foreground">{ROLE_LABEL[u.role]}</span>
                      </div>
                      <div className="min-w-0 text-[11.5px] text-muted-foreground">
                        {u.matters.length ? u.matters.map((m) => m.id).join(', ') : u.is_admin ? 'All matters (admin)' : 'No matter access'}
                      </div>
                      <div className="flex items-center gap-1.5 lg:justify-end">
                        <button className="btn btn-sm" onClick={() => openEditUser(u)}>Edit</button>
                        <button className="btn btn-sm" disabled={busy === `deact-${u.id}`} onClick={() => void deactivateUser(u)}>
                          {u.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'services' && (
            <div className="space-y-5">
              <div>
                <h2 className="display text-[22px]">API services & keys</h2>
                <p className="text-[12.5px] text-muted-foreground">Keys are encrypted before storage and are never returned to any client. Existing keys appear only as “configured”; enter a new value to replace one.</p>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                {[...aiServices, ...otherServices].map((s) => {
                  const d = svcDraft[s.id];
                  if (!d) return null;
                  const res = svcResult[s.id];
                  return (
                    <div key={s.id} className="card rounded-xl p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="display text-[20px]">{s.label}</h3>
                            <span className={`chip ${s.configured ? 'chip-moss' : 'chip-neutral'}`}>{s.configured ? 'Configured' : 'Not configured'}</span>
                            <span className="chip chip-neutral">{s.kind === 'ai' ? 'AI' : s.kind === 'search' ? 'Search' : 'Email'}</span>
                          </div>
                          <p className="mt-1.5 max-w-xl text-[12px] leading-relaxed text-muted-foreground">{SERVICE_HELP[s.id]}</p>
                        </div>
                        <label className="inline-flex items-center gap-2 text-[12px] font-medium">
                          <input type="checkbox" checked={d.enabled} onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, enabled: e.target.checked } })} />
                          Enabled
                        </label>
                      </div>

                      <div className="mt-4 grid gap-3">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                            API key {s.configured && <span className="normal-case tracking-normal text-muted-foreground">— already configured (source: {s.source}); leave blank to keep</span>}
                          </span>
                          <div className="flex gap-2">
                            <input
                              className="input mono"
                              type="password"
                              autoComplete="off"
                              value={d.api_key}
                              onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, api_key: e.target.value } })}
                              placeholder={s.configured ? '•••••••••••• configured — enter a new key to replace' : s.id === 'exa' ? 'Paste your Exa API key' : s.kind === 'email' ? 'Paste your Brevo/Resend API key' : 'Paste your provider API key'}
                            />
                            {s.configured && (
                              <button className="btn btn-sm" disabled={busy === `svc-${s.id}`} onClick={() => void clearServiceKey(s)} title="Remove the stored key"><Trash2 size={13} /> Clear</button>
                            )}
                          </div>
                        </label>

                        {s.kind === 'ai' && (
                          <label className="block">
                            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Model override</span>
                            <input className="input mono" value={d.model || ''} onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, model: e.target.value } })} placeholder={s.id === 'nvidia' ? 'meta/llama-3.3-70b-instruct' : 'llama-3.3-70b-versatile'} />
                          </label>
                        )}

                        {s.kind === 'email' && (
                          <>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className="block">
                                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Provider</span>
                                <select className="input" value={d.provider || 'brevo'} onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, provider: e.target.value } })}>
                                  <option value="brevo">Brevo — free 300 emails/day (recommended)</option>
                                  <option value="resend">Resend — free 3,000 emails/month</option>
                                </select>
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Verified sender email</span>
                                <input className="input" value={d.from_email || ''} onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, from_email: e.target.value } })} placeholder="invites@yourdomain.com" />
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Sender name</span>
                                <input className="input" value={d.from_name || ''} onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, from_name: e.target.value } })} placeholder="Samhita Legal" />
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Public workspace URL</span>
                                <input className="input mono" value={d.public_base_url || ''} onChange={(e) => setSvcDraft({ ...svcDraft, [s.id]: { ...d, public_base_url: e.target.value } })} placeholder="https://samhita.yourdomain.com" />
                              </label>
                            </div>
                            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                              Invitation emails contain an exclusive single-use link valid for the TTL you choose. Set the public URL to your Oracle VM domain (or <span className="mono">http://&lt;vm-ip&gt;</span> while testing) so recipients can open the link.
                            </p>
                          </>
                        )}
                      </div>

                      {res && (
                        <div className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] ${res.ok ? 'border-moss/40 bg-moss/5' : 'border-ochre/40 bg-ochre/5'}`}>
                          {res.ok ? <Check size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
                          <span>{res.message}</span>
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-muted-foreground">Status source: {s.source}{s.updated_at ? ` · updated ${fmtDate(s.updated_at)}` : ''}</span>
                        <div className="flex gap-2">
                          <button className="btn btn-sm" disabled={busy === `test-${s.id}`} onClick={() => void testService(s)}>
                            {busy === `test-${s.id}` ? <Loader2 size={13} className="animate-spin" /> : <TestTube2 size={13} />} Test connection
                          </button>
                          <button className="btn btn-primary btn-sm" disabled={busy === `svc-${s.id}`} onClick={() => void saveService(s)}>
                            {busy === `svc-${s.id}` ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'workspace' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="display text-[22px]">Workspace features</h2>
                  <p className="text-[12.5px] text-muted-foreground">Turn standard sections on or off, add custom features to the navigation, and set the workspace name shown in the sidebar.</p>
                </div>
                <button className="btn btn-primary" disabled={busy === 'save-workspace'} onClick={() => void saveWorkspace()}>
                  {busy === 'save-workspace' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save workspace
                </button>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="card rounded-xl p-5">
                  <h3 className="display text-[20px]">Identity</h3>
                  <div className="mt-3 grid gap-3">
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Workspace name</span>
                      <input className="input" value={wsName} onChange={(e) => setWsName(e.target.value)} placeholder="Samhita" maxLength={60} />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Welcome note</span>
                      <textarea className="input min-h-[84px]" value={wsNote} onChange={(e) => setWsNote(e.target.value)} placeholder="Shown to members on the workspace overview." maxLength={280} />
                    </label>
                  </div>
                </div>

                <div className="card rounded-xl p-5">
                  <h3 className="display text-[20px]">Standard features</h3>
                  <div className="mt-3 grid gap-2">
                    {(featureCatalog.length ? featureCatalog : Object.keys(wsFeatures).map((id) => ({ id, label: id, href: '', description: '' }))).map((f) => (
                      <label key={f.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition ${wsFeatures[f.id] !== false ? 'border-primary/40 bg-primary/5' : 'border-border opacity-70'}`}>
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-semibold">{f.label}</span>
                          <span className="block text-[11px] text-muted-foreground">{f.description || f.href} {f.href && <span className="mono">· {f.href}</span>}</span>
                        </span>
                        <input type="checkbox" checked={wsFeatures[f.id] !== false} onChange={(e) => setWsFeatures({ ...wsFeatures, [f.id]: e.target.checked })} />
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="card rounded-xl p-5">
                <h3 className="display text-[20px]">Custom features</h3>
                <p className="mt-1 text-[12px] text-muted-foreground">Add links or tools that appear in the workspace navigation next to standard sections.</p>
                <div className="mt-4 grid gap-2">
                  {customFeatures.map((f) => (
                    <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                      <label className="flex min-w-0 items-center gap-2">
                        <input type="checkbox" checked={f.enabled !== false} onChange={(e) => setCustomFeatures(customFeatures.map((x) => x.id === f.id ? { ...x, enabled: e.target.checked } : x))} />
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-semibold">{f.label}</span>
                          <span className="mono block truncate text-[11px] text-muted-foreground">{f.href}{f.description ? ` · ${f.description}` : ''}</span>
                        </span>
                      </label>
                      <button className="btn btn-sm" onClick={() => setCustomFeatures(customFeatures.filter((x) => x.id !== f.id))}><Trash2 size={13} /> Remove</button>
                    </div>
                  ))}
                  {customFeatures.length === 0 && <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[12px] text-muted-foreground">No custom features yet.</div>}
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_auto]">
                  <input className="input" value={newFeature.label} onChange={(e) => setNewFeature({ ...newFeature, label: e.target.value })} placeholder="Feature name (e.g. Client Portal)" />
                  <input className="input mono" value={newFeature.href} onChange={(e) => setNewFeature({ ...newFeature, href: e.target.value })} placeholder="/portal or https://…" />
                  <input className="input" value={newFeature.description} onChange={(e) => setNewFeature({ ...newFeature, description: e.target.value })} placeholder="Short description (optional)" />
                  <button className="btn" onClick={addCustomFeature}><Plus size={14} /> Add feature</button>
                </div>
              </div>
            </div>
          )}

          {tab === 'invites' && (
            <div className="space-y-5">
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                <div className="card rounded-xl p-5">
                  <h2 className="display text-[22px]">Send a single-use invitation</h2>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                    Creates an exclusive, time-limited link (<span className="mono">/invite/&lt;token&gt;</span>) and emails it through the configured provider. The link stops working after first acceptance, expiry or revocation.
                  </p>
                  <div className="mt-4 grid gap-3">
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Matter</span>
                      <select className="input" value={inviteMatter} onChange={(e) => setInviteMatter(e.target.value)}>
                        {matters.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.firm_name} ({m.id})</option>)}
                      </select>
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Recipient email</span>
                        <input className="input" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="client@reviewer.example" />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Role on matter</span>
                        <select className="input" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}>
                          <option value="invited_reviewer">Invited reviewer — view & comment</option>
                          <option value="editor">Editor — edit & branch</option>
                          <option value="partner">Partner — full access</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Expires in (hours)</span>
                        <input className="input" type="number" min={1} max={168} value={inviteTtl} onChange={(e) => setInviteTtl(Math.max(1, Math.min(168, Number(e.target.value) || 24)))} />
                      </label>
                    </div>
                    <button className="btn btn-primary justify-center" disabled={busy === 'invite'} onClick={() => void sendInvite()}>
                      {busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Create & email invitation
                    </button>
                  </div>

                  {inviteResult && (
                    <div className="mt-4 rounded-xl border border-border bg-secondary/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold">Exclusive invitation link</span>
                        <span className={`chip ${inviteResult.email?.sent ? 'chip-moss' : 'chip-ochre'}`}>
                          {inviteResult.email?.sent ? `Emailed via ${inviteResult.email?.provider || 'provider'}` : `Email: ${inviteResult.email?.status || 'not sent'}`}
                        </span>
                      </div>
                      <div className="mono mt-2 break-all rounded-lg border border-border bg-card px-2.5 py-2 text-[11.5px]">{inviteResult.url}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button className="btn btn-sm" onClick={() => void copyText(inviteResult.url, 'invite-url')}>
                          {copied === 'invite-url' ? <Check size={13} /> : <Copy size={13} />} {copied === 'invite-url' ? 'Copied' : 'Copy link'}
                        </button>
                        {!inviteResult.email?.sent && inviteResult.email?.message && <span className="text-[11.5px] text-muted-foreground">{inviteResult.email.message}</span>}
                      </div>
                    </div>
                  )}
                </div>

                <div className="card rounded-xl p-5">
                  <h2 className="display text-[22px]">Email delivery log</h2>
                  <p className="mt-1 text-[12px] text-muted-foreground">Recipient and status are recorded for audit; invitation tokens are never logged. Configure the provider under API services first.</p>
                  <div className="mt-3 max-h-[420px] overflow-y-auto rounded-lg border border-border">
                    {emails.length === 0 ? (
                      <div className="px-3 py-8 text-center text-[12px] text-muted-foreground">No email activity yet.</div>
                    ) : (
                      <div className="divide-y divide-border">
                        {emails.map((e) => (
                          <div key={e.id} className="px-3 py-2.5 text-[12px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold">{e.to}</span>
                              <span className={`chip ${e.status === 'sent' ? 'chip-moss' : e.status === 'skipped' ? 'chip-ochre' : 'chip-neutral'}`}>{e.status}</span>
                            </div>
                            <div className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{e.subject}</div>
                            <div className="mt-0.5 text-[10.5px] text-muted-foreground">{e.kind} · via {e.provider} · {fmtDate(e.created_at)}{e.detail ? ` · ${e.detail}` : ''}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </AdminShell>
  );
}
