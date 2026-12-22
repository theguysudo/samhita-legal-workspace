'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSamhita } from '@/lib/store';
import { AppShell, Avatar, Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { USERS, type Branch, type Matter } from '@/lib/demo';

function stateTone(state: Branch['state']) {
  return state === 'Approved' ? 'moss' : state === 'Merged' ? 'dark' : state === 'In Review' ? 'cobalt' : state === 'Changes Requested' ? 'seal' : 'neutral';
}

function StudioInner() {
  const { user, state, myMatters, roleIn } = useSamhita();
  const matters = useMemo(() => myMatters(), [myMatters, state.team, user]);
  const [openMatter, setOpenMatter] = useState<string>('');
  if (!user) return null;

  const allDocs = matters.flatMap((m) => state.files.filter((f) => f.matter_id === m.id && f.kind === 'docx'));
  const allDocIds = new Set(allDocs.map((d) => d.id));
  const allBranches = state.branches.filter((b) => allDocIds.has(b.doc_id));
  const reviewRequests = state.reviewRequests.filter((r) => allDocIds.has(r.docId));
  const approvals = state.approvals.filter((a) => allDocIds.has(a.docId));
  const merges = state.merges.filter((m) => allDocIds.has(m.docId));
  const openReviews = reviewRequests.filter((r) => ['Draft', 'In Review', 'Changes Requested', 'Approved'].includes(r.status));
  const activeApprovals = approvals.filter((a) => a.status === 'active');
  const staleApprovals = approvals.filter((a) => a.status === 'stale');

  const matterForDoc = (docId: string): Matter | undefined => matters.find((m) => state.files.some((f) => f.id === docId && f.matter_id === m.id));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Studio · Revisions, review &amp; merge</div>
          <h1 className="display mt-1.5 text-[34px] leading-none sm:text-[40px]">Every draft, every branch, one studio.</h1>
          <p className="mt-2 max-w-[680px] text-[13.5px] leading-relaxed text-ink-soft">
            Studio is the cross-matter control room for drafts, review requests, partner approvals and merges. Open a matter’s Merge Studio to branch,
            compare, resolve conflicts and merge the exact approved revision.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/app" className="btn"><Icon.Home size={14} /> Updates</Link>
          <Link href="/atlas" className="btn"><Icon.Map size={14} /> Matter Atlas</Link>
        </div>
      </header>

      {!matters.some((m) => { const r = roleIn(m.id); return r === 'partner' || r === 'editor'; }) && (
        <div className="flex items-start gap-3 rounded-xl border border-ochre/30 bg-[#232323] px-4 py-3 text-[12.5px] leading-relaxed text-[#d7d7d7]" role="note">
          <Icon.Lock size={15} className="mt-0.5 shrink-0" />
          <div>
            <strong>Read-only Studio for {user.designation || user.title}.</strong> Your role can follow drafts, review requests and approvals here, but branching, requesting review and merging stay with editors and partners.
          </div>
        </div>
      )}

      {/* Summary */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Editable drafts', value: allDocs.length, sub: `${allBranches.length} branch${allBranches.length === 1 ? '' : 'es'}`, icon: Icon.Doc },
          { label: 'Review requests', value: openReviews.length, sub: `${reviewRequests.length} recorded in total`, icon: Icon.Comment },
          { label: 'Active approvals', value: activeApprovals.length, sub: staleApprovals.length ? `${staleApprovals.length} stale — re-approval needed` : 'bound to exact revisions', icon: Icon.Shield },
          { label: 'Merges completed', value: merges.length, sub: merges.length ? 'approved revisions merged' : 'none merged yet', icon: Icon.Merge },
        ].map((s) => {
          const I = s.icon;
          return (
            <div key={s.label} className="card rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="eyebrow">{s.label}</span>
                <I size={15} className="text-ink-faint" />
              </div>
              <div className="display mt-2 text-[30px] leading-none">{s.value}</div>
              <div className="mt-1.5 text-[11.5px] text-ink-faint">{s.sub}</div>
            </div>
          );
        })}
      </section>

      {/* Pipeline explainer */}
      <section className="card rounded-2xl p-5">
        <div className="rule-label">How a change reaches the approved draft</div>
        <div className="mt-4 grid gap-3 md:grid-cols-4">
          {[
            { n: '01', title: 'Draft on a branch', body: 'Editors branch from a saved revision and make changes without touching main.', icon: Icon.Branch },
            { n: '02', title: 'Request review', body: 'Editors request review between two branches; conflicts are detected and resolved with reasons.', icon: Icon.Comment },
            { n: '03', title: 'Partner approval', body: 'A partner approves the exact combined draft. Any later change makes the approval stale.', icon: Icon.Shield },
            { n: '04', title: 'Merge & export', body: 'The approved merge is recorded once, in a single transaction, and can be exported as DOCX.', icon: Icon.Merge },
          ].map((s) => {
            const I = s.icon;
            return (
              <div key={s.n} className="relative rounded-xl border hairline bg-paper/60 p-4">
                <div className="flex items-center justify-between">
                  <span className="mono text-[10.5px] font-semibold text-cobalt">{s.n}</span>
                  <I size={15} className="text-ink-faint" />
                </div>
                <div className="display mt-2 text-[17px] leading-tight">{s.title}</div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">{s.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Matters */}
      {matters.length === 0 && (
        <div className="card rounded-xl p-10 text-center">
          <Icon.Lock size={22} className="mx-auto text-ink-faint" />
          <p className="mt-3 text-[13px] text-ink-faint">No matters are assigned to this account.</p>
        </div>
      )}

      <div className="space-y-5">
        {matters.map((m) => {
          const docs = state.files.filter((f) => f.matter_id === m.id && f.kind === 'docx');
          const role = roleIn(m.id);
          const expanded = openMatter === m.id || (openMatter === '' && docs.length > 0);
          const myMerges = state.merges.filter((mg) => docs.some((d) => d.id === mg.docId));
          const myReviews = state.reviewRequests.filter((r) => docs.some((d) => d.id === r.docId));
          return (
            <section key={m.id} className="card overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline px-5 py-4">
                <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={() => setOpenMatter(expanded && openMatter === m.id ? '__none__' : m.id)} aria-expanded={expanded}>
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${m.restricted ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}>
                    <Icon.Merge size={18} />
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="display text-[22px] leading-none">{m.name}</span>
                      {m.restricted && <Chip tone="seal"><Icon.Lock size={10} /> Restricted</Chip>}
                      <Chip tone={role === 'partner' ? 'dark' : role === 'editor' ? 'cobalt' : 'ochre'}>{role === 'invited_reviewer' ? 'Viewer' : role}</Chip>
                    </span>
                    <span className="mt-1 block text-[11.5px] text-ink-faint">{m.client} · {docs.length} editable draft{docs.length === 1 ? '' : 's'} · {myReviews.length} review{myReviews.length === 1 ? '' : 's'} · {myMerges.length} merge{myMerges.length === 1 ? '' : 's'}</span>
                  </span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/matter/${m.id}/merge`} className="btn btn-sm btn-primary"><Icon.Merge size={12} /> Open Merge Studio</Link>
                  <Link href={`/matter/${m.id}/editor`} className="btn btn-sm"><Icon.Edit size={12} /> Editor</Link>
                  <button type="button" className="rounded p-1.5 text-ink-faint hover:bg-ink/5" onClick={() => setOpenMatter(expanded && openMatter === m.id ? '__none__' : m.id)} aria-label={expanded ? `Collapse ${m.name}` : `Expand ${m.name}`}>
                    <Icon.ChevronDown size={15} className={`transition ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="space-y-4 p-5">
                  {docs.length === 0 && (
                    <div className="rounded-xl border border-dashed border-ink/15 px-4 py-6 text-center text-[12.5px] text-ink-faint">
                      This matter has no editable DOCX draft yet. Upload or import a document under <Link href={`/matter/${m.id}/files`} className="font-semibold text-cobalt hover:underline">Files</Link>.
                    </div>
                  )}
                  {docs.map((doc) => {
                    const branches = state.branches.filter((b) => b.doc_id === doc.id);
                    const docRevs = state.revisions.filter((r) => branches.some((b) => b.id === r.branchId));
                    const docReviews = state.reviewRequests.filter((r) => r.docId === doc.id);
                    const docMerges = state.merges.filter((mg) => mg.docId === doc.id);
                    const docApprovals = state.approvals.filter((a) => a.docId === doc.id);
                    const lastMerge = docMerges[docMerges.length - 1];
                    const canManage = role === 'partner' || role === 'editor';
                    return (
                      <div key={doc.id} className="rounded-xl border hairline bg-paper/50 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Icon.Doc size={15} className="shrink-0 text-cobalt" />
                              <h3 className="truncate text-[14px] font-semibold">{doc.name}</h3>
                              <Chip tone={doc.status === 'Current' ? 'moss' : 'ochre'}>{doc.status}</Chip>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-ink-faint">{doc.filename} · {doc.folder} · {docRevs.length} saved revision{docRevs.length === 1 ? '' : 's'}</div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {branches.length >= 2 ? (
                              <Link href={`/matter/${m.id}/merge?doc=${doc.id}&into=${branches.find((b) => b.name === 'main')?.id || branches[0].id}&from=${branches.find((b) => b.name !== 'main')?.id || branches[1].id}`} className="btn btn-sm btn-primary">
                                <Icon.Merge size={12} /> Compare branches
                              </Link>
                            ) : (
                              <Link href={`/matter/${m.id}/merge?doc=${doc.id}`} className="btn btn-sm btn-primary"><Icon.Merge size={12} /> Open Merge Studio</Link>
                            )}
                            <Link href={`/matter/${m.id}/editor?doc=${doc.id}`} className="btn btn-sm"><Icon.Edit size={12} /> {canManage ? 'Edit / branch' : 'View draft'}</Link>
                          </div>
                        </div>

                        {/* Branch lanes */}
                        <div className="mt-3.5 space-y-2">
                          {branches.length === 0 && (
                            <div className="rounded-lg border border-dashed border-ink/15 px-3 py-3 text-[12px] text-ink-faint">
                              No branch yet. {canManage ? <>Open the editor and use <strong>Branch from r1</strong> to start a draft.</> : <>An editor needs to create the first branch.</>}
                            </div>
                          )}
                          {[...branches].sort((a, b) => (a.name === 'main' ? -1 : b.name === 'main' ? 1 : a.name.localeCompare(b.name))).map((b) => {
                            const head = state.revisions.find((r) => r.id === b.head_id) || state.revisions.filter((r) => r.branchId === b.id).sort((x, y) => y.rev - x.rev)[0];
                            const author = USERS.find((u) => u.id === (head?.authorId || b.author_id));
                            const isMain = b.name === 'main';
                            const revCount = state.revisions.filter((r) => r.branchId === b.id).length;
                            return (
                              <div key={b.id} className="flex items-center gap-3 rounded-lg border hairline bg-paper-soft px-3 py-2">
                                <div className="flex w-28 shrink-0 items-center gap-1.5">
                                  <span className={`h-6 w-1 rounded-full ${isMain ? 'bg-ink' : 'bg-cobalt'}`} />
                                  <span className={`mono truncate text-[12px] font-semibold ${isMain ? '' : 'text-cobalt-deep'}`}>{b.name}</span>
                                </div>
                                <div className="hidden min-w-0 flex-1 sm:block">
                                  <div className="h-1.5 w-full rounded-full bg-ink/10">
                                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, 20 + revCount * 18)}%`, background: isMain ? 'var(--ink)' : 'var(--cobalt)' }} />
                                  </div>
                                  <div className="mt-1 truncate text-[10.5px] text-ink-faint">{b.note}</div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <span className="mono rounded bg-ink/[0.06] px-1.5 py-0.5 text-[10.5px] font-semibold">r{head?.rev ?? b.head_rev}</span>
                                  <Chip tone={stateTone(b.state)}>{b.state}</Chip>
                                </div>
                                {author && <span className="hidden shrink-0 items-center gap-1 md:flex"><Avatar name={author.name} size={20} tone={author.id === 'A-PARTNER' ? 'ink' : 'cobalt'} /><span className="text-[11px] text-ink-faint">{author.first}</span></span>}
                              </div>
                            );
                          })}
                        </div>

                        {(docReviews.length > 0 || docApprovals.length > 0 || lastMerge) && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t hairline pt-3 text-[11.5px]">
                            {docReviews.slice(-2).map((r) => (
                              <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full border hairline bg-paper-soft px-2.5 py-1 text-ink-soft">
                                <Icon.Comment size={11} className="text-cobalt" /> {r.title} <Chip tone={r.status === 'Approved' ? 'moss' : r.status === 'Merged' ? 'dark' : r.status === 'Changes Requested' ? 'seal' : 'cobalt'}>{r.status}</Chip>
                              </span>
                            ))}
                            {docApprovals.slice(-1).map((a) => (
                              <span key={a.id} className="inline-flex items-center gap-1.5 rounded-full border hairline bg-paper-soft px-2.5 py-1 text-ink-soft">
                                <Icon.Shield size={11} className={a.status === 'active' ? 'text-moss' : a.status === 'stale' ? 'text-seal' : 'text-ink-faint'} /> Approval #{a.id.slice(-4)} · <strong className={a.status === 'stale' ? 'text-seal' : ''}>{a.status}</strong>
                              </span>
                            ))}
                            {lastMerge && (
                              <span className="inline-flex items-center gap-1.5 rounded-full border hairline bg-paper-soft px-2.5 py-1 text-ink-soft">
                                <Icon.Merge size={11} className="text-moss" /> Merged r{lastMerge.mergedRev} by {USERS.find((u) => u.id === lastMerge.mergedBy)?.name || lastMerge.mergedBy}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <AppShell>
      <StudioInner />
    </AppShell>
  );
}
