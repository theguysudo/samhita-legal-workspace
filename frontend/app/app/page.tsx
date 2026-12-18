'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { AppShell, Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { USERS } from '@/lib/demo';

function MattersHome() {
  const { user, state, myMatters, getMatter, backendOnline, demoMode, roleIn } = useSamhita();
  const params = useSearchParams();
  const denied = params.get('denied');
  const [tick, setTick] = useState(0);

  // Recompute visible matters whenever the team table changes (e.g. role/removal applied)
  const matters = useMemo(() => myMatters(), [myMatters, state.team, user, tick]);
  const allFirms = Array.from(new Set(matters.map((m) => m.firm)));
  const deniedMatter = denied ? getMatter(denied) : undefined;

  useEffect(() => {
    setTick((t) => t + 1);
  }, [state.team]);

  if (!user) return null;

  return (
    <div className="space-y-6">
      {denied && (
        <div className="fade-up flex items-start gap-3 rounded-lg border border-seal/30 bg-[#fbf1ef] px-4 py-3 text-seal" role="alert">
          <Icon.Alert size={16} className="mt-0.5 shrink-0" />
          <div className="text-[13px]">
            <strong>Access removed.</strong> You no longer have access to {deniedMatter ? <em>{deniedMatter.name}</em> : 'that matter'}. New reads, edits and
            live updates are blocked. Any unsent text in the open tab <strong>was not saved</strong>.
            {deniedMatter && <span className="block text-[12px] opacity-80">The server answers 404 NOT_FOUND_OR_FORBIDDEN for every document, preview link and search query in this matter.</span>}
          </div>
        </div>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Matter HQ · {user.firm}</div>
          <h1 className="display mt-1.5 text-[34px] leading-none sm:text-[40px]">Good morning, {user.first}.</h1>
          <p className="mt-2 max-w-[620px] text-[13.5px] text-ink-soft">
            {matters.length === 1
              ? 'You can see one matter.'
              : `You can see ${matters.length} matters.`}{' '}
            Everything else — clients, files, search results and live channels — is hidden from this account.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/archive" className="btn"><Icon.Archive size={14} /> Open Archive</Link>
          <Link href="/atlas" className="btn"><Icon.Map size={14} /> Matter Atlas</Link>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {allFirms.map((firm) => (
            <section key={firm}>
              <div className="rule-label mb-2.5">{firm}</div>
              <div className="grid gap-4 sm:grid-cols-2">
                {matters.filter((m) => m.firm === firm).map((m) => {
                  const files = state.files.filter((f) => f.matter_id === m.id);
                  const docs = files.filter((f) => f.kind === 'docx');
                  const branches = state.branches.filter((b) => docs.some((d) => d.id === b.doc_id));
                  const members = state.team.filter((t) => t.matter_id === m.id && t.status === 'Active');
                  const openComments = state.comments.filter((c) => files.some((f) => f.id === c.doc_id) && !c.resolved).length;
                  const pendingReview = state.reviewRequests.filter((r) => docs.some((d) => d.id === r.docId) && ['In Review', 'Changes Requested', 'Approved'].includes(r.status)).length;
                  const myRole = roleIn(m.id);
                  return (
                    <Link
                      key={m.id}
                      href={`/matter/${m.id}`}
                      className="group relative flex flex-col overflow-hidden rounded-xl border border-ink/12 bg-paper-soft p-5 shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-cobalt/45 hover:shadow-lift"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-1.5">
                            {m.restricted && <Chip tone="seal"><Icon.Lock size={10} /> Restricted</Chip>}
                            <Chip tone={m.status === 'Review' ? 'cobalt' : 'neutral'}>{m.status}</Chip>
                          </div>
                          <h2 className="display mt-2.5 text-[25px] leading-tight">{m.name}</h2>
                          <div className="mt-0.5 text-[12.5px] text-ink-soft">{m.client}</div>
                        </div>
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border hairline bg-paper text-ink-faint transition group-hover:border-cobalt group-hover:bg-cobalt group-hover:text-white">
                          <Icon.ArrowRight size={16} />
                        </span>
                      </div>
                      <p className="mt-3 line-clamp-2 text-[12.5px] leading-relaxed text-ink-faint">{m.summary}</p>
                      <div className="mt-4 grid grid-cols-4 gap-2 border-t hairline pt-3.5">
                        {[
                          { k: 'Files', v: files.length },
                          { k: 'Branches', v: branches.length },
                          { k: 'Open notes', v: openComments },
                          { k: 'In review', v: pendingReview },
                        ].map((s) => (
                          <div key={s.k}>
                            <div className="display text-[21px] leading-none">{s.v}</div>
                            <div className="mt-1 text-[10px] uppercase tracking-[0.08em] text-ink-faint">{s.k}</div>
                          </div>
                        ))}
                      </div>
                      <div className="mt-3.5 flex items-center justify-between">
                        <div className="flex -space-x-1.5">
                          {members.map((t) => {
                            const u = USERS.find((x) => x.id === t.user_id);
                            return u ? <span key={t.user_id} className="rounded-full ring-2 ring-paper-soft"><Avatar name={u.name} size={24} tone={t.role === 'partner' ? 'ink' : t.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} /></span> : null;
                          })}
                        </div>
                        <span className="text-[11px] text-ink-faint">
                          Your role: <strong className="text-ink">{myRole === 'invited_reviewer' ? 'Invited reviewer' : myRole}</strong> · {m.ref}
                        </span>
                      </div>
                    </Link>
                  );
                })}

                {matters.filter((m) => m.firm === firm).length === 1 && (
                  <div className="hidden items-center justify-center rounded-xl border border-dashed border-ink/15 p-5 text-center text-[12px] text-ink-faint sm:flex">
                    Other matters at this firm exist but are not shown to your account.
                  </div>
                )}
              </div>
            </section>
          ))}

          {matters.length === 0 && (
            <div className="card rounded-xl p-10 text-center">
              <Icon.Lock size={22} className="mx-auto text-ink-faint" />
              <p className="mt-3 text-[13px] text-ink-faint">No matter is assigned to this account. Ask a partner for an invitation.</p>
            </div>
          )}
        </div>

        {/* Right rail */}
        <aside className="space-y-4">
          <div className="card rounded-xl p-4">
            <div className="eyebrow">Your permissions</div>
            <div className="mt-3 space-y-2">
              {[
                ['Edit drafts', user.role !== 'invited_reviewer'],
                ['Create branches', user.role !== 'invited_reviewer'],
                ['Comment & resolve', true],
                ['Approve combined draft', user.role === 'partner'],
                ['Merge approved version', user.role === 'partner'],
                ['Manage members & invites', user.role === 'partner'],
              ].map(([label, ok]) => (
                <div key={label as string} className="flex items-center justify-between text-[12.5px]">
                  <span className="text-ink-soft">{label}</span>
                  {ok ? <Chip tone="moss"><Icon.Check size={10} /> Yes</Chip> : <Chip tone="seal"><Icon.X size={10} /> No</Chip>}
                </div>
              ))}
            </div>
            <p className="mt-3 border-t hairline pt-3 text-[11.5px] leading-relaxed text-ink-faint">
              Approval is limited to a partner. An editor can request review and resolve conflicts, but cannot merge.
            </p>
          </div>

          <div className="card rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Workspace state</div>
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${backendOnline ? 'text-moss' : 'text-ochre'}`}>
                <span className={`dot ${backendOnline ? 'bg-moss' : 'bg-ochre'}`} /> {backendOnline ? 'API reachable' : 'Demo data'}
              </span>
            </div>
            <p className="mt-2.5 text-[12px] leading-relaxed text-ink-faint">
              {backendOnline
                ? 'The UI talks to the backend through the Next.js /api proxy. Seeded data is mirrored locally for the demo screens.'
                : 'The FastAPI backend on localhost:8000 was not detected. You are viewing the built-in seeded demo: roles, permissions, branches, merge and the eight AI failure cases all work locally.'}
            </p>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-ink-faint">
              <Icon.Info size={13} /> {demoMode ? 'Demo mode' : 'Live API'} · password <span className="mono">{'samhita-demo'}</span>
            </div>
          </div>

          <div className="card rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Recent activity</div>
              <span className="text-[11px] text-ink-faint">from your matters</span>
            </div>
            <div className="mt-3 space-y-3">
              {state.activity
                .filter((a) => matters.some((m) => state.files.some((f) => f.matter_id === m.id) || m.id === 'A-ACQ-001' || m.id === a.detail))
                .slice(0, 5)
                .map((a) => (
                  <div key={a.id} className="flex gap-2.5">
                    <span className={`mt-1.5 dot shrink-0 ${a.kind === 'access' ? 'bg-seal' : a.kind === 'merge' || a.kind === 'review' ? 'bg-moss' : a.kind === 'ai' ? 'bg-cobalt' : 'bg-ink-faint'}`} />
                    <div className="min-w-0">
                      <div className="text-[12px] leading-snug"><strong>{a.actor}</strong> <span className="text-ink-soft">{a.action.toLowerCase()}</span></div>
                      <div className="truncate text-[11px] text-ink-faint">{a.detail}</div>
                      <div className="text-[10.5px] text-ink-faint">{a.at}</div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function AppPage() {
  return (
    <AppShell>
      <React.Suspense fallback={<div className="py-20 text-center text-ink-faint">Loading matters…</div>}>
        <MattersHome />
      </React.Suspense>
    </AppShell>
  );
}
