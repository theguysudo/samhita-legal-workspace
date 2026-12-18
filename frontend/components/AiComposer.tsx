'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSamhita, AiRequest, AiScenario } from '@/lib/store';
import { AI_SCENARIOS } from '@/lib/demo';
import { Chip } from './Shell';
import { Icon } from './icons';

export type Selection = { blockId: string; start: number; end: number; text: string } | null;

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

const SCENARIO_LABEL: Record<AiScenario, string> = Object.fromEntries(AI_SCENARIOS.map((s) => [s.id, s.label])) as Record<AiScenario, string>;

function timeStr(t: number) {
  return new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function DiffView({ before, after }: { before: string; after: string }) {
  // word-level diff (LCS) — small strings, O(n*m) is fine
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
  while (i < m) { out.push({ t: 'del', s: a[i++] }); }
  while (j < n) { out.push({ t: 'add', s: b[j++] }); }
  return (
    <p className="text-[13px] leading-relaxed">
      {out.map((o, k) =>
        o.t === 'same' ? (
          <span key={k}>{o.s}</span>
        ) : o.t === 'del' ? (
          <del key={k} className="rounded bg-seal/10 px-0.5 text-seal decoration-seal/60">{o.s}</del>
        ) : (
          <ins key={k} className="rounded bg-moss/15 px-0.5 text-moss no-underline">{o.s}</ins>
        ),
      )}
    </p>
  );
}

export function AiComposer({ matterId, docId, branchId, selection, onClearSelection, onApplied }: { matterId: string; docId: string; branchId: string; selection: Selection; onClearSelection: () => void; onApplied?: (revId: string) => void }) {
  const { state, user, roleIn, isMember, startAi, cancelAi, retryAi, acceptAi, rejectAi, feedbackAi, undoAi, clearAi, setContext, toast, logActivity, branchHead } = useSamhita();
  const [scenario, setScenario] = useState<AiScenario>('NORMAL');
  const [instruction, setInstruction] = useState('Make this clause clearer without changing the liability amount.');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editingCtx, setEditingCtx] = useState<number | null>(null);
  const [ctxDraft, setCtxDraft] = useState('');
  const [newCtx, setNewCtx] = useState('');
  const [newCtxSrc, setNewCtxSrc] = useState('');

  const role = roleIn(matterId);
  const canEdit = role === 'partner' || role === 'editor';
  const ctx = state.context[matterId] || [];
  const ctxVer = state.contextVersion[matterId] || 1;
  const reqs = useMemo(() => state.ai.filter((r) => r.docId === docId && r.branchId === branchId), [state.ai, docId, branchId]);
  const active = reqs.find((r) => r.id === openId) || reqs[0] || null;
  const head = branchHead(branchId);

  useEffect(() => {
    if (!openId && reqs.length) setOpenId(reqs[0].id);
  }, [reqs, openId]);

  const submit = () => {
    if (!selection) {
      toast({ tone: 'warn', title: 'Select a sentence first', body: 'Highlight the text you want rewritten inside the draft, then press Ask Samhita.' });
      return;
    }
    if (!instruction.trim()) {
      toast({ tone: 'warn', title: 'Add an instruction', body: 'Tell Samhita what to change about the selected text.' });
      return;
    }
    if (!isMember(matterId) || !canEdit) {
      toast({ tone: 'bad', title: 'Not permitted', body: 'Invited reviewers cannot start AI rewrites. Only a partner or editor with current access may.' });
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
    if (res.ok) {
      toast({ tone: 'ok', title: 'Rewrite applied', body: 'Saved as a normal revision on this branch — same review rules as a human edit.' });
      onApplied?.(r.appliedRevId || '');
    } else {
      toast({ tone: 'bad', title: 'Not applied', body: res.error || 'The proposal could not be applied.' });
    }
  };

  const saveCtxEdit = (idx: number) => {
    if (!canEdit) return;
    const next = ctx.map((c, i) => (i === idx ? { ...c, text: ctxDraft.trim() || c.text } : c));
    setContext(matterId, next.map((c) => ({ text: c.text, source: c.source })));
    setEditingCtx(null);
    toast({ tone: 'info', title: `Context v${ctxVer + 1} saved`, body: 'Waiting AI proposals created under an older context become stale.' });
  };
  const deleteCtx = (idx: number) => {
    if (!canEdit) return;
    setContext(matterId, ctx.filter((_, i) => i !== idx).map((c) => ({ text: c.text, source: c.source })));
    toast({ tone: 'info', title: `Context v${ctxVer + 1} saved`, body: 'Deleted instruction removed. In-flight proposals that used it will be marked stale.' });
  };
  const addCtx = () => {
    if (!newCtx.trim()) return;
    setContext(matterId, [...ctx.map((c) => ({ text: c.text, source: c.source })), { text: newCtx.trim(), source: newCtxSrc.trim() || 'Manual note' }]);
    setNewCtx('');
    setNewCtxSrc('');
  };

  return (
    <div className="space-y-4">
      {/* Composer */}
      <section className="card rounded-xl p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="eyebrow">Samhita AI · demo engine</div>
            <h3 className="display mt-1 text-[21px] leading-tight">Rewrite the selected text</h3>
          </div>
          <Chip tone="cobalt">No API key needed</Chip>
        </div>

        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-ink-soft">Selection</span>
            {selection ? (
              <button className="text-[11px] text-ink-faint hover:text-seal" onClick={onClearSelection}>Clear selection</button>
            ) : (
              <span className="text-[11px] text-ink-faint">Highlight text in the draft</span>
            )}
          </div>
          {selection ? (
            <blockquote className="rounded-lg border border-cobalt/25 bg-cobalt/[0.045] px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-soft">
              <span className="mono mb-1 block text-[10px] uppercase tracking-[0.08em] text-cobalt">block {selection.blockId} · chars {selection.start}–{selection.end}</span>
              “{selection.text}”
            </blockquote>
          ) : (
            <div className="rounded-lg border border-dashed border-ink/20 px-3 py-3 text-[12px] text-ink-faint">
              Select a sentence in the draft — for example the liability cap sentence in clause 2 — and it appears here with its block ID and character offsets.
            </div>
          )}
        </div>

        <div className="mt-3">
          <label htmlFor="ai-instruction" className="mb-1 block text-[11.5px] font-semibold text-ink-soft">Instruction</label>
          <textarea id="ai-instruction" className="input min-h-[58px] resize-y" value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2} />
        </div>

        <div className="mt-3">
          <div className="mb-1.5 text-[11.5px] font-semibold text-ink-soft">Scenario <span className="font-normal text-ink-faint">— ai_cases.json behaviour</span></div>
          <div className="grid grid-cols-2 gap-1.5">
            {AI_SCENARIOS.map((s) => (
              <button
                key={s.id}
                onClick={() => setScenario(s.id)}
                className={`rounded-lg border px-2.5 py-2 text-left transition ${scenario === s.id ? 'border-cobalt bg-cobalt-wash' : 'border-ink/12 bg-paper/50 hover:border-ink/30'}`}
                title={s.hint}
              >
                <div className={`text-[12px] font-semibold ${scenario === s.id ? 'text-cobalt-deep' : 'text-ink'}`}>{s.label}</div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-ink-faint">{s.hint}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button className="btn btn-primary flex-1" onClick={submit} disabled={!selection || !canEdit}>
            <Icon.Sparkle size={14} /> Ask Samhita to rewrite
          </button>
          {selection && <button className="btn" onClick={onClearSelection}>Clear</button>}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-ink-faint">
          <span>Input: r{head?.rev ?? '?'} · content {head ? (head.id).slice(-6) : '—'}</span>
          <span>Context v{ctxVer} · {ctx.length} instruction{ctx.length === 1 ? '' : 's'}</span>
        </div>
        {!canEdit && (
          <div className="mt-2.5 rounded-md bg-seal/[0.06] px-2.5 py-2 text-[11.5px] text-seal">Your role ({role === 'invited_reviewer' ? 'invited reviewer' : 'read-only'}) cannot start AI rewrites.</div>
        )}
      </section>

      {/* Case context */}
      <section className="card rounded-xl p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="eyebrow">Case context · private to this matter</div>
            <div className="mt-0.5 text-[12px] text-ink-faint">Version v{ctxVer} · corrections &amp; deletions bump the version</div>
          </div>
        </div>
        <div className="mt-2.5 space-y-2">
          {ctx.length === 0 && <div className="text-[12px] text-ink-faint">No case instructions stored. AI only receives context from this matter.</div>}
          {ctx.map((c, i) => (
            <div key={i} className={`rounded-lg border px-3 py-2 ${c.deleted ? 'border-seal/30 bg-seal/[0.04]' : 'border-ink/12 bg-paper/60'}`}>
              {editingCtx === i ? (
                <div className="space-y-1.5">
                  <textarea className="input min-h-[52px]" value={ctxDraft} onChange={(e) => setCtxDraft(e.target.value)} rows={2} aria-label="Edit case instruction" />
                  <div className="flex gap-1.5">
                    <button className="btn btn-primary btn-sm" onClick={() => saveCtxEdit(i)}>Save</button>
                    <button className="btn btn-sm" onClick={() => setEditingCtx(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="text-[12.5px] leading-snug text-ink-soft">{c.text}</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-ink-faint">{c.source} · v{c.version}{c.editedBy ? ` · ${c.deleted ? 'withdrawn by ' : 'edited by '}${c.editedBy}` : ''}</span>
                    {canEdit && (
                      <span className="flex shrink-0 gap-1">
                        <button className="rounded p-1 text-ink-faint hover:bg-ink/5 hover:text-ink" onClick={() => { setEditingCtx(i); setCtxDraft(c.text); }} aria-label="Edit context"><Icon.Edit size={12} /></button>
                        <button className="rounded p-1 text-ink-faint hover:bg-seal/10 hover:text-seal" onClick={() => deleteCtx(i)} aria-label="Delete context"><Icon.Trash size={12} /></button>
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
        {canEdit && (
          <div className="mt-2.5 flex flex-col gap-1.5 sm:flex-row">
            <input className="input !h-8 flex-[2]" placeholder="Add an instruction for this case…" value={newCtx} onChange={(e) => setNewCtx(e.target.value)} aria-label="New case instruction" />
            <input className="input !h-8 flex-1" placeholder="Source" value={newCtxSrc} onChange={(e) => setNewCtxSrc(e.target.value)} aria-label="Context source" />
            <button className="btn btn-sm" onClick={addCtx} disabled={!newCtx.trim()}><Icon.Plus size={12} /> Add</button>
          </div>
        )}
      </section>

      {/* Requests */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="eyebrow">Requests on this branch</div>
          <span className="text-[11px] text-ink-faint">{reqs.length} total</span>
        </div>
        {reqs.length === 0 && (
          <div className="rounded-xl border border-dashed border-ink/20 px-4 py-6 text-center text-[12px] text-ink-faint">
            No rewrite requests yet. Pick a scenario and select a sentence to see queued → running → waiting for review.
          </div>
        )}
        {reqs.map((r) => {
          const meta = STATUS_META[r.status] || STATUS_META.queued;
          const isOpen = active?.id === r.id;
          const blockNow = head?.blocks.find((b) => b.id === r.blockId);
          const headRev = head?.rev ?? 0;
          const staleByVersion = head && r.inputRevId !== head.id;
          return (
            <article key={r.id} className={`overflow-hidden rounded-xl border bg-paper-soft transition ${isOpen ? 'border-cobalt/45 shadow-card' : 'border-ink/12'}`}>
              <button className="flex w-full items-start gap-2.5 px-4 py-3 text-left" onClick={() => setOpenId(isOpen ? null : r.id)} aria-expanded={isOpen}>
                <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${r.status === 'running' || r.status === 'queued' ? 'bg-cobalt-wash text-cobalt' : r.status === 'waiting_review' ? 'bg-ochre/15 text-ochre' : r.status === 'completed' ? 'bg-moss/10 text-moss' : r.status === 'stale' || r.status === 'failed' || r.status === 'blocked' ? 'bg-seal/10 text-seal' : 'bg-ink/5 text-ink-faint'}`}>
                  {r.status === 'running' || r.status === 'queued' ? <Icon.Spinner size={14} /> : r.status === 'waiting_review' ? <Icon.Eye size={14} /> : r.status === 'completed' ? <Icon.Check size={14} /> : r.status === 'stale' || r.status === 'failed' || r.status === 'blocked' ? <Icon.Alert size={14} /> : <Icon.Stop size={13} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-semibold">{SCENARIO_LABEL[r.scenario]}</span>
                    <Chip tone={meta.tone}>{meta.label}</Chip>
                    {r.attempt > 1 && <Chip tone="neutral">attempt {r.attempt}</Chip>}
                    {r.feedback && <Chip tone="neutral">{r.feedback === 'up' ? 'Helpful' : 'Not helpful'}</Chip>}
                  </div>
                  <div className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-ink-faint">“{r.selection}”</div>
                  <div className="mono mt-1 text-[10px] text-ink-faint">r{r.inputRev} · {r.blockId} · ctx v{r.contextVersion} · {r.proposalId || 'no proposal yet'}</div>
                </div>
                <Icon.ChevronDown size={14} className={`mt-1 shrink-0 text-ink-faint transition ${isOpen ? 'rotate-180' : ''}`} />
              </button>

              {isOpen && (
                <div className="space-y-3 border-t hairline px-4 py-3.5">
                  <div className={`rounded-lg px-3 py-2 text-[12px] leading-snug ${r.status === 'stale' || r.status === 'failed' || r.status === 'blocked' ? 'bg-seal/[0.06] text-seal' : r.status === 'completed' ? 'bg-moss/[0.07] text-moss' : r.status === 'waiting_review' ? 'bg-ochre/[0.08] text-[#8a5a12]' : 'bg-ink/[0.04] text-ink-soft'}`} role="status">
                    {r.statusNote}
                  </div>

                  {(r.status === 'queued' || r.status === 'running') && (
                    <div>
                      <div className="mb-1 flex justify-between text-[10.5px] text-ink-faint"><span>Progress</span><span>{r.status === 'queued' ? 'waiting for engine' : 'preparing reply'}</span></div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-ink/[0.08]"><div className={`h-full rounded-full bg-cobalt ${r.status === 'queued' ? 'w-1/4' : 'w-2/3 blink'}`} /></div>
                    </div>
                  )}

                  {r.proposed && (
                    <div className="space-y-2">
                      <div className="rounded-lg border border-seal/20 bg-seal/[0.025] px-3 py-2.5">
                        <div className="eyebrow !text-seal/80">Old text (selected)</div>
                        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{r.selection}</p>
                      </div>
                      <div className="rounded-lg border border-moss/25 bg-moss/[0.035] px-3 py-2.5">
                        <div className="eyebrow !text-moss">Proposed text</div>
                        <div className="mt-1"><DiffView before={r.selection} after={r.proposed} /></div>
                      </div>
                    </div>
                  )}

                  {r.status === 'waiting_review' && (
                    <>
                      {staleByVersion && (
                        <div className="flex items-start gap-2 rounded-lg border border-seal/25 bg-seal/[0.05] px-3 py-2 text-[11.5px] text-seal">
                          <Icon.Alert size={13} className="mt-0.5 shrink-0" /> Branch head moved to r{headRev} since this proposal (r{r.inputRev}). Accepting will be blocked — re-run for a fresh proposal.
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        <button className="btn btn-primary btn-sm" onClick={() => doAccept(r)}><Icon.Check size={12} /> Accept as new revision</button>
                        <button className="btn btn-sm" onClick={() => { rejectAi(r.id); toast({ tone: 'info', title: 'Proposal rejected', body: 'Draft unchanged.' }); }}><Icon.X size={12} /> Reject</button>
                        <button className="btn btn-sm" onClick={() => startAi({ scenario: r.scenario, docId: r.docId, branchId: r.branchId, blockId: r.blockId, start: r.start, end: r.end, selection: r.selection, instruction: r.instruction })}><Icon.Refresh size={12} /> Run fresh</button>
                      </div>
                      <div className="text-[10.5px] text-ink-faint">On accept: permission, role, context version (v{ctxVer} vs v{r.contextVersion}), branch head (r{headRev} vs r{r.inputRev}), selection text and duplicate-apply are re-checked.</div>
                    </>
                  )}

                  {r.status === 'completed' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button className="btn btn-sm" onClick={() => undoAi(r.id)}><Icon.Undo size={12} /> Undo as new revision</button>
                      <button className="btn btn-sm" onClick={() => { feedbackAi(r.id, 'up'); toast({ tone: 'ok', title: 'Feedback saved', body: 'Marked helpful.' }); }} disabled={!!r.feedback}>Helpful</button>
                      <button className="btn btn-sm" onClick={() => { feedbackAi(r.id, 'down'); toast({ tone: 'info', title: 'Feedback saved', body: 'Marked not helpful.' }); }} disabled={!!r.feedback}>Not helpful</button>
                    </div>
                  )}

                  {(r.status === 'failed' || r.status === 'blocked') && (
                    <div className="flex flex-wrap gap-1.5">
                      <button className="btn btn-primary btn-sm" onClick={() => { retryAi(r.id); toast({ tone: 'info', title: `Retry started as attempt ${r.attempt + 1}`, body: 'A new attempt token was issued; replies from the old attempt are ignored.' }); }}><Icon.Refresh size={12} /> Retry as new attempt</button>
                      <button className="btn btn-sm" onClick={() => clearAi(r.id)}>Dismiss</button>
                    </div>
                  )}

                  {r.status === 'cancelled' && (
                    <div className="flex flex-wrap gap-1.5">
                      <button className="btn btn-sm" onClick={() => startAi({ scenario: r.scenario, docId: r.docId, branchId: r.branchId, blockId: r.blockId, start: r.start, end: r.end, selection: r.selection, instruction: r.instruction })}><Icon.Refresh size={12} /> Start a new request</button>
                      <button className="btn btn-sm" onClick={() => clearAi(r.id)}>Dismiss</button>
                    </div>
                  )}

                  {r.status === 'stale' && (
                    <div className="flex flex-wrap gap-1.5">
                      <button className="btn btn-sm" onClick={() => startAi({ scenario: 'NORMAL', docId: r.docId, branchId: r.branchId, blockId: r.blockId, start: r.start, end: r.end, selection: r.selection, instruction: r.instruction })} disabled={!blockNow}><Icon.Refresh size={12} /> Re-run against current draft</button>
                      <button className="btn btn-sm" onClick={() => clearAi(r.id)}>Dismiss</button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 border-t hairline pt-2.5">
                    <span className="mono rounded bg-ink/[0.05] px-1.5 py-0.5 text-[10px] text-ink-faint">attempt {r.attempt} · token {r.attemptToken}</span>
                    {['queued', 'running'].includes(r.status) && (
                      <button className="btn btn-sm btn-danger" onClick={() => { cancelAi(r.id); toast({ tone: 'warn', title: 'Request cancelled', body: 'Any late reply from this attempt will be discarded and the draft left untouched.' }); }}><Icon.Stop size={11} /> Cancel request</button>
                    )}
                    {r.deliveredProposals.length > 1 && <span className="text-[10.5px] text-ink-faint">{r.deliveredProposals.length} deliveries recorded</span>}
                  </div>

                  <details className="text-[11.5px]">
                    <summary className="cursor-pointer select-none font-semibold text-ink-soft">Event log ({r.log.length})</summary>
                    <ol className="mt-2 space-y-1.5 border-l-2 border-ink/10 pl-3">
                      {r.log.map((l, k) => (
                        <li key={k} className="leading-snug">
                          <span className="mono text-[10px] text-ink-faint">{timeStr(l.at)}</span>{' '}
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
      </section>
    </div>
  );
}
