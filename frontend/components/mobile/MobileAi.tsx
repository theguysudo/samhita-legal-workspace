'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSamhita, AiRequest, AiScenario } from '@/lib/store';
import { AI_SCENARIOS, blockText } from '@/lib/demo';
import { Selection } from '@/components/AiComposer';
import { Icon } from '@/components/icons';
import { Chip } from '@/components/Shell';

const STATUS_META: Record<string, { label: string; tone: 'neutral' | 'cobalt' | 'moss' | 'seal' | 'ochre' | 'dark' }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  running: { label: 'Running', tone: 'cobalt' },
  failed: { label: 'Failed', tone: 'seal' },
  waiting_review: { label: 'Waiting for review', tone: 'ochre' },
  completed: { label: 'Completed', tone: 'moss' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  stale: { label: 'Stale — not applied', tone: 'seal' },
  rejected: { label: 'Rejected', tone: 'neutral' },
  blocked: { label: 'Blocked', tone: 'seal' },
};

const SCENARIO_LABEL = Object.fromEntries(AI_SCENARIOS.map((s) => [s.id, s.label])) as Record<AiScenario, string>;

function DiffView({ before, after }: { before: string; after: string }) {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { t: 'same' | 'del' | 'add'; s: string }[] = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ t: 'same', s: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', s: a[i] }); i++; }
    else { out.push({ t: 'add', s: b[j] }); j++; }
  }
  while (i < m) out.push({ t: 'del', s: a[i++] });
  while (j < n) out.push({ t: 'add', s: b[j++] });
  return (
    <p className="text-[14px] leading-relaxed">
      {out.map((o, k) =>
        o.t === 'same' ? <span key={k}>{o.s}</span>
          : o.t === 'del' ? <del key={k} className="rounded bg-seal/10 px-0.5 text-seal decoration-seal/60">{o.s}</del>
            : <ins key={k} className="rounded bg-moss/15 px-0.5 text-moss no-underline">{o.s}</ins>,
      )}
    </p>
  );
}

