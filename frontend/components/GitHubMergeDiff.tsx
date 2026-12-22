'use client';

import React, { useMemo, useState } from 'react';
import { Block, blockText } from '@/lib/demo';
import type { MergeRow } from '@/lib/merge';
import type { MergeConflict } from '@/lib/store';
import { Icon } from '@/components/icons';

export type DiffResolution = { choice: 'ours' | 'theirs' | 'both' | 'custom'; custom?: string; reason: string };

type Props = {
  docName: string;
  rows: MergeRow[];
  conflicts: MergeConflict[];
  resolutions: Record<string, DiffResolution>;
  reasonDraft: Record<string, string>;
  customText: Record<string, string>;
  targetName: string;
  sourceName: string;
  targetLabel: string;
  sourceLabel: string;
  targetRev: number | string;
  sourceRev: number | string;
  baseRev: number | string;
  canEdit: boolean;
  onChoose: (conflict: MergeConflict, choice: DiffResolution['choice']) => void;
  onReason: (conflict: MergeConflict, value: string) => void;
  onCustom: (conflict: MergeConflict, value: string) => void;
};

const SKIP_IDS = new Set(['b-title', 'b-header', 'b2-title', 'b2-header', 'b-parties', 'b2-parties', 'b-footer', 'b2-footer']);

function lineText(b?: Block) {
  if (!b) return ['—'];
  return blockText(b).split('\n').filter((l) => l.trim().length > 0);
}

function FileDiffLine({ kind, oldNo, newNo, children }: { kind: 'ctx' | 'add' | 'del'; oldNo?: number; newNo?: number; children: React.ReactNode }) {
  const tone =
    kind === 'add'
      ? 'bg-[#1f1f1f] text-[#f0f0f0]'
      : kind === 'del'
        ? 'bg-[#171717] text-[#c9c9c9]'
        : 'text-[#d4d4d4]';
  const sign = kind === 'add' ? '+' : kind === 'del' ? '−' : ' ';
  const signColor = kind === 'add' ? 'text-[#d6d6d6]' : kind === 'del' ? 'text-[#8f8f8f]' : 'text-[#5c5c5c]';
  return (
    <tr className={tone}>
      <td className="w-[42px] select-none border-r border-[#262626] px-2 py-0.5 text-right align-top font-mono text-[10.5px] text-[#7a7a7a]">{oldNo ?? ''}</td>
      <td className="w-[42px] select-none border-r border-[#262626] px-2 py-0.5 text-right align-top font-mono text-[10.5px] text-[#7a7a7a]">{newNo ?? ''}</td>
      <td className={`w-[20px] select-none py-0.5 pl-2 align-top font-mono text-[11px] font-semibold ${signColor}`}>{sign}</td>
      <td className="whitespace-pre-wrap py-0.5 pl-1 pr-3 align-top text-[12px] leading-relaxed">{children}</td>
    </tr>
  );
}

