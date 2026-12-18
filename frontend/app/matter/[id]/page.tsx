'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useSamhita } from '@/lib/store';
import { AppShell, Avatar, Chip } from '@/components/Shell';
import { MatterHeader, MatterTabs } from '@/components/MatterTabs';
import { Icon } from '@/components/icons';
import { USERS, blockText } from '@/lib/demo';

const STATE_TONE: Record<string, 'neutral' | 'cobalt' | 'ochre' | 'moss' | 'seal'> = {
  Draft: 'neutral',
  'In Review': 'cobalt',
  'Changes Requested': 'seal',
  Approved: 'moss',
  Merged: 'dark' as 'neutral',
};

function Overview() {
  const params = useParams<{ id: string }>();
  const matterId = params.id;
  const { state, getMatter, user, isMember, roleIn } = useSamhita();
  const matter = getMatter(matterId);
  const files = useMemo(() => state.files.filter((f) => f.matter_id === matterId), [state.files, matterId]);
  const members = state.team.filter((t) => t.matter_id === matterId && t.status === 'Active');
  const agreements = files.filter((f) => f.kind === 'docx');
  const branches = state.branches.filter((b) => agreements.some((d) => d.id === b.doc_id));
  const reviews = state.reviewRequests.filter((r) => agreements.some((d) => d.id === r.docId));
  const merges = state.merges.filter((m) => agreements.some((d) => d.id === m.docId));
  const activity = state.activity.filter((a) => a.kind === 'access' || a.kind === 'review' || a.kind === 'merge' || a.kind === 'ai' || a.detail.includes(matter?.name || '___') || true).slice(0, 8);
  const openComments = state.comments.filter((c) => files.some((f) => f.id === c.doc_id) && !c.resolved);
  const role = roleIn(matterId);

  if (!matter || !isMember(matterId) || !user) return null;

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="space-y-5">
          {/* Hero */}
          <section className="relative overflow-hidden rounded-xl border hairline bg-ink p-6 text-paper-soft shadow-card">
            <div className="paper-grain pointer-events-none absolute inset-0 opacity-40" />
            <div className="pointer-events-none absolute -right-4 -top-10 select-none hindi text-[210px] font-bold leading-none text-white/[0.04]" aria-hidden>
              {matter.restricted ? 'नि' : matter.firm_id === 'FIRM-B' ? 'म' : 'स'}
            </div>
            <div className="relative">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone="dark" className="!bg-white/10 !text-paper-soft">{matter.status}</Chip>
                {matter.restricted && <Chip tone="seal" className="!bg-seal !text-white"><Icon.Lock size={10} /> Restricted matter</Chip>}
                <span className="mono text-[11px] text-paper/50">{matter.ref}</span>
              </div>
              <h2 className="display mt-3 max-w-[560px] text-[30px] leading-[1.08] sm:text-[36px]">{matter.name}</h2>
              <p className="mt-2 max-w-[560px] text-[13.5px] leading-relaxed text-paper/70">{matter.summary}</p>
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <Link href={`/matter/${matterId}/editor`} className="btn btn-primary"><Icon.Doc size={14} /> Open editor</Link>
                <Link href={`/matter/${matterId}/merge`} className="btn !border-white/20 !bg-white/10 !text-paper-soft hover:!bg-white/20"><Icon.Merge size={14} /> Merge Studio</Link>
                <Link href={`/matter/${matterId}/files`} className="btn !border-white/20 !bg-transparent !text-paper-soft hover:!bg-white/10"><Icon.Folder size={14} /> Files ({files.length})</Link>
              </div>
            </div>
          </section>

          {/* Stat strip */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Documents', value: files.length, sub: `${agreements.length} editable · ${files.length - agreements.length} PDF`, icon: Icon.Doc, href: `/matter/${matterId}/files` },
              { label: 'Branches', value: branches.length, sub: branches.some((b) => b.name !== 'main') ? 'separate drafts kept apart' : 'main only — branch to start', icon: Icon.Branch, href: `/matter/${matterId}/merge` },
              { label: 'Open comments', value: openComments.length, sub: openComments.some((c) => !c.block_id || c.location_unresolved) ? 'some locations unresolved' : 'anchored to blocks', icon: Icon.Comment, href: `/matter/${matterId}/editor` },
              { label: 'Merges recorded', value: merges.length, sub: reviews.length ? `${reviews.length} review request${reviews.length > 1 ? 's' : ''}` : 'none yet', icon: Icon.Merge, href: `/matter/${matterId}/merge` },
            ].map((s) => {
              const I = s.icon;
              return (
                <Link key={s.label} href={s.href} className="card group rounded-xl p-4 transition hover:-translate-y-0.5 hover:border-cobalt/40">
                  <div className="flex items-center justify-between">
                    <span className="eyebrow">{s.label}</span>
                    <I size={15} className="text-ink-faint transition group-hover:text-cobalt" />
                  </div>
                  <div className="display mt-2.5 text-[32px] leading-none">{s.value}</div>
                  <div className="mt-1.5 text-[11.5px] text-ink-faint">{s.sub}</div>
                </Link>
              );
            })}
          </section>

          {/* Documents */}
          <section className="card rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="eyebrow">Documents &amp; folders</div>
                <h3 className="display mt-1 text-[21px]">Case file</h3>
              </div>
              <Link href={`/matter/${matterId}/files`} className="btn btn-sm">All files <Icon.ArrowRight size={12} /></Link>
            </div>
            <div className="mt-4 divide-y divide-ink/10">
              {files.slice(0, 5).map((f) => (
                <Link key={f.id} href={f.kind === 'docx' ? `/matter/${matterId}/editor?doc=${f.id}` : `/matter/${matterId}/files?open=${f.id}`} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${f.kind === 'pdf' ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}>
                    <Icon.Doc size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold">{f.name}</div>
                    <div className="truncate text-[11.5px] text-ink-faint">{f.folder} · {f.filename} · {f.size}</div>
                  </div>
                  {f.status !== 'Current' && <Chip tone="ochre">{f.status}</Chip>}
                  <span className="hidden text-[11.5px] text-ink-faint sm:inline">{f.issued}</span>
                  <Icon.ChevronRight size={14} className="text-ink-faint" />
                </Link>
              ))}
            </div>
          </section>

          {/* Branches & review */}
          <section className="grid gap-5 md:grid-cols-2">
            <div className="card rounded-xl p-5">
              <div className="flex items-center justify-between">
                <div className="eyebrow">Branches</div>
                <Link href={`/matter/${matterId}/merge`} className="text-[11.5px] font-semibold text-cobalt hover:underline">Open Merge Studio</Link>
              </div>
              <div className="mt-3 space-y-2.5">
                {branches.length === 0 && <div className="text-[12.5px] text-ink-faint">No editable branches yet. Open the first agreement to begin.</div>}
                {branches.map((b) => (
                  <div key={b.id} className="flex items-start gap-2.5 rounded-lg border hairline bg-paper/60 p-3">
                    <Icon.Branch size={15} className="mt-0.5 text-cobalt" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mono text-[12.5px] font-semibold">{b.name}</span>
                        <Chip tone={b.state === 'Approved' ? 'moss' : b.state === 'Merged' ? 'dark' : b.state === 'In Review' ? 'cobalt' : b.state === 'Changes Requested' ? 'seal' : 'neutral'}>{b.state}</Chip>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-ink-faint">head r{b.head_rev} · {b.note}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card rounded-xl p-5">
              <div className="eyebrow">Review requests &amp; approvals</div>
              <div className="mt-3 space-y-2.5">
                {reviews.length === 0 && <div className="text-[12.5px] leading-relaxed text-ink-faint">No review requested yet. Create two branches in Merge Studio, then request review between them.</div>}
                {reviews.slice(0, 4).map((r) => (
                  <div key={r.id} className="rounded-lg border hairline bg-paper/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-semibold">{r.title}</span>
                      <Chip tone={r.status === 'Approved' ? 'moss' : r.status === 'Changes Requested' ? 'seal' : r.status === 'Merged' ? 'dark' : 'cobalt'}>{r.status}</Chip>
                    </div>
                    <div className="mt-1 text-[11.5px] text-ink-faint">into {state.branches.find((b) => b.id === r.targetBranchId)?.name} ← from {state.branches.find((b) => b.id === r.sourceBranchId)?.name}</div>
                  </div>
                ))}
                {state.approvals.filter((a) => agreements.some((d) => d.id === a.docId)).slice(-3).map((a) => (
                  <div key={a.id} className="flex items-center gap-2 text-[11.5px]">
                    <span className={`dot ${a.status === 'active' ? 'bg-moss' : a.status === 'stale' ? 'bg-seal' : 'bg-ink-faint'}`} />
                    <span className="text-ink-soft">Approval #{a.id.slice(-4)} by {USERS.find((u) => u.id === a.approvedBy)?.name.split(' ')[0]} — <strong className={a.status === 'stale' ? 'text-seal' : ''}>{a.status === 'stale' ? 'stale' : a.status}</strong></span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Right rail */}
        <aside className="space-y-5">
          <section className="card rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Team members</div>
              <Link href={`/matter/${matterId}/team`} className="text-[11.5px] font-semibold text-cobalt hover:underline">Manage</Link>
            </div>
            <div className="mt-3 space-y-3">
              {members.map((t) => {
                const u = USERS.find((x) => x.id === t.user_id);
                if (!u) return null;
                return (
                  <div key={t.user_id} className="flex items-center gap-2.5">
                    <Avatar name={u.name} size={32} tone={t.role === 'partner' ? 'ink' : t.role === 'invited_reviewer' ? 'ochre' : 'cobalt'} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-semibold">{u.name}{u.id === user.id ? <span className="ml-1 text-[10.5px] font-normal text-ink-faint">(you)</span> : null}</div>
                      <div className="text-[11px] text-ink-faint">{u.firm}</div>
                    </div>
                    <Chip tone={t.role === 'partner' ? 'dark' : t.role === 'editor' ? 'cobalt' : 'ochre'}>{t.role === 'invited_reviewer' ? 'Reviewer' : t.role === 'partner' ? 'Partner' : 'Editor'}</Chip>
                  </div>
                );
              })}
            </div>
            <p className="mt-4 border-t hairline pt-3 text-[11.5px] leading-relaxed text-ink-faint">
              {role === 'partner'
                ? 'As partner you can change roles, remove access and approve merges. Changes apply to open tabs immediately.'
                : 'Only a partner can change roles, remove access or approve merges. Ask Maya if something needs to change.'}
            </p>
          </section>

          <section className="card rounded-xl p-5">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Recent activity</div>
              <Link href={`/matter/${matterId}/activity`} className="text-[11.5px] font-semibold text-cobalt hover:underline">All</Link>
            </div>
            <div className="mt-3 space-y-3">
              {activity.map((a) => (
                <div key={a.id} className="flex gap-2.5">
                  <span className={`mt-1.5 dot shrink-0 ${a.kind === 'access' ? 'bg-seal' : a.kind === 'merge' || a.kind === 'review' ? 'bg-moss' : a.kind === 'ai' ? 'bg-cobalt' : 'bg-ink-faint'}`} />
                  <div className="min-w-0">
                    <div className="text-[12px] leading-snug"><strong>{a.actor}</strong> <span className="text-ink-soft">{a.action.toLowerCase()}</span></div>
                    <div className="text-[11px] leading-snug text-ink-faint">{a.detail}</div>
                    <div className="mt-0.5 text-[10.5px] text-ink-faint">{a.at}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border hairline bg-cobalt-wash/60 p-4">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-cobalt-deep"><Icon.Map size={15} /> Matter Atlas</div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-cobalt-deep/80">See every matter, branch and document as an isometric map. Optional view, same data.</p>
            <Link href="/atlas" className="btn btn-sm mt-3 !border-cobalt/30 !text-cobalt-deep hover:!bg-white">Open Atlas <Icon.ArrowRight size={12} /></Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function MatterOverviewPage() {
  const params = useParams<{ id: string }>();
  return (
    <AppShell>
      <MatterTabs matterId={params.id} />
      <MatterHeader matterId={params.id} />
      <Overview />
    </AppShell>
  );
}
