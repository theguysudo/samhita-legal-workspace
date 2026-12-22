'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import { useSamhita } from '@/lib/store';
import { GradientCanvas } from '@/components/GradientCanvas';

const SECURITY_POINTS = [
  'Separate administrator credentials — never listed on the employee sign-in page',
  'Admin APIs reject unauthenticated requests and non-admin accounts',
  'Decrypted API keys never leave the server and are never shown in the console',
];

export default function AdminLoginPage() {
  const { user, ready, adminLogin } = useSamhita();
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revealRef = useRef({ v: 1 });
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ready && user?.isAdmin) router.replace('/admin');
  }, [ready, user, router]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onMove = (e: PointerEvent) => {
      root.style.setProperty('--lg-px', `${((e.clientX / Math.max(1, window.innerWidth)) * 100).toFixed(1)}%`);
      root.style.setProperty('--lg-py', `${((e.clientY / Math.max(1, window.innerHeight)) * 100).toFixed(1)}%`);
      const card = root.querySelector<HTMLElement>('.lg-admin-login-card');
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--lg-x', `${(((e.clientX - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
        card.style.setProperty('--lg-y', `${(((e.clientY - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await adminLogin(identifier, password);
    setBusy(false);
    if (res.ok) router.replace('/admin');
    else setError(res.error || 'Invalid administrator credentials.');
  };

  return (
    <div ref={rootRef} className="lg-shell lg-admin-shell relative min-h-screen overflow-x-hidden bg-paper text-ink">
      <GradientCanvas reveal={revealRef} mono />
      <div className="lg-tint" aria-hidden="true" />

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-[1240px] items-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid w-full gap-7 lg:grid-cols-[1.04fr_0.96fr] lg:items-center">
          <section className="relative">
            <Link href="/login" className="inline-flex items-center gap-2.5 rounded-xl text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black p-1 ring-1 ring-white/25">
                <img src="/samhita-emblem.png" alt="Samhita" className="h-full w-full object-contain" />
              </span>
              <span>
                <span className="display block text-[22px] leading-none">Samhita</span>
                <span className="mt-1 block text-[9px] uppercase tracking-[0.22em] text-ink-faint">Restricted administration</span>
              </span>
            </Link>

            <div className="mt-9 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-soft backdrop-blur-xl">
              <LockKeyhole className="size-3" /> Administrator access only
            </div>
            <h1 className="display mt-4 max-w-[560px] text-[40px] leading-[1.03] sm:text-[52px]">
              The control room for the <span className="display-italic text-[#bdbdbd]">whole workspace.</span>
            </h1>
            <p className="mt-5 max-w-[510px] text-[14px] leading-relaxed text-ink-soft">
              Manage user credentials and access, encrypted AI and search services, workspace features, and single-use
              invitations. This console has its own sign-in and its own session — an employee account cannot enter.
            </p>

            <ul className="mt-7 grid max-w-[540px] gap-2.5">
              {SECURITY_POINTS.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-[12.5px] leading-snug text-ink-soft">
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08]">
                    <ShieldCheck className="size-2.5 text-ink" />
                  </span>
                  {point}
                </li>
              ))}
            </ul>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/login" className="btn btn-sm">
                <ArrowLeft className="size-3.5" /> Employee sign-in
              </Link>
              <span className="text-[11px] text-ink-faint">Every admin API call requires a verified administrator token.</span>
            </div>
          </section>

          <section className="lg-admin-login-card card relative overflow-hidden rounded-[30px] p-6 sm:p-8">
            <div className="flex items-start gap-3.5">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/[0.10] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,.4)]">
                <KeyRound className="size-5" />
              </span>
              <div>
                <div className="eyebrow">Admin console</div>
                <h2 className="display mt-1 text-[30px] leading-tight">Unlock administration</h2>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-faint">
                  Enter the administrator username and password. Sessions expire automatically and can be ended from the console.
                </p>
              </div>
            </div>

            {ready && user && !user.isAdmin && (
              <div className="mt-5 flex items-start gap-2 rounded-xl border border-ochre/30 bg-ochre/[0.07] px-3 py-2.5 text-[12px] leading-relaxed text-ink-soft" role="status">
                <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-ochre" />
                <span>
                  You are currently signed into the workspace as <strong>{user.name}</strong>, which is not an administrator.
                  Sign in below with an administrator account to continue.
                </span>
              </div>
            )}

            <form onSubmit={submit} className="mt-6">
              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-seal/35 bg-seal/[0.08] px-3 py-2.5 text-[12.5px] text-ink-soft" role="alert">
                  <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-seal" />
                  <span>{error}</span>
                </div>
              )}

              <label className="block">
                <span className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Administrator username or email</span>
                <span className="relative block">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"><UserRound className="size-4" /></span>
                  <input
                    className="input !h-12 !pl-10"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Administrator ID"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-label="Administrator username or email"
                    autoFocus
                  />
                </span>
              </label>

              <label className="mt-4 block">
                <span className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Password</span>
                <span className="relative block">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"><LockKeyhole className="size-4" /></span>
                  <input
                    className="input !h-12 !pl-10 !pr-12"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Administrator password"
                    autoComplete="current-password"
                    aria-label="Administrator password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-faint transition hover:bg-white/10 hover:text-ink"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </span>
              </label>

              <button
                type="submit"
                className="btn btn-primary mt-6 !h-12 w-full justify-center text-[13px]"
                disabled={busy || !identifier.trim() || !password}
              >
                {busy ? (
                  <>
                    <span className="size-3.5 animate-spin rounded-full border-2 border-black/30 border-t-black" /> Verifying…
                  </>
                ) : (
                  <>
                    <ShieldCheck className="size-4" /> Unlock admin console <ArrowRight className="size-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-5 flex items-start gap-2 border-t border-white/10 pt-4 text-[11px] leading-relaxed text-ink-faint">
              <LockKeyhole className="mt-0.5 size-3 shrink-0" />
              <span>No admin data loads until the backend verifies an administrator session. Failed attempts are rate-limited.</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
