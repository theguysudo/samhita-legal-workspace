'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { USERS, MATTERS, type User } from '@/lib/demo';
import { Icon } from '@/components/icons';
import { Avatar, Toasts } from '@/components/Shell';
import { GradientCanvas } from '@/components/GradientCanvas';
import { useLiquidGlassPointer } from '@/lib/useLiquidGlassPointer';

const ROLE_TONE: Record<string, string> = {
  partner: 'chip-dark',
  editor: 'chip-cobalt',
  invited_reviewer: 'chip-ochre',
};

const ACCESS_TONE: Record<string, string> = {
  full: 'bg-[linear-gradient(180deg,#a4a4a4,#cecece)]',
  executive: 'bg-cobalt',
  standard: 'bg-cobalt-bright',
  reviewer: 'bg-ochre',
  basic: 'bg-[#646464]',
};

const ACCESS_LABEL: Record<string, string> = {
  full: 'Full access',
  executive: 'Executive access',
  standard: 'Standard access',
  reviewer: 'Review access',
  basic: 'Basic access',
};

export default function LoginPage() {
  const { user, ready, login, backendOnline, demoMode } = useSamhita();
  const router = useRouter();
  const rootRef = useLiquidGlassPointer<HTMLDivElement>();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (ready && user) router.replace('/app');
  }, [ready, user, router]);

  const signIn = async (id: string, pw: string) => {
    setBusy(id);
    setError(null);
    const res = await login(id, pw);
    setBusy(null);
    if (res.ok) router.replace('/app');
    else setError(res.error || 'Could not sign in.');
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void signIn(identifier, password);
  };

  const fill = (u: User) => {
    setIdentifier(u.username);
    setPassword(u.password);
    setError(null);
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div ref={rootRef} className="lg-shell min-h-screen text-ink lg:grid lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
      <GradientCanvas mono />
      <div className="lg-tint" aria-hidden="true" />
      {/* Left editorial panel */}
      <section className="relative z-10 flex min-h-[300px] flex-col justify-between overflow-hidden px-7 py-7 text-ink sm:px-10 lg:min-h-screen lg:px-12 lg:py-10">
        <div className="paper-grain pointer-events-none absolute inset-0 opacity-30" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 select-none hindi text-[300px] font-bold leading-none text-white/[0.045] sm:text-[420px]" aria-hidden>
          संहिता
        </div>
        <div className="pointer-events-none absolute right-[-90px] top-[18%] hidden h-56 w-56 rounded-full border border-white/10 lg:block">
          <div className="absolute inset-5 rounded-full border border-white/10" />
          <div className="absolute inset-11 rounded-full border border-white/10" />
        </div>

        <div className="relative flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg bg-black p-1 ring-1 ring-white/20"><img src="/samhita-emblem.png" alt="Samhita emblem" className="h-full w-full object-contain" /></span>
            <div>
              <div className="display text-[22px] leading-none">Samhita</div>
              <div className="mt-1 text-[9px] uppercase tracking-[0.22em] text-ink-faint">A legal workspace · 2027</div>
            </div>
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-[0.16em] text-ink-soft sm:inline-flex">
            <span className="dot bg-[#bdbdbd]" /> Secure workspace
          </span>
        </div>

        <div className="relative mt-10 lg:mt-0">
          <div className="eyebrow !text-ink-faint">Fictional counsel · June 2027</div>
          <h1 className="display mt-3 max-w-[480px] text-[38px] leading-[1.04] sm:text-[46px] lg:text-[52px]">
            One agreement. Two firms. <span className="display-italic text-[#bababa]">Every word accounted for.</span>
          </h1>
          <p className="mt-5 max-w-[440px] text-[14px] leading-relaxed text-ink-soft">
            Every employee signs in with their own handle and password. The account they land in carries exactly the access that belongs to their
            role — from a basic clerk to a senior partner.
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            {['Unique employee logins', 'Role-based access', 'Updates & tasks', 'Matter Atlas', 'Information briefs', 'Evidence-linked editor'].map((t) => (
              <span key={t} className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-ink-soft">{t}</span>
            ))}
          </div>
        </div>

        <div className="relative mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-ink-faint">
          <span>Mehta &amp; Rao Legal · New Delhi</span>
          <span>Iyer &amp; Menon Associates · Bengaluru</span>
          <Link href="/archive" className="inline-flex items-center gap-1 text-[#bababa] hover:text-white">
            Visit the Archive <Icon.ArrowRight size={12} />
          </Link>
        </div>
      </section>

      {/* Right: sign-in + demo credential directory */}
      <section className="relative z-10 flex flex-col justify-center px-5 py-8 sm:px-10 lg:px-14 lg:py-10">
        <div className="mx-auto w-full max-w-[820px]">
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="eyebrow">Employee sign in</div>
              <h2 className="display mt-1.5 text-[30px] leading-tight">Sign in to your workspace</h2>
            </div>
            <span className={`hidden items-center gap-1.5 text-[11px] font-medium sm:inline-flex ${backendOnline ? 'text-moss' : 'text-ochre'}`}>
              <span className={`dot ${backendOnline ? 'bg-moss' : 'bg-ochre'}`} />
              {backendOnline ? (demoMode ? 'Backend reachable' : 'API connected') : 'Local workspace'}
            </span>
          </div>

          {/* Sign-in form */}
          <form onSubmit={onSubmit} className="card mt-5 rounded-2xl p-5 sm:p-6">
            {error && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-seal/30 bg-seal/5 px-3 py-2.5 text-[12.5px] text-seal" role="alert">
                <Icon.Alert size={15} className="mt-0.5 shrink-0" /> <span>{error}</span>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">Employee username or email</span>
                <span className="relative block">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"><Icon.Users size={15} /></span>
                  <input
                    className="input !h-11 !pl-9"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. arjun.rao"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-label="Employee username or email"
                  />
                </span>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">Password</span>
                <span className="relative block">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"><Icon.Lock size={15} /></span>
                  <input
                    className="input !h-11 !pl-9 !pr-11"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your unique password"
                    autoComplete="current-password"
                    aria-label="Password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-[11px] font-semibold text-ink-faint hover:bg-white/[0.08] hover:text-ink"
                  >
                    {showPw ? 'Hide' : 'Show'}
                  </button>
                </span>
              </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="max-w-[430px] text-[11.5px] leading-snug text-ink-faint">
                Your role decides what you can edit, approve, merge or manage. <strong className="text-ink-soft">Basic clerks</strong> can view and comment; <strong className="text-ink-soft">higher executives</strong> can edit and branch.
              </span>
              <button type="submit" className="btn btn-primary !h-10 !px-5" disabled={busy !== null || !identifier || !password}>
                {busy ? <Icon.Spinner size={14} /> : <Icon.Lock size={14} />} {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </div>
          </form>

          {/* Demo credential directory */}
          <div className="mt-7 flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="eyebrow">Demonstration credentials</div>
              <h3 className="display mt-1 text-[22px] leading-tight">Seven accounts, unique logins</h3>
              <p className="mt-1 text-[12.5px] text-ink-faint">Local demo only — no real credentials exist in this project. Use a row to fill the form, or sign in directly. Administrators use the separate admin portal.</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] text-ink-faint">
              <Icon.Shield size={12} className="text-cobalt" /> Access is enforced per role
            </span>
          </div>

          <div className="card mt-4 overflow-hidden rounded-2xl">
            <div className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,0.95fr)_minmax(0,1.15fr)_auto] gap-3 border-b border-white/10 bg-white/[0.04] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-faint md:grid">
              <span>Employee</span>
              <span>Username</span>
              <span>Password</span>
              <span className="sr-only">Actions</span>
            </div>
            <div className="divide-y divide-white/[0.08]">
              {USERS.map((u) => {
                const memberMatters = MATTERS.filter((m) => m.members.includes(u.id));
                const open = openId === u.id;
                return (
                  <div key={u.id} className="relative">
                    <div className="grid gap-2.5 px-4 py-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,0.95fr)_minmax(0,1.15fr)_auto] md:items-center md:gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={`h-8 w-1 shrink-0 rounded-full ${ACCESS_TONE[u.accessLevel] || 'bg-ink'}`} />
                        <Avatar name={u.name} size={34} tone={u.firm_id === 'FIRM-B' ? 'ochre' : u.role === 'partner' ? 'ink' : u.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="text-[13px] font-semibold leading-tight">{u.name}</span>
                            <span className={`chip ${ROLE_TONE[u.role]}`}>{u.designation}</span>
                            {u.isAdmin && <span className="chip chip-dark">Admin</span>}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-ink-faint">{u.firm} · {ACCESS_LABEL[u.accessLevel]}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copy(u.username, `u-${u.id}`)}
                        className="mono inline-flex w-fit items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.06] px-2 py-1 text-[11.5px] text-ink-soft transition hover:border-cobalt/40 hover:bg-white/10"
                        title="Copy username"
                      >
                        {u.username}
                        {copied === `u-${u.id}` ? <span className="text-[10px] font-semibold text-moss">copied</span> : <Icon.Link size={11} className="text-ink-faint" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copy(u.password, `p-${u.id}`)}
                        className="mono inline-flex w-fit items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.06] px-2 py-1 text-[11.5px] text-ink-soft transition hover:border-cobalt/40 hover:bg-white/10"
                        title="Copy password"
                      >
                        {u.password}
                        {copied === `p-${u.id}` ? <span className="text-[10px] font-semibold text-moss">copied</span> : <Icon.Link size={11} className="text-ink-faint" />}
                      </button>
                      <div className="flex items-center gap-1.5 md:justify-end">
                        <button type="button" className="btn btn-sm" onClick={() => fill(u)} title="Fill the sign-in form with these credentials">
                          Fill
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy !== null}
                          onClick={() => { fill(u); void signIn(u.username, u.password); }}
                        >
                          {busy === u.username ? <Icon.Spinner size={12} /> : <>Sign in <Icon.ArrowRight size={12} /></>}
                        </button>
                        <button
                          type="button"
                          className="rounded p-1.5 text-ink-faint hover:bg-white/[0.08] hover:text-ink"
                          onClick={() => setOpenId(open ? null : u.id)}
                          aria-expanded={open}
                          aria-label={`${open ? 'Hide' : 'Show'} access details for ${u.name}`}
                          title="What this role can do"
                        >
                          <Icon.ChevronDown size={14} className={`transition ${open ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>
                    {open && (
                      <div className="fade-up border-t border-white/10 bg-white/[0.03] px-4 py-3 md:pl-[3.5rem]">
                        <div className="text-[12px] leading-relaxed text-ink-soft"><strong>Access:</strong> {u.powers}</div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {memberMatters.map((m) => (
                            <span key={m.id} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${m.id === 'A-RESTRICTED-002' ? 'bg-seal/10 text-seal' : 'bg-ink/[0.055] text-ink-soft'}`}>
                              {m.restricted && <Icon.Lock size={10} />}
                              {m.name}
                            </span>
                          ))}
                          {memberMatters.length < MATTERS.length && (
                            <span className="text-[10.5px] text-ink-faint">· blocked from {MATTERS.length - memberMatters.length} other matter{MATTERS.length - memberMatters.length > 1 ? 's' : ''}</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Admin login */}
          <div className="card mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-black">
                <Icon.Shield size={16} className="text-white" />
              </span>
              <div>
                <h3 className="text-[13.5px] font-semibold leading-tight">Admin login</h3>
                <p className="text-[11.5px] text-ink-faint">Separate restricted portal for workspace administration — not an employee account.</p>
              </div>
            </div>
            <Link href="/admin/login" className="btn btn-sm !bg-black !text-white hover:!bg-[#1c1c1c]">
              <Icon.Lock size={12} /> Go to admin console
            </Link>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-ink-faint">
            <span>
              No account? Ask a partner for a single-use invitation, or browse the <Link href="/archive" className="font-semibold text-cobalt hover:underline">Archive</Link>.
            </span>
            <button
              className="btn btn-sm"
              disabled={busy !== null}
              onClick={() => { fill(USERS[1]); void signIn(USERS[1].username, USERS[1].password); }}
            >
              <Icon.Play size={12} /> Quick demo as Arjun (Higher Executive)
            </button>
          </div>
        </div>
      </section>
      <Toasts />
    </div>
  );
}
