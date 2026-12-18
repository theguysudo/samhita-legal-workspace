'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { DEMO_PASSWORD, USERS, MATTERS } from '@/lib/demo';
import { Icon } from '@/components/icons';
import { Avatar, Toasts } from '@/components/Shell';

const ROLE_TONE: Record<string, string> = {
  partner: 'chip-dark',
  editor: 'chip-cobalt',
  invited_reviewer: 'chip-ochre',
};

const PERSONA: Record<string, { blurb: string; powers: string; accent: string }> = {
  'A-PARTNER': { blurb: 'Runs both Mehta & Rao matters. The only role that can approve a combined draft and merge, or change who has access.', powers: 'Edit · Branch · Review · Approve · Merge · Manage access', accent: 'bg-ink' },
  'A-EDITOR-1': { blurb: 'Works on Sahyadri and the restricted Aravali dispute. Edits, branches, comments and requests review.', powers: 'Edit · Branch · Comment · Request review · Resolve conflicts', accent: 'bg-cobalt' },
  'A-EDITOR-2': { blurb: 'Works on Sahyadri only. Must never see the Aravali brief or any Malabar file — even by direct link or search.', powers: 'Edit · Branch · Comment · Request review', accent: 'bg-cobalt-bright' },
  'A-REVIEWER': { blurb: 'Outside specialist invited to the Sahyadri case only. Can read and comment, but cannot edit or approve.', powers: 'View · Comment · Resolve & reopen', accent: 'bg-ochre' },
  'B-MEMBER': { blurb: 'Partner at Iyer & Menon Associates. Sees the Malabar supplier matter only — no Mehta & Rao matter or file.', powers: 'Edit · Approve · Merge (Malabar matter only)', accent: 'bg-ochre' },
};