function ConflictResolver({
  conflict,
  res,
  reason,
  custom,
  targetName,
  sourceName,
  targetLabel,
  sourceLabel,
  canEdit,
  onChoose,
  onReason,
  onCustom,
}: {
  conflict: MergeConflict;
  res?: DiffResolution;
  reason: string;
  custom: string;
  targetName: string;
  sourceName: string;
  targetLabel: string;
  sourceLabel: string;
  canEdit: boolean;
  onChoose: (c: DiffResolution['choice']) => void;
  onReason: (v: string) => void;
  onCustom: (v: string) => void;
}) {
  const ours = conflict.ours ? blockText(conflict.ours) : null;
  const theirs = conflict.theirs ? blockText(conflict.theirs) : null;
  const base = conflict.base ? blockText(conflict.base) : null;
  const resolved = Boolean(res?.choice && (reason || res.reason || '').trim());
  const value = reason || res?.reason || '';
  const active = res?.choice;

  return (
    <div id={`conflict-${conflict.id}`} className="border-y border-[#3a3a3a] bg-[#0d0d0d]">
      {base && (
        <div className="flex gap-2 border-b border-[#262626] bg-[#161616] px-3 py-1.5 text-[11px] text-[#9a9a9a]">
          <span className="mono shrink-0 rounded border border-[#3a3a3a] px-1.5 py-[1px] text-[9px] uppercase tracking-wide">base</span>
          <span className="line-clamp-2">{base}</span>
        </div>
      )}
      <div className="grid gap-px bg-[#262626] md:grid-cols-2">
        <div className="bg-[#161616]">
          <div className="flex items-center justify-between gap-2 border-b border-[#262626] px-3 py-1.5">
            <span className="mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#f2f2f2]">Current · {targetLabel} ({targetName})</span>
            <span className="rounded-full border border-[#3a3a3a] px-1.5 py-[1px] text-[9px] text-[#9a9a9a]">ours</span>
          </div>
          <div className={`px-3 py-2.5 font-mono text-[11.5px] leading-relaxed ${ours ? 'text-[#c9c9c9]' : 'italic text-[#9a9a9a]'}`}>
            {ours || '(deleted in target draft)'}
          </div>
        </div>
        <div className="bg-[#161616]">
          <div className="flex items-center justify-between gap-2 border-b border-[#262626] px-3 py-1.5">
            <span className="mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#c8c8c8]">Incoming · {sourceLabel} ({sourceName})</span>
            <span className="rounded-full border border-[#3a3a3a] px-1.5 py-[1px] text-[9px] text-[#9a9a9a]">theirs</span>
          </div>
          <div className={`px-3 py-2.5 font-mono text-[11.5px] leading-relaxed ${theirs ? 'text-[#f0f0f0]' : 'italic text-[#9a9a9a]'}`}>
            {theirs || '(deleted in source draft)'}
          </div>
        </div>
      </div>
      <div className="border-t border-[#262626] bg-[#0d0d0d] p-3">
        {canEdit ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onChoose('ours')}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] font-semibold transition ${active === 'ours' ? 'border-[#f2f2f2] bg-[#303030] text-[#ffffff]' : 'border-[#3a3a3a] bg-[#262626] text-[#d4d4d4] hover:border-[#9a9a9a]'}`}
              >
                <Icon.Check size={12} /> Accept current
              </button>
              <button
                type="button"
                onClick={() => onChoose('theirs')}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] font-semibold transition ${active === 'theirs' ? 'border-[#d6d6d6] bg-[#1f1f1f] text-[#f2f2f2]' : 'border-[#3a3a3a] bg-[#262626] text-[#d4d4d4] hover:border-[#9a9a9a]'}`}
              >
                <Icon.Check size={12} /> Accept incoming
              </button>
              <button
                type="button"
                onClick={() => onChoose('both')}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] font-semibold transition ${active === 'both' ? 'border-[#b8b8b8] bg-[#2a2a2a] text-[#ededed]' : 'border-[#3a3a3a] bg-[#262626] text-[#d4d4d4] hover:border-[#9a9a9a]'}`}
              >
                <Icon.Merge size={12} /> Accept both
              </button>
              <button
                type="button"
                onClick={() => onChoose('custom')}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] font-semibold transition ${active === 'custom' ? 'border-[#d0d0d0] bg-[#2c2c2c] text-[#ededed]' : 'border-[#3a3a3a] bg-[#262626] text-[#d4d4d4] hover:border-[#9a9a9a]'}`}
              >
                <Icon.Edit size={12} /> Edit combined
              </button>
              <span className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold ${resolved ? 'border-[#6e6e6e] bg-[#1f1f1f] text-[#c8c8c8]' : 'border-[#6e6e6e] bg-[#2a2a2a] text-[#b8b8b8]'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${resolved ? 'bg-[#d6d6d6]' : 'bg-[#b8b8b8]'}`} /> {resolved ? 'Resolved' : 'Unresolved'}
              </span>
            </div>
            {active === 'custom' && (
              <textarea
                className="input mt-2.5 w-full !rounded-md !border-[#3a3a3a] !bg-[#161616] !text-[12px] !text-[#d4d4d4]"
                rows={2}
                value={custom}
                onChange={(e) => onCustom(e.target.value)}
                placeholder="Write the agreed wording for the merged clause…"
                aria-label={`Combined wording for ${conflict.clauseLabel}`}
              />
            )}
            <div className="mt-2.5 flex flex-col gap-1.5 sm:flex-row sm:items-center">
              <label className="mono shrink-0 text-[9.5px] uppercase tracking-[0.08em] text-[#9a9a9a]">Resolution reason · required</label>
              <input
                className={`input !h-8 w-full !rounded-md !border-[#3a3a3a] !bg-[#161616] !text-[11.5px] !text-[#d4d4d4] ${res && !value.trim() ? '!border-[#8f8f8f]' : ''}`}
                value={value}
                onChange={(e) => onReason(e.target.value)}
                placeholder="Why this wording is right — stored with the merge record"
                aria-label={`Reason for resolving ${conflict.clauseLabel}`}
              />
            </div>
            {res?.choice === 'both' && (
              <div className="mt-2 rounded border border-dashed border-[#3a3a3a] px-2.5 py-1.5 text-[11px] text-[#9a9a9a]">
                Combined result: both clause versions are kept, target first then source.
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center gap-2 text-[11.5px] text-[#9a9a9a]">
            <Icon.Lock size={13} /> Only a partner or editor can resolve conflicting clauses. You can still read both drafts.
          </div>
        )}
      </div>
    </div>
  );
}

export function GitHubMergeDiff({
  docName,
  rows,
  conflicts,
  resolutions,
  reasonDraft,
  customText,
  targetName,
  sourceName,
  targetLabel,
  sourceLabel,
  targetRev,
  sourceRev,
  baseRev,
  canEdit,
  onChoose,
  onReason,
  onCustom,
}: Props) {
  const [view, setView] = useState<'unified' | 'split'>('unified');
  const [collapsed, setCollapsed] = useState(false);
  const [showContext, setShowContext] = useState(false);

  const shown = useMemo(
    () =>
      rows
        .filter((r) => !SKIP_IDS.has(r.blockId))
        .filter((r) => !(r.base && r.base.type === 'heading' && r.outcome === 'unchanged'))
        .filter((r) => showContext || r.outcome !== 'unchanged'),
    [rows, showContext],
  );

  const { additions, deletions } = useMemo(() => {
    let a = 0;
    let d = 0;
    for (const r of rows) {
      if (r.outcome === 'ours' || r.outcome === 'theirs' || r.outcome === 'both-added' || r.outcome === 'conflict') {
        a += lineText(r.outcome === 'ours' ? r.ours : r.theirs).length;
        if (r.outcome === 'conflict') a += lineText(r.ours).length;
      }
      if (r.outcome === 'ours' || r.outcome === 'theirs' || r.outcome === 'deleted-ours' || r.outcome === 'deleted-theirs' || r.outcome === 'conflict') {
        d += lineText(r.base).length;
      }
    }
    return { additions: Math.max(a, 1), deletions: Math.max(d, 0) };
  }, [rows]);

  const conflictById = useMemo(() => new Map(conflicts.map((c) => [c.blockId, c])), [conflicts]);
  const resolvedCount = conflicts.filter((c) => resolutions[c.id]?.choice && (resolutions[c.id]?.reason || '').trim()).length;
  const mergeable = conflicts.length === 0 || resolvedCount === conflicts.length;

  return (
    <div className="overflow-hidden rounded-xl border border-[#3a3a3a] bg-[#0d0d0d] text-[#d4d4d4] shadow-[0_8px_28px_-18px_rgba(0,0,0,0.8)]">
      {/* Branch compare header — GitHub pull request / merge box */}
      <div className="border-b border-[#3a3a3a] bg-[#161616] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#3a3a3a] bg-[#262626] text-[#9a9a9a]">
              <Icon.Merge size={15} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                <span className="rounded bg-[#6e6e6e]/20 px-1.5 py-0.5 font-mono text-[11px] text-[#e0e0e0]">{targetLabel}</span>
                <Icon.ArrowLeft size={12} className="text-[#9a9a9a]" />
                <span className="text-[#9a9a9a]">base</span>
                <span className="text-[#7a7a7a]">·</span>
                <span className="text-[#9a9a9a]">compare</span>
                <span className="rounded bg-[#6e6e6e]/20 px-1.5 py-0.5 font-mono text-[11px] text-[#c8c8c8]">{sourceLabel}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#9a9a9a]">
                <Icon.Branch size={11} /> {sourceLabel} wants to merge r{sourceRev} into {targetLabel} r{targetRev} · base r{baseRev}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {mergeable ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6e6e6e] bg-[#1f1f1f] px-2.5 py-1 text-[11px] font-semibold text-[#c8c8c8]">
                <Icon.Check size={12} /> {conflicts.length ? 'All conflicts resolved' : 'Able to merge'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6e6e6e] bg-[#2a2a2a] px-2.5 py-1 text-[11px] font-semibold text-[#b8b8b8]">
                <Icon.Alert size={12} /> {conflicts.length - resolvedCount} conflict{conflicts.length - resolvedCount === 1 ? '' : 's'} to resolve
              </span>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#3a3a3a] bg-[#0d0d0d] px-3 py-2">
          <div className="flex items-center gap-2 text-[11.5px]">
            <Icon.Info size={13} className="text-[#9a9a9a]" />
            {conflicts.length === 0 ? (
              <span>These branches can be automatically merged. Non-clashing edits were combined.</span>
            ) : (
              <span>
                <strong className="font-semibold text-[#d4d4d4]">{conflicts.length} conflicting clause{conflicts.length === 1 ? '' : 's'}</strong> — choose current, incoming, both or edit the combined wording below.
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[10.5px]">
            <span className="font-mono text-[#c8c8c8]">+{additions}</span>
            <span className="font-mono text-[#8f8f8f]">−{deletions}</span>
            <span className="text-[#7a7a7a]">· {shown.length} clause{shown.length === 1 ? '' : 's'}</span>
          </div>
        </div>
      </div>

      {/* File header */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#262626] bg-[#0d0d0d] px-4 py-2.5">
        <button type="button" onClick={() => setCollapsed((c) => !c)} className="inline-flex items-center gap-1 text-[#9a9a9a] hover:text-[#d4d4d4]" aria-label="Toggle diff">
          <Icon.ChevronDown size={14} className={`transition ${collapsed ? '-rotate-90' : ''}`} />
        </button>
        <span className="flex h-6 w-6 items-center justify-center rounded border border-[#3a3a3a] bg-[#161616] text-[#9a9a9a]">
          <Icon.Doc size={13} />
        </span>
        <span className="font-mono text-[12px] font-semibold text-[#d4d4d4]">{docName}</span>
        <span className="rounded-full border border-[#3a3a3a] px-1.5 py-[1px] font-mono text-[9.5px] text-[#9a9a9a]">r{baseRev} → r{targetRev}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setView(view === 'unified' ? 'split' : 'unified')}
            className="inline-flex items-center gap-1 rounded-md border border-[#3a3a3a] bg-[#262626] px-2 py-1 text-[10.5px] font-medium text-[#d4d4d4] hover:border-[#9a9a9a]"
          >
            <Icon.Table size={11} /> {view === 'unified' ? 'Unified' : 'Split'}
          </button>
          <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[#9a9a9a]">
            <input type="checkbox" checked={showContext} onChange={(e) => setShowContext(e.target.checked)} className="h-3 w-3 accent-[#d6d6d6]" /> Show unchanged
          </label>
        </div>
      </div>

      {!collapsed && (
        <div className="max-h-[560px] overflow-y-auto thin-scroll">
          {shown.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12px] text-[#9a9a9a]">No differing clauses — both branches match the starting draft.</div>
          ) : (
            <div className="divide-y divide-[#262626]">
              {shown.map((r) => {
                const cf = conflictById.get(r.blockId) || conflicts.find((c) => c.id === r.blockId);
                const oursLines = lineText(r.ours);
                const theirsLines = lineText(r.theirs);
                const baseLines = lineText(r.base);
                let oldNo = 1;
                let newNo = 1;
                const rowsOut: React.ReactNode[] = [];
                const pushDel = (lines: string[]) => { lines.forEach((l) => rowsOut.push(<FileDiffLine key={`d-${oldNo}`} kind="del" oldNo={oldNo++} newNo={newNo}>{l}</FileDiffLine>)); return null; };
                const pushAdd = (lines: string[]) => { lines.forEach((l) => rowsOut.push(<FileDiffLine key={`a-${newNo}`} kind="add" oldNo={oldNo} newNo={newNo++}>{l}</FileDiffLine>)); return null; };
                const pushCtx = (lines: string[]) => { lines.forEach((l) => rowsOut.push(<FileDiffLine key={`c-${oldNo}`} kind="ctx" oldNo={oldNo++} newNo={newNo++}>{l}</FileDiffLine>)); return null; };

                return (
                  <div key={r.blockId}>
                    <div className="flex flex-wrap items-center gap-2 bg-[#161616] px-4 py-1.5">
                      <span className="font-mono text-[10px] text-[#9a9a9a]">@@</span>
                      <span className="text-[11px] font-semibold text-[#d4d4d4]">{r.clauseLabel}</span>
                      <span className="font-mono text-[9.5px] text-[#7a7a7a]">block {r.blockId}</span>
                      {r.outcome === 'conflict' && (
                        <span className="rounded-full border border-[#6e6e6e] bg-[#2a2a2a] px-2 py-[1px] text-[9.5px] font-semibold uppercase tracking-wide text-[#b8b8b8]">Conflict</span>
                      )}
                      {r.outcome === 'ours' && <span className="rounded-full border border-[#3a3a3a] bg-[#262626] px-2 py-[1px] text-[9.5px] text-[#f2f2f2]">Changed in {targetLabel}</span>}
                      {r.outcome === 'theirs' && <span className="rounded-full border border-[#3a3a3a] bg-[#262626] px-2 py-[1px] text-[9.5px] text-[#c8c8c8]">Changed in {sourceLabel}</span>}
                      {r.outcome === 'both-added' && <span className="rounded-full border border-[#3a3a3a] bg-[#262626] px-2 py-[1px] text-[9.5px] text-[#b8b8b8]">Added in both</span>}
                      {r.outcome === 'deleted-ours' && <span className="rounded-full border border-[#3a3a3a] bg-[#262626] px-2 py-[1px] text-[9.5px] text-[#8f8f8f]">Removed in {targetLabel}</span>}
                      {r.outcome === 'deleted-theirs' && <span className="rounded-full border border-[#3a3a3a] bg-[#262626] px-2 py-[1px] text-[9.5px] text-[#8f8f8f]">Removed in {sourceLabel}</span>}
                    </div>
                    {cf ? (
                      <ConflictResolver
                        conflict={cf as MergeConflict}
                        res={resolutions[cf.id]}
                        reason={reasonDraft[cf.id] || ''}
                        custom={customText[cf.id] || resolutions[cf.id]?.custom || ''}
                        targetName={targetName}
                        sourceName={sourceName}
                        targetLabel={targetLabel}
                        sourceLabel={sourceLabel}
                        canEdit={canEdit}
                        onChoose={(choice) => onChoose(cf as MergeConflict, choice)}
                        onReason={(v) => onReason(cf as MergeConflict, v)}
                        onCustom={(v) => onCustom(cf as MergeConflict, v)}
                      />
                    ) : view === 'unified' ? (
                      <table className="w-full border-collapse">
                        <tbody>
                          {r.outcome === 'unchanged' && pushCtx(lineText(r.ours || r.base))}
                          {r.outcome === 'ours' && (pushDel(baseLines), pushAdd(oursLines))}
                          {r.outcome === 'theirs' && (pushDel(baseLines), pushAdd(theirsLines))}
                          {r.outcome === 'both-added' && (pushAdd(oursLines), pushAdd(theirsLines))}
                          {r.outcome === 'deleted-ours' && pushDel(baseLines)}
                          {r.outcome === 'deleted-theirs' && pushDel(baseLines)}
                          {rowsOut}
                        </tbody>
                      </table>
                    ) : (
                      <div className="grid md:grid-cols-2">
                        <div className="border-r border-[#262626]">
                          <div className="bg-[#161616] px-3 py-1 font-mono text-[9.5px] uppercase tracking-wide text-[#f2f2f2]">{targetLabel} · current</div>
                          <table className="w-full border-collapse">
                            <tbody>
                              {r.outcome === 'theirs' || r.outcome === 'ours' || r.outcome === 'deleted-ours' || r.outcome === 'deleted-theirs'
                                ? lineText(r.outcome === 'theirs' ? r.base : r.ours).map((l, i) => (
                                    <FileDiffLine key={`s-o-${i}`} kind={r.outcome === 'theirs' || r.outcome === 'deleted-theirs' ? 'ctx' : 'add'} oldNo={i + 1} newNo={i + 1}>{l}</FileDiffLine>
                                  ))
                                : lineText(r.ours || r.base).map((l, i) => (
                                    <FileDiffLine key={`s-o2-${i}`} kind="ctx" oldNo={i + 1} newNo={i + 1}>{l}</FileDiffLine>
                                  ))}
                            </tbody>
                          </table>
                        </div>
                        <div>
                          <div className="bg-[#161616] px-3 py-1 font-mono text-[9.5px] uppercase tracking-wide text-[#c8c8c8]">{sourceLabel} · incoming</div>
                          <table className="w-full border-collapse">
                            <tbody>
                              {lineText(r.theirs || r.ours || r.base).map((l, i) => (
                                <FileDiffLine key={`s-t-${i}`} kind={r.outcome === 'theirs' || r.outcome === 'both-added' ? 'add' : r.outcome === 'deleted-theirs' ? 'del' : 'ctx'} oldNo={i + 1} newNo={i + 1}>{l}</FileDiffLine>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="border-t border-[#3a3a3a] bg-[#161616] px-4 py-2 text-[10.5px] text-[#9a9a9a]">
        Diff computed against common ancestor r{baseRev}. Non-overlapping edits are merged automatically; clashes require a recorded decision before a preview can be generated.
      </div>
    </div>
  );
}

export default GitHubMergeDiff;
