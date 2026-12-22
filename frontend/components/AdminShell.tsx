'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, LogOut, ShieldCheck } from 'lucide-react';
import { useSamhita } from '@/lib/store';
import { GradientCanvas } from './GradientCanvas';
import { Toasts } from './Shell';

/**
 * Dedicated administrator console chrome. Deliberately separate from the employee
 * workspace chrome so the admin portal is visually and functionally its own section.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useSamhita();
  const router = useRouter();
  const revealRef = useRef({ v: 1 });
  const rootRef = useRef<HTMLDivElement>(null);

  // Dynamic specular reflection: the glass surfaces react to the pointer, echoing
  // Liquid Glass highlights that respond to movement.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    let px = 50;
    let py = 30;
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
        ? e.target.closest<HTMLElement>('.lg-admin-bar, .card, .lg-panel, .app1-card, .lg-glass-reactive')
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

  const signOut = () => {
    logout();
    router.replace('/admin/login');
  };

  return (
    <div ref={rootRef} className="lg-shell lg-admin-shell relative min-h-screen overflow-x-hidden bg-paper text-ink">
      <GradientCanvas reveal={revealRef} mono />
      <div className="lg-tint" aria-hidden="true" />
      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="mx-auto w-full max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
          <div className="lg-admin-bar flex flex-wrap items-center gap-3 rounded-[24px] px-3.5 py-2.5 sm:px-4">
            <Link href="/admin" className="flex min-w-0 items-center gap-2.5 rounded-xl px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black p-1 ring-1 ring-white/25">
                <img src="/samhita-emblem.png" alt="" className="h-full w-full object-contain" />
              </span>
              <span className="min-w-0">
                <span className="display flex items-center gap-2 text-[18px] leading-none text-foreground">
                  Samhita <span className="hidden text-ink-faint sm:inline">/</span>
                  <span className="hidden text-[15px] font-medium text-ink-soft sm:inline">Admin console</span>
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  <ShieldCheck className="size-2.5" /> Restricted section
                </span>
              </span>
            </Link>

            <div className="ml-auto flex items-center gap-2">
              {user?.isAdmin && (
                <span className="hidden items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11px] text-ink-soft md:inline-flex">
                  Admin session · {user.name}
                </span>
              )}
              <Link href="/app" className="btn btn-sm hidden sm:inline-flex">
                <ArrowLeft className="size-3.5" /> Workspace
              </Link>
              {user?.isAdmin && (
                <button className="btn btn-sm" onClick={signOut} title="End administrator session">
                  <LogOut className="size-3.5" /> Sign out
                </button>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-12 pt-6 sm:px-6 lg:px-8">{children}</main>
        <footer className="mx-auto w-full max-w-[1440px] px-4 pb-5 text-center text-[10.5px] uppercase tracking-[0.16em] text-ink-faint sm:px-6 lg:px-8">
          Administrator access · credentials verified by the Samhita backend
        </footer>
      </div>
      <Toasts />
    </div>
  );
}
