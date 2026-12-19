'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { Icon } from './icons';

export function Avatar({ name, size = 28, tone = 'cobalt' }: { name: string; size?: number; tone?: 'cobalt' | 'ink' | 'seal' | 'moss' | 'ochre' | 'paper' }) {
  const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const tones: Record<string, string> = {
    cobalt: 'bg-cobalt text-white',
    ink: 'bg-ink text-paper-soft',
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
    ok: 'border-moss/40 bg-[#f3f8f5] text-moss',
    warn: 'border-ochre/40 bg-[#fbf5ea] text-[#8a5a12]',
    bad: 'border-seal/40 bg-[#fbf1ef] text-seal',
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
  { href: '/app', label: 'Matters', icon: Icon.Home },
  { href: '/archive', label: 'Archive', icon: Icon.Archive },
  { href: '/atlas', label: 'Atlas', icon: Icon.Map },
  { href: '/studio', label: 'Studio', icon: Icon.Play },
];

export function AppShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const { user, ready, logout, backendOnline, demoMode, myMatters, resetDemo, state, setAfterRevoke } = useSamhita();
  const pathname = usePathname();
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);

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

  return (
    <div className="flex min-h-screen bg-paper">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r hairline bg-paper-soft lg:flex">
        <Link href="/app" className="flex items-center gap-2.5 px-5 pb-4 pt-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-cobalt text-white shadow-[0_6px_16px_-6px_rgba(31,63,196,0.7)]">
            <Icon.Scale size={17} />
          </span>
          <span>
            <span className="display block text-[19px] leading-none">Samhita</span>
            <span className="mt-0.5 block text-[9px] uppercase tracking-[0.2em] text-ink-faint">Legal workspace</span>
          </span>
        </Link>

        <nav className="px-3">
          {NAV.map((n) => {
            const active = n.href === '/app' ? pathname === '/app' : pathname?.startsWith(n.href);
            const I = n.icon;
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`mb-0.5 flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition ${active ? 'bg-ink text-paper-soft' : 'text-ink-soft hover:bg-ink/5 hover:text-ink'}`}
              >
                <I size={15} />
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-5 flex-1 overflow-y-auto px-3 thin-scroll">
          <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Your matters</div>
          {visibleMatters.map((m) => (
            <Link
              key={m.id}
              href={`/matter/${m.id}`}
              className={`mb-0.5 flex items-center gap-2 rounded-md px-3 py-2 text-[12.5px] transition ${activeMatterId === m.id ? 'bg-cobalt-wash font-semibold text-cobalt-deep' : 'text-ink-soft hover:bg-ink/5'}`}
            >
              <span className={`dot ${m.id === 'A-RESTRICTED-002' ? 'bg-seal' : m.firm_id === 'FIRM-B' ? 'bg-ochre' : 'bg-cobalt'}`} />
              <span className="truncate">{m.name}</span>
            </Link>
          ))}
          {visibleMatters.length === 0 && <div className="px-3 text-[12px] text-ink-faint">No matter access.</div>}

          <div className="mt-6 rounded-lg border hairline bg-paper p-3">
            <div className="flex items-center justify-between">
              <span className="eyebrow">Connection</span>
              <span className={`dot ${online && backendOnline ? 'bg-moss' : 'bg-ochre'}`} />
            </div>
            <div className="mt-1.5 text-[12px] font-medium text-ink">
              {!online ? 'Device offline' : backendOnline ? (demoMode ? 'Backend reachable' : 'Backend connected') : 'Demo mode'}
            </div>
            <div className="mt-0.5 text-[11px] leading-snug text-ink-faint">
              {!online
                ? 'Edits queue locally. Saves confirm when you reconnect.'
                : backendOnline
                  ? 'Writes proxy through /api to localhost:8000.'
                  : 'Backend at localhost:8000 not detected. Running on local seeded data.'}
            </div>
            <button onClick={resetDemo} className="btn btn-sm mt-2.5 w-full" title="Restore seeded users, permissions, documents and branches">
              <Icon.Refresh size={12} /> Reset demo data
            </button>
          </div>
        </div>

        <div className="border-t hairline p-3">
          <div className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5">
            <Avatar name={user.name} size={32} tone={user.firm_id === 'FIRM-B' ? 'ochre' : user.role === 'partner' ? 'ink' : 'cobalt'} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{user.name}</div>
              <div className="truncate text-[11px] text-ink-faint">{user.title}</div>
            </div>
            <button
              onClick={() => {
                logout();
                router.replace('/login');
              }}
              className="rounded p-1.5 text-ink-faint hover:bg-ink/5 hover:text-ink"
              title="Sign out"
              aria-label="Sign out"
            >
              <Icon.Logout size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile / top bar */}
        <header className="sticky top-0 z-40 flex h-12 items-center justify-between border-b hairline bg-paper/90 px-4 backdrop-blur lg:hidden">
          <Link href="/app" className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-cobalt text-white"><Icon.Scale size={13} /></span>
            <span className="display text-[16px]">Samhita</span>
          </Link>
          <div className="flex items-center gap-1">
            {NAV.map((n) => {
              const I = n.icon;
              return (
                <Link key={n.href} href={n.href} className="rounded p-2 text-ink-soft hover:bg-ink/5" aria-label={n.label}>
                  <I size={16} />
                </Link>
              );
            })}
            <button onClick={() => { logout(); router.replace('/login'); }} className="rounded p-2 text-ink-soft" aria-label="Sign out">
              <Icon.Logout size={16} />
            </button>
          </div>
        </header>

        {(!online || !backendOnline) && (
          <div className={`flex items-center justify-center gap-2 px-4 py-1.5 text-[12px] font-medium ${!online ? 'bg-[#3a2a10] text-[#f6e7c8]' : 'bg-cobalt-wash text-cobalt-deep'}`}>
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

        <main className={`min-w-0 flex-1 ${wide ? '' : 'mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8'}`}>
          {matterAllowed ? children : (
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
      </div>
      <Toasts />
    </div>
  );
}
