'use client';

import React from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { Matter } from '@/lib/demo';
import { Icon } from '@/components/icons';
import { Avatar, Chip } from '@/components/Shell';
import { USERS } from '@/lib/demo';

export function MobileMatters({ matters, onOpen }: { matters: Matter[]; onOpen: (id: string) => void }) {
  const { user, state, roleIn } = useSamhita();
  if (!user) return null;

  const firms = Array.from(new Set(matters.map((m) => m.firm)));
  const myPendingAi = state.ai.filter((r) => r.requesterId === user.id && ['waiting_review', 'running', 'queued'].includes(r.status)).length;
  const awaitingApproval = state.reviewRequests.filter((r) => r.status === 'Approved').length;
  const staleApprovals = state.approvals.filter((a) => a.status === 'stale').length;

  return (
    <div className="space-y-5">
      <section className="m-mask-in relative overflow-hidden rounded-2xl bg-ink p-5 text-paper-soft shadow-card">
        <div className="paper-grain pointer-events-none absolute inset-0 opacity-40" />
        <div className="pointer-events-none absolute -bottom-8 -right-3 select-none hindi text-[150px] font-bold leading-none text-white/[0.05]" aria-hidden>स</div>
        <div className="relative">
          <div className="eyebrow !text-paper/50">Matter HQ · {user.firm}</div>
          <h1 className="display mt-2 text-[30px] leading-[1.05]">Good morning, {user.first}.</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-paper/70">
            {matters.length === 1 ? 'You can see one matter.' : `You can see ${matters.length} matters.`} Everything else stays hidden on this seat too.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { k: 'You see', v: matters.length },
              { k: 'AI pending', v: myPendingAi },
              { k: 'Stale approvals', v: staleApprovals },
            ].map((s) => (
              <div key={s.k} className="rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5">
                <div className="display text-[24px] leading-none">{s.v}</div>
                <div className="mt-1 text-[10px] uppercase tracking-[0.08em] text-paper/55">{s.k}</div>
              </div>
            ))}
          </div>
          {awaitingApproval > 0 && (
            <div className="m-label mt-3 !text-mustard">{awaitingApproval} approved draft{awaitingApproval > 1 ? 's' : ''} ready to merge · open Merge</div>
          )}
        </div>
      </section>

      {matters.length === 0 && (
        <div className="card rounded-2xl p-8 text-center">
          <Icon.Lock size={22} className="mx-auto text-ink-faint" />
          <p className="mt-3 text-[13px] text-ink-faint">No matter is assigned to this seat. Ask a partner for an invitation.</p>
        </div>
      )}

      {firms.map((firm) => (
        <section key={firm}>
          <div className="rule-label mb-2.5">{firm}</div>
          <div className="m-stagger space-y-3">
            {matters.filter((m) => m.firm === firm).map((m) => {
              const files = state.files.filter((f) => f.matter_id === m.id && f.source_id !== 'FOLDER');
              const docs = files.filter((f) => f.kind === 'docx');
              const branches = state.branches.filter((b) => docs.some((d) => d.id === b.doc_id));
              const openComments = state.comments.filter((c) => files.some((f) => f.id === c.doc_id) && !c.resolved).length;
              const reviews = state.reviewRequests.filter((r) => docs.some((d) => d.id === r.docId));
              const activeReview = reviews.filter((r) => ['In Review', 'Changes Requested', 'Approved'].includes(r.status)).length;
              const activeApproval = state.approvals.filter((a) => docs.some((d) => d.id === a.docId) && a.status === 'active').length;
              const stale = state.approvals.filter((a) => docs.some((d) => d.id === a.docId) && a.status === 'stale').length;
              const members = state.team.filter((t) => t.matter_id === m.id && t.status === 'Active');
              const role = roleIn(m.id);
              const pendingAi = state.ai.filter((r) => r.matterId === m.id && ['waiting_review', 'running', 'queued'].includes(r.status)).length;
              return (
                <button
                  key={m.id}
                  onClick={() => onOpen(m.id)}
                  className="card block w-full rounded-2xl p-4 text-left transition active:scale-[0.99]"
                  aria-label={`Open matter ${m.name}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {m.restricted && <Chip tone="seal"><Icon.Lock size={10} /> Restricted</Chip>}
                        <Chip tone={m.status === 'Review' ? 'cobalt' : 'neutral'}>{m.status}</Chip>
                        {role && <Chip tone={role === 'partner' ? 'dark' : role === 'editor' ? 'cobalt' : 'ochre'}>{role === 'invited_reviewer' ? 'Reviewer' : role}</Chip>}
                        {activeApproval > 0 && <Chip tone="moss">Approved · ready</Chip>}
                        {stale > 0 && <Chip tone="seal">Stale approval</Chip>}
                      </div>
                      <h2 className="display mt-2.5 text-[24px] leading-[1.1]">{m.name}</h2>
                      <div className="mt-1 text-[12.5px] text-ink-soft">{m.client} · {m.kind}</div>
                    </div>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border hairline bg-paper text-ink-faint">
                      <Icon.ChevronRight size={18} />
                    </span>
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-[12.5px] leading-relaxed text-ink-faint">{m.summary}</p>
                  <div className="mt-3.5 grid grid-cols-4 gap-2 border-t hairline pt-3">
                    {[
                      { k: 'Files', v: files.length },
                      { k: 'Branches', v: branches.length },
                      { k: 'Notes', v: openComments },
                      { k: 'Review', v: activeReview },
                    ].map((s) => (
                      <div key={s.k}>
                        <div className="display text-[21px] leading-none">{s.v}</div>
                        <div className="mt-1 text-[10px] uppercase tracking-[0.08em] text-ink-faint">{s.k}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="flex -space-x-1.5">
                      {members.map((t) => {
                        const u = USERS.find((x) => x.id === t.user_id);
                        return u ? <span key={t.user_id} className="rounded-full ring-2 ring-paper-soft"><Avatar name={u.name} size={24} tone={t.role === 'partner' ? 'ink' : t.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} /></span> : null;
                      })}
                    </div>
                    <span className="m-label">{pendingAi ? `${pendingAi} AI pending` : m.ref}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      <section className="card rounded-2xl p-4">
        <div className="eyebrow">Your permissions</div>
        <div className="mt-2.5 space-y-2">
          {[
            ['Edit drafts', user.role !== 'invited_reviewer'],
            ['Comment & resolve', true],
            ['Request review', user.role !== 'invited_reviewer'],
            ['Approve & merge', user.role === 'partner'],
            ['Manage access', user.role === 'partner'],
          ].map(([label, ok]) => (
            <div key={label as string} className="flex min-h-[32px] items-center justify-between text-[12.5px]">
              <span className="text-ink-soft">{label}</span>
              {ok ? <Chip tone="moss"><Icon.Check size={10} /> Yes</Chip> : <Chip tone="seal"><Icon.X size={10} /> No</Chip>}
            </div>
          ))}
        </div>
        <p className="mt-2.5 border-t hairline pt-2.5 text-[11.5px] leading-relaxed text-ink-faint">
          Approval is partner-only. Access checks run on the server exactly as on desktop.
        </p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11.5px] text-ink-faint">
        <Link href="/app" className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-cobalt"><Icon.Doc size={13} /> Desktop workspace</Link>
        <Link href="/archive" className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-cobalt"><Icon.Archive size={13} /> Archive shelf</Link>
      </div>
    </div>
  );
}