/** Touch AI composer. Same store actions & 8 demo scenarios as components/AiComposer.tsx. */
export function MobileAi({
  matterId,
  docId,
  branchId,
  selection,
  onClearSelection,
  onGoDoc,
}: {
  matterId: string;
  docId: string;
  branchId: string;
  selection: Selection;
  onClearSelection: () => void;
  onGoDoc: () => void;
}) {
  const { state, user, roleIn, isMember, startAi, cancelAi, retryAi, acceptAi, rejectAi, feedbackAi, undoAi, clearAi, setContext, toast, logActivity, branchHead } = useSamhita();
  const [scenario, setScenario] = useState<AiScenario>('NORMAL');
  const [instruction, setInstruction] = useState('Make this clause clearer without changing the liability amount.');
  const [openId, setOpenId] = useState<string | null>(null);
  const [ctxOpen, setCtxOpen] = useState(false);
  const [editingCtx, setEditingCtx] = useState<number | null>(null);
  const [ctxDraft, setCtxDraft] = useState('');
  const [newCtx, setNewCtx] = useState('');
  const [newCtxSrc, setNewCtxSrc] = useState('');

  const role = roleIn(matterId);
  const canEdit = role === 'partner' || role === 'editor';
  const ctx = state.context[matterId] || [];
  const ctxVer = state.contextVersion[matterId] || 1;
  const reqs = useMemo(() => state.ai.filter((r) => r.docId === docId && r.branchId === branchId).sort((a, b) => b.createdAt - a.createdAt), [state.ai, docId, branchId]);
  const active = reqs.find((r) => r.id === openId) || reqs[0] || null;
  const head = branchHead(branchId);

  useEffect(() => {
    if (!openId && reqs.length) setOpenId(reqs[0].id);
  }, [reqs, openId]);

  const submit = () => {
    if (!selection) {
      toast({ tone: 'warn', title: 'Select a paragraph first', body: 'In Reader, select a sentence you want rewritten, then press Rewrite.' });
      return;
    }
    if (!instruction.trim()) {
      toast({ tone: 'warn', title: 'Add an instruction', body: 'Tell Samhita what to change about the selected text.' });
      return;
    }
    if (!isMember(matterId) || !canEdit) {
      toast({ tone: 'bad', title: 'Not permitted', body: 'Invited reviewers cannot start AI rewrites.' });
      return;
    }
    const id = startAi({ scenario, docId, branchId, blockId: selection.blockId, start: selection.start, end: selection.end, selection: selection.text, instruction: instruction.trim() });
    if (id) {
      setOpenId(id);
      logActivity(matterId, 'AI rewrite requested', `Selected-text rewrite queued (${scenario.toLowerCase().replace(/_/g, ' ')}) on revision ${head?.rev}.`, 'ai');
    }
  };

  const doAccept = (r: AiRequest) => {
    const res = acceptAi(r.id);
    if (res.ok) toast({ tone: 'ok', title: 'Rewrite applied', body: 'Saved as a normal revision on this branch — same review rules as a human edit.' });
    else toast({ tone: 'bad', title: 'Not applied', body: res.error || 'The proposal could not be applied.' });
  };

  const saveCtxEdit = (idx: number) => {
    if (!canEdit) return;
    const next = ctx.map((c, i) => (i === idx ? { ...c, text: ctxDraft.trim() || c.text } : c));
    setContext(matterId, next.map((c) => ({ text: c.text, source: c.source })));
    setEditingCtx(null);
    toast({ tone: 'info', title: `Context v${ctxVer + 1} saved`, body: 'Waiting AI proposals created under older context become stale.' });
  };
  const deleteCtx = (idx: number) => {
    if (!canEdit) return;
    setContext(matterId, ctx.filter((_, i) => i !== idx).map((c) => ({ text: c.text, source: c.source })));
    toast({ tone: 'info', title: `Context v${ctxVer + 1} saved`, body: 'Deleted instruction removed. In-flight proposals become stale.' });
  };
  const addCtx = () => {
    if (!newCtx.trim()) return;
    setContext(matterId, [...ctx.map((c) => ({ text: c.text, source: c.source })), { text: newCtx.trim(), source: newCtxSrc.trim() || 'Manual note' }]);
    setNewCtx(''); setNewCtxSrc('');
  };

  return (
    <div className="space-y-4">
      {/* Composer */}
      <section className="card m-mask-in rounded-2xl p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="eyebrow">Samhita AI · demo engine</div>
            <h2 className="display mt-1 text-[23px] leading-tight">Rewrite the selected text</h2>
          </div>
          <Chip tone="cobalt">No API key</Chip>
        </div>

        <div className="mt-3.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-ink-soft">Selection</span>
            {selection ? (
              <button className="text-[12px] font-semibold text-ink-faint hover:text-seal" onClick={onClearSelection}>Clear</button>
            ) : (
              <button className="text-[12px] font-semibold text-cobalt" onClick={onGoDoc}>Go to Reader →</button>
            )}
          </div>
          {selection ? (
            <blockquote className="rounded-xl border border-cobalt/25 bg-cobalt/[0.045] px-3 py-2.5 text-[13px] leading-relaxed text-ink-soft">
              <span className="m-label mb-1 block !text-cobalt">block {selection.blockId} · chars {selection.start}–{selection.end}</span>
              “{selection.text}”
            </blockquote>
          ) : (
            <div className="rounded-xl border border-dashed border-ink/20 px-3 py-3.5 text-[12.5px] leading-snug text-ink-faint">
              No selection yet. In Reader, tap a paragraph and choose “Rewrite with AI”, or long-press a sentence to select it and press Rewrite.
            </div>
          )}
        </div>

        <div className="mt-3.5">
          <label htmlFor="m-ai-instruction" className="mb-1.5 block text-[12px] font-semibold text-ink-soft">Instruction</label>
          <textarea id="m-ai-instruction" className="input" value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={3} />
        </div>

        <div className="mt-3.5">
          <div className="mb-2 text-[12px] font-semibold text-ink-soft">Scenario <span className="font-normal text-ink-faint">— ai_cases.json behaviour</span></div>
          <div className="grid grid-cols-2 gap-2">
            {AI_SCENARIOS.map((s) => (
              <button
                key={s.id}
                onClick={() => setScenario(s.id)}
                className={`min-h-[64px] rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.98] ${scenario === s.id ? 'border-cobalt bg-cobalt-wash' : 'border-ink/12 bg-paper/50'}`}
                aria-pressed={scenario === s.id}
                title={s.hint}
              >
                <div className={`text-[12.5px] font-semibold leading-tight ${scenario === s.id ? 'text-cobalt-deep' : 'text-ink'}`}>{s.label}</div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-ink-faint">{s.hint}</div>
              </button>
            ))}
          </div>
        </div>

        <button className="btn btn-primary mt-4 w-full" onClick={submit} disabled={!selection || !canEdit}>
          <Icon.Sparkle size={15} /> Ask Samhita to rewrite
        </button>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-ink-faint">
          <span>Input r{head?.rev ?? '?'} · content {head ? head.id.slice(-6) : '—'}</span>
          <span>Context v{ctxVer} · {ctx.length} instruction{ctx.length === 1 ? '' : 's'}</span>
        </div>
        {!canEdit && (
          <div className="mt-2.5 rounded-lg bg-seal/[0.06] px-3 py-2 text-[12px] text-seal">Your role ({role === 'invited_reviewer' ? 'invited reviewer' : 'read-only'}) cannot start AI rewrites.</div>
        )}
      </section>

      {/* Case context (collapsible on mobile) */}
      <section className="card rounded-2xl">
        <button className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left" onClick={() => setCtxOpen((v) => !v)} aria-expanded={ctxOpen}>
          <div>
            <div className="eyebrow">Case context · private to this matter</div>
            <div className="mt-0.5 text-[12px] text-ink-faint">Version v{ctxVer} · {ctx.length} instruction{ctx.length === 1 ? '' : 's'}</div>
          </div>
          <Icon.ChevronDown size={17} className={`shrink-0 text-ink-faint transition ${ctxOpen ? 'rotate-180' : ''}`} />
        </button>
        {ctxOpen && (
          <div className="space-y-2.5 border-t hairline px-4 py-3.5">
            {ctx.length === 0 && <div className="text-[12px] text-ink-faint">No case instructions stored. AI only receives context from this matter.</div>}
            {ctx.map((c, i) => (
              <div key={i} className={`rounded-xl border px-3 py-2.5 ${c.deleted ? 'border-seal/30 bg-seal/[0.04]' : 'border-ink/12 bg-paper/60'}`}>
                {editingCtx === i ? (
                  <div className="space-y-2">
                    <textarea className="input" value={ctxDraft} onChange={(e) => setCtxDraft(e.target.value)} rows={3} aria-label="Edit case instruction" />
                    <div className="flex gap-2">
                      <button className="btn btn-primary btn-sm" onClick={() => saveCtxEdit(i)}>Save</button>
                      <button className="btn btn-sm" onClick={() => setEditingCtx(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-[13px] leading-snug text-ink-soft">{c.text}</div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[10.5px] leading-snug text-ink-faint">{c.source} · v{c.version}{c.editedBy ? ` · ${c.deleted ? 'withdrawn by ' : 'edited by '}${c.editedBy}` : ''}</span>
                      {canEdit && (
                        <span className="flex shrink-0 gap-1">
                          <button className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-faint hover:bg-ink/5" onClick={() => { setEditingCtx(i); setCtxDraft(c.text); }} aria-label="Edit context"><Icon.Edit size={15} /></button>
                          <button className="flex h-11 w-11 items-center justify-center rounded-lg text-seal hover:bg-seal/10" onClick={() => deleteCtx(i)} aria-label="Delete context"><Icon.Trash size={15} /></button>
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
            {canEdit && (
              <div className="space-y-2">
                <input className="input" placeholder="Add an instruction for this case…" value={newCtx} onChange={(e) => setNewCtx(e.target.value)} aria-label="New case instruction" />
                <div className="flex gap-2">
                  <input className="input min-w-0 flex-1" placeholder="Source" value={newCtxSrc} onChange={(e) => setNewCtxSrc(e.target.value)} aria-label="Context source" />
                  <button className="btn shrink-0" onClick={addCtx} disabled={!newCtx.trim()}><Icon.Plus size={14} /> Add</button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Requests */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="eyebrow">Requests on this branch</div>
          <span className="m-label">{reqs.length} total</span>
        </div>
        {reqs.length === 0 && (
          <div className="rounded-2xl border border-dashed border-ink/20 px-4 py-7 text-center text-[12.5px] leading-relaxed text-ink-faint">
            No rewrite requests yet. Pick a scenario and select a paragraph to see queued → running → waiting for review.
          </div>
        )}
        <div className="m-stagger space-y-2.5">
          {reqs.map((r) => {
            const meta = STATUS_META[r.status] || STATUS_META.queued;
            const isOpen = active?.id === r.id;
            const blockNow = head?.blocks.find((b) => b.id === r.blockId);
            const headRev = head?.rev ?? 0;
            const staleByVersion = head && r.inputRevId !== head.id;
            const statusTone =
              r.status === 'stale' || r.status === 'failed' || r.status === 'blocked' ? 'bg-seal/[0.06] text-seal'
                : r.status === 'completed' ? 'bg-moss/[0.07] text-moss'
                  : r.status === 'waiting_review' ? 'bg-ochre/[0.08] text-[#8a5a12]' : 'bg-ink/[0.04] text-ink-soft';
            return (
              <article key={r.id} className={`overflow-hidden rounded-2xl border bg-paper-soft transition ${isOpen ? 'border-cobalt/45 shadow-card' : 'border-ink/12'}`}>
                <button className="flex w-full items-start gap-3 px-3.5 py-3.5 text-left" onClick={() => setOpenId(isOpen ? null : r.id)} aria-expanded={isOpen}>
                  <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${r.status === 'running' || r.status === 'queued' ? 'bg-cobalt-wash text-cobalt' : r.status === 'waiting_review' ? 'bg-ochre/15 text-ochre' : r.status === 'completed' ? 'bg-moss/10 text-moss' : r.status === 'stale' || r.status === 'failed' || r.status === 'blocked' ? 'bg-seal/10 text-seal' : 'bg-ink/5 text-ink-faint'}`}>
                    {r.status === 'running' || r.status === 'queued' ? <Icon.Spinner size={16} /> : r.status === 'waiting_review' ? <Icon.Eye size={16} /> : r.status === 'completed' ? <Icon.Check size={16} /> : r.status === 'stale' || r.status === 'failed' || r.status === 'blocked' ? <Icon.Alert size={16} /> : <Icon.Stop size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-semibold">{SCENARIO_LABEL[r.scenario]}</span>
                      <Chip tone={meta.tone}>{meta.label}</Chip>
                      {r.attempt > 1 && <Chip tone="neutral">attempt {r.attempt}</Chip>}
                      {r.feedback && <Chip tone="neutral">{r.feedback === 'up' ? 'Helpful' : 'Not helpful'}</Chip>}
                    </span>
                    <span className="mt-1.5 block line-clamp-2 text-[12px] leading-snug text-ink-faint">“{r.selection}”</span>
                    <span className="m-label mt-1.5 block truncate">r{r.inputRev} · {r.blockId} · ctx v{r.contextVersion} · {r.proposalId || 'no proposal yet'}</span>
                  </span>
                  <Icon.ChevronDown size={16} className={`mt-2 shrink-0 text-ink-faint transition ${isOpen ? 'rotate-180' : ''}`} />
                </button>

                {isOpen && (
                  <div className="space-y-3 border-t hairline px-3.5 py-3.5">
                    <div className={`rounded-xl px-3 py-2.5 text-[12.5px] leading-snug ${statusTone}`} role="status">{r.statusNote}</div>

                    {(r.status === 'queued' || r.status === 'running') && (
                      <div>
                        <div className="mb-1 flex justify-between text-[10.5px] text-ink-faint"><span>Progress</span><span>{r.status === 'queued' ? 'waiting for engine' : 'preparing reply'}</span></div>
                        <div className="m-progress"><span className={r.status === 'queued' ? 'w-1/4' : 'w-2/3 blink'} /></div>
                      </div>
                    )}

                    {r.proposed && (
                      <div className="space-y-2">
                        <div className="rounded-xl border border-seal/20 bg-seal/[0.025] px-3 py-2.5">
                          <div className="m-label !text-seal">Old text (selected)</div>
                          <p className="mt-1 text-[14px] leading-relaxed text-ink-soft">{r.selection}</p>
                        </div>
                        <div className="rounded-xl border border-moss/25 bg-moss/[0.035] px-3 py-2.5">
                          <div className="m-label !text-moss">Proposed text</div>
                          <div className="mt-1"><DiffView before={r.selection} after={r.proposed} /></div>
                        </div>
                      </div>
                    )}

                    {r.status === 'waiting_review' && (
                      <>
                        {staleByVersion && (
                          <div className="flex items-start gap-2 rounded-xl border border-seal/25 bg-seal/[0.05] px-3 py-2.5 text-[12px] leading-snug text-seal">
                            <Icon.Alert size={14} className="mt-0.5 shrink-0" /> Branch head moved to r{headRev} since this proposal (r{r.inputRev}). Accepting will be blocked — re-run for a fresh proposal.
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          <button className="btn btn-primary col-span-2" onClick={() => doAccept(r)}><Icon.Check size={14} /> Accept as new revision</button>
                          <button className="btn" onClick={() => { rejectAi(r.id); toast({ tone: 'info', title: 'Proposal rejected', body: 'Draft unchanged.' }); }}><Icon.X size={14} /> Reject</button>
                          <button className="btn" onClick={() => startAi({ scenario: r.scenario, docId: r.docId, branchId: r.branchId, blockId: r.blockId, start: r.start, end: r.end, selection: r.selection, instruction: r.instruction })}><Icon.Refresh size={14} /> Run fresh</button>
                        </div>
                        <div className="text-[11px] leading-snug text-ink-faint">On accept: permission, role, context version (v{ctxVer} vs v{r.contextVersion}), branch head (r{headRev} vs r{r.inputRev}), selection text and duplicate-apply are re-checked.</div>
                      </>
                    )}

                    {r.status === 'completed' && (
                      <div className="flex flex-wrap gap-2">
                        <button className="btn btn-sm" onClick={() => undoAi(r.id)}><Icon.Undo size={13} /> Undo as new revision</button>
                        <button className="btn btn-sm" onClick={() => { feedbackAi(r.id, 'up'); toast({ tone: 'ok', title: 'Feedback saved', body: 'Marked helpful.' }); }} disabled={!!r.feedback}>Helpful</button>
                        <button className="btn btn-sm" onClick={() => { feedbackAi(r.id, 'down'); toast({ tone: 'info', title: 'Feedback saved', body: 'Marked not helpful.' }); }} disabled={!!r.feedback}>Not helpful</button>
                      </div>
                    )}

                    {(r.status === 'failed' || r.status === 'blocked') && (
                      <div className="grid grid-cols-2 gap-2">
                        <button className="btn btn-primary" onClick={() => { retryAi(r.id); toast({ tone: 'info', title: `Retry started as attempt ${r.attempt + 1}`, body: 'A new attempt token was issued; old replies are ignored.' }); }}><Icon.Refresh size={14} /> Retry attempt {r.attempt + 1}</button>
                        <button className="btn" onClick={() => clearAi(r.id)}>Dismiss</button>
                      </div>
                    )}

                    {r.status === 'cancelled' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button className="btn btn-primary" onClick={() => startAi({ scenario: r.scenario, docId: r.docId, branchId: r.branchId, blockId: r.blockId, start: r.start, end: r.end, selection: r.selection, instruction: r.instruction })}><Icon.Refresh size={14} /> Start new request</button>
                        <button className="btn" onClick={() => clearAi(r.id)}>Dismiss</button>
                      </div>
                    )}

                    {r.status === 'stale' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button className="btn btn-primary" onClick={() => startAi({ scenario: 'NORMAL', docId: r.docId, branchId: r.branchId, blockId: r.blockId, start: r.start, end: r.end, selection: r.selection, instruction: r.instruction })} disabled={!blockNow}><Icon.Refresh size={14} /> Re-run on current draft</button>
                        <button className="btn" onClick={() => clearAi(r.id)}>Dismiss</button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 border-t hairline pt-3">
                      <span className="mono rounded bg-ink/[0.05] px-1.5 py-1 text-[10px] text-ink-faint">attempt {r.attempt} · token {r.attemptToken}</span>
                      {['queued', 'running'].includes(r.status) && (
                        <button className="btn btn-sm btn-danger" onClick={() => { cancelAi(r.id); toast({ tone: 'warn', title: 'Request cancelled', body: 'Any late reply from this attempt will be discarded.' }); }}><Icon.Stop size={12} /> Cancel request</button>
                      )}
                      {r.deliveredProposals.length > 1 && <span className="text-[10.5px] text-ink-faint">{r.deliveredProposals.length} deliveries recorded</span>}
                    </div>

                    <details className="text-[12px]">
                      <summary className="flex min-h-[44px] cursor-pointer select-none items-center font-semibold text-ink-soft">Event log ({r.log.length})</summary>
                      <ol className="mt-1 space-y-1.5 border-l-2 border-ink/10 pl-3">
                        {r.log.map((l, k) => (
                          <li key={k} className="leading-snug">
                            <span className="mono text-[10px] text-ink-faint">{new Date(l.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</span>{' '}
                            <span className={l.tone === 'bad' ? 'text-seal' : l.tone === 'warn' ? 'text-[#8a5a12]' : l.tone === 'ok' ? 'text-moss' : 'text-ink-soft'}>{l.text}</span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
