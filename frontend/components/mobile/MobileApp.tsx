'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { MATTERS, USERS } from '@/lib/demo';
import { Icon } from '@/components/icons';
import { Avatar, Chip } from '@/components/Shell';
import { Selection } from '@/components/AiComposer';
import { OUTBOX_EVENT, readOutbox } from '@/lib/mobile-outbox';
import { MobileSheet } from './MobileSheet';
import { MobileDoc } from './MobileDoc';
import { MobileMerge } from './MobileMerge';
import { MobileReview } from './MobileReview';
import { MobileAi } from './MobileAi';
import { MobileMatters } from './MobileMatters';
import { MobileSyncPill } from './MobileSync';
import { GradientCanvas } from '@/components/GradientCanvas';
import { useLiquidGlassPointer } from '@/lib/useLiquidGlassPointer';

export type MobileTab = 'matters' | 'doc' | 'review' | 'merge' | 'ai';

export function MobileApp() {
  const rootRef = useLiquidGlassPointer<HTMLDivElement>();
  const { ready, user, myMatters, state, login, logout } = useSamhita();
  const [tab, setTab] = useState<MobileTab>('matters');
  const [matterId, setMatterId] = useState<string | null>(null);
  const [docId, setDocId] = useState<string>('');
  const [branchId, setBranchId] = useState<string>('');
  const [selection, setSelection] = useState<Selection>(null);
  const [sheet, setSheet] = useState<null | 'sync' | 'account'>(null);

  const matters = useMemo(() => (user ? myMatters() : []), [user, myMatters, state.team]); // eslint-disable-line react-hooks/exhaustive-deps

  // If access to the open matter is removed, bounce back to matters list.
  useEffect(() => {
    if (matterId && user && !matters.some((m) => m.id === matterId)) {
      setMatterId(null);
      setTab('matters');
      setSelection(null);
    }
  }, [matterId, matters, user]);

  if (!ready) {
    return (
      <div className="mobile-root flex min-h-[100dvh] items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-ink-faint">
          <Icon.Spinner size={22} />
          <span className="text-[12px] uppercase tracking-[0.18em]">Opening Samhita…</span>
        </div>
      </div>
    );
  }

  if (!user) return <MobileLogin />;

  const matter = matters.find((m) => m.id === matterId) || null;

  const openMatter = (id: string) => {
    setMatterId(id);
    setSelection(null);
    const docs = state.files.filter((f) => f.matter_id === id && f.kind === 'docx' && f.source_id !== 'FOLDER');
    const firstWithBranch = docs.find((d) => state.branches.some((b) => b.doc_id === d.id)) || docs[0];
    setDocId(firstWithBranch?.id || '');
    const br = firstWithBranch ? state.branches.find((b) => b.doc_id === firstWithBranch.id && b.name === 'main') || state.branches.find((b) => b.doc_id === firstWithBranch.id) : undefined;
    setBranchId(br?.id || '');
    setTab('doc');
  };

  const pickDoc = (id: string) => {
    setDocId(id);
    const br = state.branches.find((b) => b.doc_id === id && b.name === 'main') || state.branches.find((b) => b.doc_id === id);
    setBranchId(br?.id || '');
    setSelection(null);
  };

  return (
    <div ref={rootRef} className="mobile-root lg-shell">
      <GradientCanvas mono />
      <div className="lg-tint" aria-hidden="true" />
      <header className="m-topbar">
        {tab === 'matters' ? (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black p-1 ring-1 ring-white/20">
            <img src="/samhita-emblem.png" alt="Samhita" className="h-full w-full object-contain" />
          </span>
        ) : (
          <button
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-ink/5"
            aria-label="Back to matters"
            onClick={() => { setTab('matters'); setSelection(null); }}
          >
            <Icon.ArrowLeft size={19} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className="display truncate text-[18px] leading-tight">{matter ? matter.name : 'Samhita'}</div>
          <div className="m-label truncate">{matter ? `${matter.client} · ${matter.ref}` : `Mobile companion · ${user.firm}`}</div>
        </div>
        <MobileSyncPill onClick={() => setSheet('sync')} />
        <button
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-ink/5"
          aria-label="Account and sign out"
          onClick={() => setSheet('account')}
        >
          <Avatar name={user.name} size={30} tone={user.firm_id === 'FIRM-B' ? 'ochre' : user.role === 'partner' ? 'ink' : 'cobalt'} />
        </button>
      </header>

      <MobileToasts />

      <main className={`min-w-0 px-4 pb-32 pt-4 ${tab === 'matters' || !matter ? '' : 'pb-32'}`}>
        {tab === 'matters' && <MobileMatters matters={matters} onOpen={openMatter} />}

        {tab !== 'matters' && !matter && (
          <div className="card rounded-2xl p-6 text-center">
            <Icon.Lock size={22} className="mx-auto text-ink-faint" />
            <h2 className="display mt-3 text-[22px]">Pick a matter first</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-faint">Open one of your matters to read, review, merge or ask AI.</p>
            <button className="btn btn-primary mt-4" onClick={() => setTab('matters')}>Go to matters</button>
          </div>
        )}

        {tab !== 'matters' && matter && tab === 'doc' && (
          <MobileDoc
            matterId={matter.id}
            docId={docId}
            branchId={branchId}
            selection={selection}
            onPickDoc={pickDoc}
            onBranch={setBranchId}
            onSelect={setSelection}
            onOpenAi={(sel) => { setSelection(sel); setTab('ai'); }}
            onOpenReview={() => setTab('review')}
            onOpenMerge={() => setTab('merge')}
          />
        )}
        {tab !== 'matters' && matter && tab === 'review' && (
          <MobileReview matterId={matter.id} docId={docId} />
        )}
        {tab !== 'matters' && matter && tab === 'merge' && (
          <MobileMerge matterId={matter.id} docId={docId} onPickDoc={pickDoc} onOpenDoc={() => setTab('doc')} />
        )}
        {tab !== 'matters' && matter && tab === 'ai' && (
          <MobileAi
            matterId={matter.id}
            docId={docId}
            branchId={branchId}
            selection={selection}
            onClearSelection={() => setSelection(null)}
            onGoDoc={() => setTab('doc')}
          />
        )}
      </main>

      <MobileBottomNav tab={tab} setTab={(t) => { setTab(t); if (t === 'matters') setSelection(null); }} hasMatter={!!matter} />

      <MobileSheet open={sheet === 'sync'} onClose={() => setSheet(null)} title="Sync status">
        <SyncSheetBody onClose={() => setSheet(null)} />
      </MobileSheet>

      <MobileSheet open={sheet === 'account'} onClose={() => setSheet(null)} title="Account">
        <div className="space-y-4">
          <div className="card flex items-center gap-3 rounded-2xl p-4">
            <Avatar name={user.name} size={44} tone={user.firm_id === 'FIRM-B' ? 'ochre' : user.role === 'partner' ? 'ink' : 'cobalt'} />
            <div className="min-w-0 flex-1">
              <div className="display text-[20px] leading-tight">{user.name}</div>
              <div className="text-[12px] text-ink-faint">{user.title} · {user.firm}</div>
            </div>
          </div>
          <div className="card rounded-2xl p-4">
            <div className="eyebrow">Your role</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Chip tone={user.role === 'partner' ? 'dark' : user.role === 'editor' ? 'cobalt' : 'ochre'}>{user.role === 'invited_reviewer' ? 'Invited reviewer' : user.role}</Chip>
              {matters.map((m) => <Chip key={m.id} tone={m.restricted ? 'seal' : 'neutral'}>{m.restricted ? <Icon.Lock size={10} /> : null}{m.name}</Chip>)}
            </div>
          </div>
          <Link href="/app" className="btn w-full"><Icon.Doc size={15} /> Open desktop workspace</Link>
          <Link href="/archive" className="btn w-full"><Icon.Archive size={15} /> Archive shelf</Link>
          <button className="btn btn-danger w-full" onClick={() => { logout(); setSheet(null); }}>
            <Icon.Logout size={15} /> Sign out
          </button>
          <p className="text-center text-[11px] leading-relaxed text-ink-faint">
            Same Samhita account, matters, permissions and APIs as the desktop workspace. Role changes apply to both instantly.
          </p>
        </div>
      </MobileSheet>
    </div>
  );
}

function SyncSheetBody({ onClose }: { onClose: () => void }) {
  const { backendOnline, demoMode, resetDemo } = useSamhita();
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queued, setQueued] = useState(0);

  const refresh = useCallback(() => {
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    setQueued(readOutbox().length);
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener(OUTBOX_EVENT, refresh);
    const t = setInterval(refresh, 2000);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener(OUTBOX_EVENT, refresh);
      clearInterval(t);
    };
  }, [refresh]);

  return (
    <div className="space-y-4">
      <div className="card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="eyebrow">Connection</div>
            <div className="display mt-1 text-[22px] leading-tight">{!online ? 'Device offline' : backendOnline ? (demoMode ? 'Backend reachable' : 'API connected') : 'Seeded demo data'}</div>
          </div>
          <span className={`dot ${online && backendOnline ? 'bg-moss' : 'bg-ochre'}`} />
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
          {!online
            ? 'Edits are queued in this browser and flushed when the connection returns. Each queued edit is reconciled against the newer saved draft before it is written — nothing is overwritten silently.'
            : backendOnline
              ? 'Reads, writes and sign-in use the same /api proxy and endpoints as desktop.'
              : 'The FastAPI backend was not detected. The built-in seeded workspace is running locally; start localhost:8000 to use the live API.'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="card rounded-2xl p-4">
          <div className="eyebrow">Queued edits</div>
          <div className="display mt-2 text-[32px] leading-none">{queued}</div>
          <div className="mt-1 text-[11.5px] text-ink-faint">in local outbox</div>
        </div>
        <div className="card rounded-2xl p-4">
          <div className="eyebrow">Sync path</div>
          <div className="display mt-2 text-[32px] leading-none">/api</div>
          <div className="mt-1 text-[11.5px] text-ink-faint">same as desktop</div>
        </div>
      </div>
      <div className="card rounded-2xl p-4">
        <div className="eyebrow">How sync works on mobile</div>
        <ul className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-ink-soft">
          <li className="flex gap-2"><span className="dot mt-1.5 shrink-0 bg-moss" /> Autosave confirms with the server before showing Saved.</li>
          <li className="flex gap-2"><span className="dot mt-1.5 shrink-0 bg-ochre" /> Offline edits stay in a local queue (one per branch).</li>
          <li className="flex gap-2"><span className="dot mt-1.5 shrink-0 bg-seal" /> If the branch moved, a three-way check asks you to choose before saving.</li>
        </ul>
      </div>
      <button className="btn w-full" onClick={() => { resetDemo(); onClose(); }}><Icon.Refresh size={14} /> Reset demo data</button>
    </div>
  );
}

function MobileBottomNav({ tab, setTab, hasMatter }: { tab: MobileTab; setTab: (t: MobileTab) => void; hasMatter: boolean }) {
  const { state, user } = useSamhita();
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queued, setQueued] = useState(0);
  useEffect(() => {
    const refresh = () => { setOnline(navigator.onLine); setQueued(readOutbox().length); };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener(OUTBOX_EVENT, refresh);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener(OUTBOX_EVENT, refresh);
    };
  }, []);

  const pendingAi = user ? state.ai.filter((r) => ['waiting_review', 'running', 'queued'].includes(r.status) && r.requesterId === user.id).length : 0;
  const items: { key: MobileTab; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; badge?: number }[] = [
    { key: 'matters', label: 'Matters', icon: Icon.Home },
    { key: 'doc', label: 'Reader', icon: Icon.Doc },
    { key: 'review', label: 'Review', icon: Icon.Check },
    { key: 'merge', label: 'Merge', icon: Icon.Merge },
    { key: 'ai', label: 'AI', icon: Icon.Sparkle, badge: pendingAi },
  ];
  void hasMatter; void online; void queued;

  return (
    <nav className="m-bottom-nav" aria-label="Mobile sections">
      <div className="m-bottom-nav-inner" role="tablist">
        {items.map((it) => {
          const I = it.icon;
          const selected = tab === it.key;
          return (
            <button
              key={it.key}
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(it.key)}
              className="m-tab relative"
            >
              <I size={19} />
              <span className="truncate">{it.label}</span>
              {!!it.badge && it.badge > 0 && <span className="m-tab-badge">{it.badge}</span>}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function MobileToasts() {
  const { toasts, dismissToast } = useSamhita();
  if (!toasts.length) return null;
  const tones: Record<string, string> = {
    ok: 'border-moss/40 bg-[#1e1e1e] text-moss',
    warn: 'border-ochre/40 bg-[#232323] text-[#d7d7d7]',
    bad: 'border-seal/40 bg-[#1d1d1d] text-seal',
    info: 'border-cobalt/30 bg-cobalt-wash text-cobalt-deep',
  };
  return (
    <div className="pointer-events-none fixed left-1/2 top-[64px] z-[60] flex w-full max-w-[640px] -translate-x-1/2 flex-col gap-2 px-3">
      {toasts.map((t) => (
        <div key={t.id} className={`fade-up pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lift ${tones[t.tone]}`} role="status">
          <Icon.Info size={15} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold">{t.title}</div>
            {t.body && <div className="mt-0.5 text-[12px] leading-snug opacity-90">{t.body}</div>}
          </div>
          <button onClick={() => dismissToast(t.id)} className="flex h-11 w-11 -mr-2 -mt-2 shrink-0 items-center justify-center rounded-lg opacity-60 hover:opacity-100" aria-label="Dismiss">
            <Icon.X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

const PERSONA: Record<string, { blurb: string; powers: string; accent: string }> = {
  'A-PARTNER': { blurb: 'Runs both Mehta & Rao matters. The only role that approves a combined draft and merges.', powers: 'Edit · Branch · Review · Approve · Merge', accent: 'bg-ink' },
  'A-EDITOR-1': { blurb: 'Works on Sahyadri and the restricted Aravali dispute. Edits, branches and requests review.', powers: 'Edit · Branch · Review · Resolve', accent: 'bg-cobalt' },
  'A-EDITOR-2': { blurb: 'Works on Sahyadri only. Must never see the Aravali brief or any Malabar file.', powers: 'Edit · Branch · Resolve', accent: 'bg-cobalt-bright' },
  'A-REVIEWER': { blurb: 'Outside specialist invited to Sahyadri only. Reads and comments; cannot edit or approve.', powers: 'View · Comment', accent: 'bg-ochre' },
  'B-MEMBER': { blurb: 'Partner at Iyer & Menon Associates. Sees the Malabar supplier matter only.', powers: 'Edit · Approve · Merge (Malabar)', accent: 'bg-ochre' },
};

function MobileLogin() {
  const rootRef = useLiquidGlassPointer<HTMLDivElement>();
  const { login, backendOnline, demoMode } = useSamhita();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (id: string) => {
    setBusy(id);
    setError(null);
    const u = USERS.find((x) => x.id === id);
    if (!u) { setBusy(null); return; }
    const res = await login(u.username, u.password);
    setBusy(null);
    if (!res.ok) setError(res.error || 'Could not sign in.');
  };

  return (
    <div ref={rootRef} className="mobile-root lg-shell bg-paper">
      <GradientCanvas mono />
      <div className="lg-tint" aria-hidden="true" />
      <section className="m-mask-in relative overflow-hidden bg-ink px-5 pb-7 pt-6 text-paper-soft">
        <div className="paper-grain pointer-events-none absolute inset-0 opacity-40" />
        <div className="pointer-events-none absolute -bottom-10 -right-6 select-none hindi text-[170px] font-bold leading-none text-white/[0.05]" aria-hidden>संहिता</div>
        <div className="relative flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg bg-black p-1 ring-1 ring-white/20"><img src="/samhita-emblem.png" alt="" className="h-full w-full object-contain" /></span>
            <div>
              <div className="display text-[22px] leading-none">Samhita</div>
              <div className="mt-1 text-[9px] uppercase tracking-[0.2em] text-paper/50">Mobile companion</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] text-paper/75">
            <span className={`dot ${backendOnline ? 'bg-[#bababa]' : 'bg-mustard'}`} /> {backendOnline ? (demoMode ? 'Backend reachable' : 'API') : 'Demo'}
          </span>
        </div>
        <div className="relative mt-6">
          <div className="eyebrow !text-white/65">One agreement · two firms</div>
          <h1 className="display mt-2 text-[34px] leading-[1.05]">Every word accounted for, <span className="display-italic text-[#bababa]">in your hand.</span></h1>
          <p className="mt-3 text-[13.5px] leading-relaxed text-paper/70">Sign in with the same seat as desktop. Drafts, review table, sources, merge approvals and AI states stay in sync through the same API.</p>
        </div>
      </section>

      <section className="px-4 pb-28 pt-5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="eyebrow">Choose a seat</div>
            <h2 className="display mt-1 text-[25px] leading-tight">Who is working today?</h2>
          </div>
        </div>
        <p className="mt-1.5 text-[12.5px] text-ink-faint">
          Each seat signs in automatically with its own role-scoped demo credentials. Full credential list on the <a href="/login" className="underline">login page</a>.
        </p>
        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-seal/30 bg-seal/5 px-3 py-2.5 text-[12.5px] text-seal" role="alert">
            <Icon.Alert size={14} /> {error}
          </div>
        )}
        <div className="m-stagger mt-4 space-y-3">
          {USERS.map((u, idx) => {
            const p = PERSONA[u.id];
            const seats = MATTERS.filter((m) => m.members.includes(u.id));
            return (
              <button
                key={u.id}
                onClick={() => signIn(u.id)}
                disabled={busy !== null}
                className="card relative w-full overflow-hidden rounded-2xl p-4 text-left transition active:scale-[0.99] disabled:opacity-60"
                aria-label={`Sign in as ${u.name}, ${u.designation || u.title}`}
              >
                <span className={`absolute inset-y-0 left-0 w-1 ${p.accent}`} />
                <div className="flex items-start gap-3">
                  <Avatar name={u.name} size={40} tone={u.firm_id === 'FIRM-B' ? 'ochre' : idx === 0 ? 'ink' : 'cobalt'} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="display text-[19px] leading-none">{u.name}</span>
                      <Chip tone={u.role === 'partner' ? 'dark' : u.role === 'editor' ? 'cobalt' : 'ochre'}>{u.role === 'invited_reviewer' ? 'Invited reviewer' : u.role === 'partner' ? 'Partner' : 'Editor'}</Chip>
                    </div>
                    <div className="mt-1 text-[11.5px] text-ink-faint">{u.title} · {u.firm}</div>
                    <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft">{p.blurb}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {seats.map((m) => (
                        <span key={m.id} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-medium ${m.restricted ? 'bg-seal/10 text-seal' : 'bg-ink/[0.055] text-ink-soft'}`}>
                          {m.restricted && <Icon.Lock size={10} />}{m.name}
                        </span>
                      ))}
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t hairline pt-2.5">
                      <span className="m-label">{p.powers}</span>
                      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-cobalt">
                        {busy === u.id ? <Icon.Spinner size={14} /> : <>Enter <Icon.ArrowRight size={13} /></>}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 text-[11.5px] text-ink-faint">
          <Link href="/app" className="font-semibold text-cobalt hover:underline">Open desktop workspace</Link>
          <Link href="/archive" className="font-semibold text-cobalt hover:underline">Archive shelf</Link>
        </div>
      </section>
    </div>
  );
}