export default function LoginPage() {
  const { user, ready, login, backendOnline, demoMode } = useSamhita();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ready && user) router.replace('/app');
  }, [ready, user, router]);

  const signIn = async (id: string) => {
    setBusy(id);
    setError(null);
    const res = await login(id);
    setBusy(null);
    if (res.ok) router.replace('/app');
    else setError(res.error || 'Could not sign in.');
  };

  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      {/* Left editorial panel */}
      <section className="relative flex min-h-[300px] flex-col justify-between overflow-hidden bg-ink px-7 py-7 text-paper-soft sm:px-10 lg:min-h-screen lg:px-12 lg:py-10">
        <div className="paper-grain pointer-events-none absolute inset-0 opacity-40" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 select-none hindi text-[300px] font-bold leading-none text-white/[0.045] sm:text-[420px]" aria-hidden>
          संहिता
        </div>
        <div className="pointer-events-none absolute right-[-90px] top-[18%] hidden h-56 w-56 rounded-full border border-white/10 lg:block">
          <div className="absolute inset-5 rounded-full border border-white/10" />
          <div className="absolute inset-11 rounded-full border border-white/10" />
        </div>

        <div className="relative flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-paper-soft text-ink"><Icon.Scale size={19} /></span>
            <div>
              <div className="display text-[22px] leading-none">Samhita</div>
              <div className="mt-1 text-[9px] uppercase tracking-[0.22em] text-paper/50">A legal workspace · 2027</div>
            </div>
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[10px] uppercase tracking-[0.16em] text-paper/70 sm:inline-flex">
            <span className="dot bg-[#7bd3a5]" /> Local demo
          </span>
        </div>

        <div className="relative mt-10 lg:mt-0">
          <div className="eyebrow !text-paper/50">Fictional counsel · June 2027</div>
          <h1 className="display mt-3 max-w-[480px] text-[38px] leading-[1.04] sm:text-[46px] lg:text-[52px]">
            One agreement. Two firms. <span className="display-italic text-[#9eb2ff]">Every word accounted for.</span>
          </h1>
          <p className="mt-5 max-w-[440px] text-[14px] leading-relaxed text-paper/70">
            Draft, comment, review and merge with sources kept attached to every claim. Pick a role card to enter the workspace as one of the five
            fictional lawyers.
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            {['Evidence-linked editor', 'Live save states', 'Three-way merge', 'Approval that can go stale', 'Demo AI with 8 failure cases'].map((t) => (
              <span key={t} className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-paper/75">{t}</span>
            ))}
          </div>
        </div>

        <div className="relative mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-paper/50">
          <span>Mehta &amp; Rao Legal · New Delhi</span>
          <span>Iyer &amp; Menon Associates · Bengaluru</span>
          <Link href="/archive" className="inline-flex items-center gap-1 text-[#9eb2ff] hover:text-white">
            Visit the Archive <Icon.ArrowRight size={12} />
          </Link>
        </div>
      </section>

      {/* Right role cards */}
      <section className="relative flex flex-col justify-center px-5 py-8 sm:px-10 lg:px-14 lg:py-10">
        <div className="mx-auto w-full max-w-[760px]">
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="eyebrow">Sign in · choose a persona</div>
              <h2 className="display mt-1.5 text-[30px] leading-tight">Who is working today?</h2>
            </div>
            <span className={`hidden items-center gap-1.5 text-[11px] font-medium sm:inline-flex ${backendOnline ? 'text-moss' : 'text-ochre'}`}>
              <span className={`dot ${backendOnline ? 'bg-moss' : 'bg-ochre'}`} />
              {backendOnline ? (demoMode ? 'Backend reachable' : 'API connected') : 'Demo data'}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] text-ink-faint">
            Every account uses the local demo password <code className="mono rounded bg-ink/5 px-1.5 py-0.5 text-[12px] text-ink">{DEMO_PASSWORD}</code>. No real credentials exist in this project.
          </p>

          {error && (
            <div className="mt-4 flex items-center gap-2 rounded-md border border-seal/30 bg-seal/5 px-3 py-2 text-[12.5px] text-seal">
              <Icon.Alert size={14} /> {error}
            </div>
          )}

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {USERS.map((u, idx) => {
              const persona = PERSONA[u.id];
              const memberMatters = MATTERS.filter((m) => m.members.includes(u.id));
              return (
                <button
                  key={u.id}
                  onClick={() => signIn(u.id)}
                  disabled={busy !== null}
                  className={`group relative overflow-hidden rounded-xl border border-ink/12 bg-paper-soft p-4 text-left shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-cobalt/45 hover:shadow-lift disabled:opacity-60 ${idx === 0 ? 'sm:col-span-2' : ''}`}
                  aria-label={`Sign in as ${u.name}, ${u.title}`}
                >
                  <span className={`absolute inset-y-0 left-0 w-1 ${persona.accent}`} />
                  <div className="flex items-start gap-3">
                    <Avatar name={u.name} size={40} tone={u.firm_id === 'FIRM-B' ? 'ochre' : idx === 0 ? 'ink' : 'cobalt'} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="display text-[19px] leading-none">{u.name}</span>
                        <span className={`chip ${ROLE_TONE[u.role]}`}>{u.role === 'invited_reviewer' ? 'Invited reviewer' : u.role === 'partner' ? 'Partner' : 'Editor'}</span>
                        {idx === 0 && <span className="chip chip-seal">approves &amp; merges</span>}
                        {u.id === 'A-REVIEWER' && <span className="chip chip-seal">cannot edit</span>}
                      </div>
                      <div className="mt-1 text-[11.5px] text-ink-faint">{u.title} · {u.firm}</div>
                      <p className="mt-2 text-[12.5px] leading-snug text-ink-soft">{persona.blurb}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
                      <div className="mt-3 flex items-center justify-between border-t hairline pt-2.5">
                        <span className="text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">{persona.powers}</span>
                        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-cobalt opacity-0 transition group-hover:opacity-100">
                          {busy === u.id ? <Icon.Spinner size={13} /> : <>Enter <Icon.ArrowRight size={13} /></>}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            <div className="flex flex-col justify-between rounded-xl border border-dashed border-ink/20 bg-paper/60 p-4">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-semibold text-ink">
                  <Icon.Shield size={15} className="text-cobalt" /> Access is enforced twice
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
                  Firm membership and matter permission are both checked on the server for every read, search, preview, download and live subscription.
                  Denied files answer <span className="mono text-[11px]">404 NOT_FOUND_OR_FORBIDDEN</span> with no name attached.
                </p>
              </div>
              <div className="mt-3 text-[11px] text-ink-faint">
                Removing access blocks new work — it cannot erase a file someone already downloaded.
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-ink-faint">
            <span>No account? You can also open the <Link href="/archive" className="font-semibold text-cobalt hover:underline">Archive</Link> or <Link href="/atlas" className="font-semibold text-cobalt hover:underline">Matter Atlas</Link> without signing in.</span>
            <button
              className="btn btn-sm"
              onClick={async () => {
                setBusy('A-EDITOR-1');
                const r = await login('A-EDITOR-1');
                setBusy(null);
                if (r.ok) router.replace('/app');
              }}
            >
              <Icon.Play size={12} /> Quick demo as Arjun
            </button>
          </div>
        </div>
      </section>
      <Toasts />
    </div>
  );
}
