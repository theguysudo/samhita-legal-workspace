'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { Icon } from './icons';
import { GradientCanvas } from './GradientCanvas';
import { gsap } from 'gsap';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/app-1-utils/sidebar';
import { App1Sidebar } from '@/components/ui/app-1-utils/app-1-sidebar';
import { featureEnabled, featureForPath, hrefEnabled } from '@/lib/workspaceConfig';

const ACCESS_LABEL: Record<string, string> = {
  full: 'Full access',
  executive: 'Executive',
  standard: 'Standard',
  basic: 'Basic',
  reviewer: 'Reviewer',
};

export function Avatar({ name, size = 28, tone = 'cobalt' }: { name: string; size?: number; tone?: 'cobalt' | 'ink' | 'seal' | 'moss' | 'ochre' | 'paper' }) {
  const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const tones: Record<string, string> = {
    cobalt: 'bg-cobalt text-white',
    ink: 'bg-[linear-gradient(150deg,#353535,#4b4b4b)] text-ink',
    seal: 'bg-seal text-white',
    moss: 'bg-moss text-white',
    ochre: 'bg-ochre text-white',
    paper: 'bg-paper-deep text-ink',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${tones[tone]}`}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36) }}
      aria-hidden
    >
      {initials}
    </span>
  );
}

export function Chip({ tone = 'neutral', children, className = '' }: { tone?: 'neutral' | 'cobalt' | 'seal' | 'moss' | 'ochre' | 'dark'; children: React.ReactNode; className?: string }) {
  return <span className={`chip chip-${tone} ${className}`}>{children}</span>;
}

export function Toasts() {
  const { toasts, dismissToast } = useSamhita();
  const tones: Record<string, string> = {
    ok: 'border-moss/40 bg-[#1e1e1e] text-[#d0d0d0]',
    warn: 'border-ochre/40 bg-[#232323] text-[#d7d7d7]',
    bad: 'border-seal/40 bg-[#1d1d1d] text-[#c2c2c2]',
    info: 'border-cobalt/30 bg-cobalt-wash text-cobalt-deep',
  };
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[90] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className={`fade-up pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-lift ${tones[t.tone]}`} role="status">
          <Icon.Info size={15} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold">{t.title}</div>
            {t.body && <div className="mt-0.5 text-[12px] leading-snug opacity-90">{t.body}</div>}
          </div>
          <button onClick={() => dismissToast(t.id)} className="rounded p-0.5 opacity-60 hover:opacity-100" aria-label="Dismiss">
            <Icon.X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

const NAV = [
  { href: '/app', label: 'Updates', icon: Icon.Home },
  { href: '/assistant', label: 'Assistant', icon: Icon.Sparkle },
  { href: '/cowork', label: 'CoWork', icon: Icon.Users },
  { href: '/docs', label: 'Docs', icon: Icon.Doc },
  { href: '/sheet', label: 'Sheets', icon: Icon.Table },
  { href: '/research', label: 'Research', icon: Icon.Globe },
  { href: '/archive', label: 'Archive', icon: Icon.Archive },
  { href: '/atlas', label: 'Atlas', icon: Icon.Map },
  { href: '/studio', label: 'Studio', icon: Icon.Play },
];

export function AppShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const { user, ready, logout, backendOnline, demoMode, myMatters, resetDemo, state, setAfterRevoke, workspaceConfig } = useSamhita();
  const pathname = usePathname();
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);
  const revealRef = React.useRef({ v: 0 });
  const rootRef = React.useRef<HTMLDivElement>(null);

  // Dynamic specular highlights: glass surfaces and the ambient light field
  // follow the pointer, like Apple's Liquid Glass responding to movement.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    let px = 50;
    let py = 28;
    const paint = () => {
      raf = 0;
      root.style.setProperty('--lg-px', `${px.toFixed(1)}%`);
      root.style.setProperty('--lg-py', `${py.toFixed(1)}%`);
    };
    const onMove = (e: PointerEvent) => {
      px = (e.clientX / Math.max(1, window.innerWidth)) * 100;
      py = (e.clientY / Math.max(1, window.innerHeight)) * 100;
      if (!raf) raf = requestAnimationFrame(paint);
      const target = e.target instanceof Element
        ? e.target.closest<HTMLElement>('.card, .lg-panel, .app1-card, .lg-panel-soft, .lg-glass-reactive')
        : null;
      if (target) {
        const r = target.getBoundingClientRect();
        target.style.setProperty('--lg-x', `${(((e.clientX - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
        target.style.setProperty('--lg-y', `${(((e.clientY - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Bloom Field load-in for the dashboard, matching the Archive landing page.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      revealRef.current.v = 1;
      return;
    }
    revealRef.current.v = 0;
    const tw = gsap.to(revealRef.current, { v: 1, duration: 1.5, ease: 'power2.inOut' });
    return () => { tw.kill(); };
  }, []);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  useEffect(() => {
    if (ready && !user) router.replace('/login');
  }, [ready, user, router]);

  // When access is revoked for the signed-in user while a page is open, tell them and bounce.
  useEffect(() => {
    setAfterRevoke((userId, matterId) => {
      if (user && userId === user.id) {
        const m = myMatters().find((x) => x.id === matterId);
        void m;
        setRevokedNotice(matterId);
      }
    });
    return () => setAfterRevoke(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const visibleMatters = ready ? myMatters() : [];
  const isMatterRoute = pathname?.startsWith('/matter/');
  const activeMatterId = isMatterRoute ? pathname!.split('/')[2] : null;
  // A matter route also requires the global access-removed notice to be acknowledged first (it explains the unsent offline edit).
  const matterAllowed = !activeMatterId || (!revokedNotice && (visibleMatters.some((m) => m.id === activeMatterId) || state.team.some((t) => t.matter_id === activeMatterId && user && t.user_id === user.id && t.status === 'Removed')));

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <div className="flex flex-col items-center gap-3 text-ink-faint">
          <Icon.Spinner size={22} />
          <span className="text-[12px] uppercase tracking-[0.18em]">Opening Samhita…</span>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const customActive = workspaceConfig.custom_features.find((f) => pathname?.startsWith(f.href))?.label;
  const routeLabel =
    pathname === '/admin' ? 'Admin' :
    pathname === '/updates' ? 'Updates' :
    customActive ||
    NAV.find((n) => n.href !== '/app' && pathname?.startsWith(n.href))?.label ||
    (isMatterRoute ? 'Matter workspace' : 'Workspace');
  const currentFeature = featureForPath(pathname);
  const featureBlocked = Boolean(currentFeature && !featureEnabled(workspaceConfig, currentFeature));
  const quickNav = [
    ...NAV.slice(0, 4).filter((n) => hrefEnabled(workspaceConfig, n.href)),
    ...workspaceConfig.custom_features.filter((f) => f.enabled !== false).slice(0, 2).map((f) => ({ href: f.href, label: f.label, icon: Icon.Sparkle })),
  ];

  return (
    <div ref={rootRef} className="lg-shell relative min-h-screen bg-paper">
      <GradientCanvas reveal={revealRef} mono />
      <div className="lg-tint" aria-hidden="true" />
      <div className="relative z-10">
        <SidebarProvider>
          <App1Sidebar />
          <SidebarInset className="app1-inset min-w-0">
            <header className="app1-topbar sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4 sm:px-6">
              <SidebarTrigger className="-ml-1" />
              <Link href="/app" className="flex items-center gap-2 lg:hidden">
                <span className="flex size-7 items-center justify-center overflow-hidden rounded-lg bg-black p-0.5 ring-1 ring-white/20"><img src="/samhita-emblem.png" alt="" className="h-full w-full object-contain" /></span>
              </Link>
              <span className="display truncate text-[18px] leading-none">{routeLabel}</span>
              <div className="ml-auto flex items-center gap-1.5">
                {quickNav.map((n) => {
                  const active = n.href === '/app' ? pathname === '/app' : pathname?.startsWith(n.href);
                  const I = n.icon;
                  return (
                    <Link
                      key={n.href}
                      href={n.href}
                      title={n.label}
                      aria-label={n.label}
                      className={`hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium transition sm:inline-flex ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                    >
                      <I size={14} />
                      <span className="hidden md:inline">{n.label}</span>
                    </Link>
                  );
                })}
              </div>
            </header>

            {(!online || !backendOnline) && (
              <div className={`flex items-center justify-center gap-2 border-b border-border px-4 py-1.5 text-[12px] font-medium ${!online ? 'bg-[#2c2c2c] text-[#e8e8e8]' : 'bg-secondary text-secondary-foreground'}`}>
                {!online ? <Icon.Offline size={13} /> : <Icon.Info size={13} />}
                {!online
                  ? 'You are offline. Edits stay in this browser tab and sync when the connection returns.'
                  : demoMode
                    ? 'Running on local seeded demo data — start the FastAPI backend on localhost:8000 to switch to live API mode.'
                    : 'Connected through /api proxy to the Samhita backend.'}
              </div>
            )}

            {revokedNotice && (
              <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/50 p-4 backdrop-blur-sm" role="alertdialog" aria-modal>
                <div className="card w-full max-w-md rounded-xl p-6">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-seal/10 text-seal"><Icon.Shield size={20} /></span>
                    <div>
                      <h2 className="display text-[22px]">Access removed</h2>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
                        A partner removed your access to this matter while this tab was open. New reads, edits and live updates from this session are
                        blocked. Any unsent text kept in this tab <strong>was not saved</strong> to the server — your pending edit stayed local and was not sent.
                      </p>
                    </div>
                  </div>
                  <div className="mt-5 flex justify-end">
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        const id = revokedNotice;
                        setRevokedNotice(null);
                        router.replace(`/app?denied=${id}`);
                      }}
                    >
                      Back to my matters
                    </button>
                  </div>
                </div>
              </div>
            )}

            <main className={`min-w-0 flex-1 ${wide ? 'w-full px-4 py-5 sm:px-6 lg:px-8' : 'mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8'}`}>
              {featureBlocked ? (
                <div className="mx-auto max-w-lg py-24 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ink/5 text-ink-faint"><Icon.Lock size={24} /></div>
                  <h1 className="display mt-5 text-[30px]">Feature disabled</h1>
                  <p className="mt-2 text-[13px] text-ink-faint">
                    An administrator has turned off this section for the workspace. Re-enable it from Admin → Workspace.
                  </p>
                  <Link href="/app" className="btn btn-primary mt-5">Back to Updates</Link>
                </div>
              ) : matterAllowed ? children : (
                <div className="mx-auto max-w-lg py-24 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ink/5 text-ink-faint"><Icon.Lock size={24} /></div>
                  <h1 className="display mt-5 text-[30px]">Not found</h1>
                  <p className="mt-2 text-[13px] text-ink-faint">
                    This matter does not exist, or your account does not have access to it. Samhita returns the same response for both cases so
                    private matter names are not disclosed.
                  </p>
                  <Link href="/app" className="btn btn-primary mt-5">Go to my matters</Link>
                </div>
              )}
            </main>
          </SidebarInset>
        </SidebarProvider>
      </div>
      <Toasts />
    </div>
  );
}
