'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useSamhita, BranchRevision, MergePreview, MergeConflict, MergeResolution, Approval, ReviewRequest, MergeRecord } from '@/lib/store';
import { MatterHeader, MatterShell } from '@/components/MatterTabs';
import { Chip } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { GitHubMergeDiff } from '@/components/GitHubMergeDiff';
import { Block, Branch, USERS, blockText } from '@/lib/demo';
import { applyResolutions as applyRes, combinedHash, threeWayMerge, MergeRow, Conflict, salientValue } from '@/lib/merge';

type Res = { choice: 'ours' | 'theirs' | 'both' | 'custom'; custom?: string; reason: string };
const applyResolutions = (blocks: Parameters<typeof applyRes>[0], conflicts: MergeConflict[], res: Record<string, Res>) => applyRes(blocks, conflicts as unknown as Conflict[], res);

const nowStamp = () => new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function BlocksMini({ blocks, tone }: { blocks?: Block[]; tone?: 'ours' | 'theirs' | 'base' }) {
  if (!blocks || !blocks.length) return <span className="text-[12px] italic text-ink-faint">Not present in this draft</span>;
  const cls = tone === 'ours' ? 'border-cobalt/25 bg-cobalt/[0.04]' : tone === 'theirs' ? 'border-moss/25 bg-moss/[0.04]' : 'border-ink/10 bg-paper/50';
  return (
    <div className="space-y-1">
      {blocks.map((b) => (
        <div key={b.id} className={`rounded border px-2 py-1 text-[12px] leading-snug text-ink-soft ${cls}`}>
          {b.type === 'heading' && <span className="display mr-1.5 text-[13px]">{blockText(b)}</span>}
          {b.type !== 'heading' && blockText(b)}
        </div>
      ))}
    </div>
  );
}


// ---------- Figma-aligned presenters (frame "04a — Merge Studio · Conflict") ----------
const TONE_HEX: Record<string, string> = { cobalt: '#a4a4a4', mustard: '#c2c2c2', seal: '#a1a1a1', ink: '#f1f1f1', moss: '#bababa' };

function SourceChip({ kind, name }: { kind: 'BASE' | 'OURS' | 'THEIRS'; name: string }) {
  const c = kind === 'BASE' ? TONE_HEX.ink : kind === 'OURS' ? TONE_HEX.mustard : TONE_HEX.cobalt;
  return (
    <div className="flex h-[56px] w-[162px] shrink-0 flex-col justify-center rounded-[11px] border border-line bg-paper-soft px-3">
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: c }} />
        <span className="mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-faint">{kind}</span>
      </div>
      <div className="mt-0.5 truncate text-[12px] font-semibold text-ink">{name}</div>
    </div>
  );
}

function StackedLayers({ rows, baseRev, targetRev, sourceRev, conflicts, combinedByBlock, baseLabel, oursLabel, theirsLabel }: { rows: MergeRow[]; baseRev: number | string; targetRev: number | string; sourceRev: number | string; conflicts: MergeConflict[]; combinedByBlock: Map<string, Block[]>; baseLabel: string; oursLabel: string; theirsLabel: string }) {
  // three lead cards (Starting draft · target draft · source draft) inside a stacked-layers stage
  const cards = [
    { key: 'base', lead: '00', label: baseLabel, title: `Starting draft · v1`, sub: `shared base · r${baseRev}`, rows: (r: MergeRow) => r.base, color: '#999999', bg: '#1b1b1b', tag: 'BASE', rot: -3.2, tx: 22, ty: 74, z: 10 },
    { key: 'ours', lead: '01', label: oursLabel, title: `Target draft · r${targetRev}`, sub: `into branch · r${targetRev}`, rows: (r: MergeRow) => r.ours, color: '#c2c2c2', bg: '#1b1b1b', tag: 'OURS', rot: -0.6, tx: 0, ty: 58, z: 20 },
    { key: 'theirs', lead: '03', label: theirsLabel, title: `Source draft · r${sourceRev}`, sub: `from branch · r${sourceRev}`, rows: (r: MergeRow) => r.theirs, color: '#a4a4a4', bg: '#1b1b1b', tag: 'THEIRS', rot: 2.2, tx: 0, ty: 44, z: 30 },
  ];
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dotsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [leaders, setLeaders] = useState<{ x1: number; y1: number; x2: number; y2: number }[]>([]);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const compute = () => {
      const wrap = cardRefs.current[0]?.parentElement;
      if (!wrap) return;
      const wr = wrap.getBoundingClientRect();
      const next: { x1: number; y1: number; x2: number; y2: number }[] = [];
      cardRefs.current.forEach((el, i) => {
        const dot = dotsRef.current[i];
        if (!el || !dot) return;
        const r = el.getBoundingClientRect();
        const d = dot.getBoundingClientRect();
        next.push({ x1: d.left + d.width / 2 - wr.left, y1: d.top + d.height / 2 - wr.top, x2: d.left + d.width / 2 - wr.left, y2: r.bottom - wr.top - 4 });
      });
      setLeaders(next);
    };
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, [rows.length, baseRev, targetRev, sourceRev]);

  // GSAP: lift the hovered draft card (0.32s power2.out) — matches the spec's layer-hover motion
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const mod = await import('gsap');
      if (cancelled) return;
      const gsap = mod.gsap || (mod as unknown as { default: typeof mod.gsap }).default;
      if (!gsap || !rootRef.current) return;
      const cardsEls = rootRef.current.querySelectorAll<HTMLElement>('.stack-card');
      cardsEls.forEach((el, i) => {
        const lift = hover === i;
        gsap.to(el, { y: lift ? -12 : 0, scale: lift ? 1.025 : 1, duration: 0.32, ease: 'power2.out', overwrite: 'auto', zIndex: lift ? 40 : 10 + i * 10 });
      });
    })();
  }, [hover]);

  return (
    <div ref={rootRef} className="relative mt-4 h-[250px] overflow-hidden rounded-[14px] bg-[#131313]" onMouseLeave={() => setHover(null)}>
      <div className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.07) 0.7px, transparent 0.8px)', backgroundSize: '7px 7px' }} />
      <div className="pointer-events-none absolute left-3 top-2.5 z-10">
        <div className="mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-soft">Stacked copies</div>
        <div className="mt-0.5 text-[10.5px] text-ink-faint">Each saved revision is its own layer on the desk. All three share the starting draft.</div>
      </div>

      {/* deck shadows */}
      <div className="pointer-events-none absolute left-[34px] top-[118px] h-[120px] w-[230px] rotate-[-2deg] rounded-[10px] bg-ink/[0.07]" />
      <div className="pointer-events-none absolute left-[250px] top-[104px] h-[118px] w-[230px] rotate-[1.5deg] rounded-[10px] bg-ink/[0.06]" />

      {/* leader lines */}
      {leaders.map((l, i) => (
        <div key={i} className="pointer-events-none absolute" style={{ left: l.x1, top: l.y2, width: 1.5, height: Math.max(0, l.y1 - l.y2), background: cards[i].color, opacity: hover === null || hover === i ? 0.6 : 0.15, transition: 'opacity 200ms ease' }} />
      ))}

      {cards.map((c, i) => (
        <div
          key={c.key}
          ref={(el) => { cardRefs.current[i] = el; }}
          className="stack-card absolute top-[62px] h-[142px] w-[192px] origin-bottom overflow-hidden rounded-[9px] border border-white/15 bg-paper-soft shadow-[0_16px_26px_-18px_rgba(0, 0, 0, 0.7)]"
          style={{ left: 18 + i * 202, zIndex: 10 + i * 10, transform: `rotate(${c.rot}deg) translateY(${i === 1 ? -8 : i === 2 ? -14 : 0}px)`, borderTop: `3px solid ${c.color}` }}
          onMouseEnter={() => setHover(i)}
        >
          <div className="flex items-center justify-between px-2.5 pt-2">
            <span className="mono text-[7.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">{c.tag === 'OURS' ? 'OURS' : c.tag} · LEAD-0{i + 1}</span>
            <span className="rounded-full px-1.5 py-[1px] text-[7.5px] font-semibold uppercase tracking-[0.06em]" style={{ background: i === 0 ? 'rgba(255, 255, 255, 0.08)' : i === 1 ? 'rgba(194, 194, 194, 0.24)' : 'rgba(164, 164, 164, 0.18)', color: i === 2 ? '#bababa' : i === 1 ? '#d7d7d7' : '#bfbfbf' }}>
              {i === 0 ? 'saved' : i === 1 ? `${oursLabel} · rev ${targetRev}` : '3 revs'}
            </span>
          </div>
          <div className="px-2.5 pt-1">
            <div className="display truncate text-[14px] leading-tight text-ink">{c.title}</div>
            <div className="mono mt-0.5 text-[8px] uppercase tracking-[0.06em] text-ink-faint">{c.sub}</div>
          </div>
          <div className="mt-2 space-y-[3px] px-2.5">
            {rows.filter((r) => ['Effective date', 'Liability cap', 'Notice period', 'Confidentiality'].includes(r.clauseLabel) && (c.key === 'base' ? r.base : c.key === 'ours' ? r.ours : r.theirs)?.type !== 'heading').slice(0, 4).map((r) => {
              const blk = c.key === 'base' ? r.base : c.key === 'ours' ? r.ours : r.theirs;
              const changed = c.key === 'base' ? false : c.key === 'ours' ? r.outcome === 'ours' || r.outcome === 'conflict' : r.outcome === 'theirs' || r.outcome === 'conflict';
              return (
                <div key={r.blockId} className="flex items-center gap-1.5 text-[9.5px] leading-[13px] text-ink-soft">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: changed ? c.color : 'rgba(255, 255, 255, 0.22)' }} />
                  <span className="truncate"><span className="font-semibold text-ink">{r.clauseLabel}</span> · {salientValue(blk)}</span>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* tap dots + labels */}
      {cards.map((c, i) => (
        <div key={c.key} className="absolute bottom-[6px] z-40 flex w-[100px] flex-col items-center" style={{ left: 18 + i * 202 + 96 - 50 }}>
          <div ref={(el) => { dotsRef.current[i] = el; }} className="h-2.5 w-2.5 rounded-full border-2 border-[#131313]" style={{ background: c.color }} />
          <div className="mono mt-1 text-[8px] font-semibold uppercase tracking-[0.1em] text-ink-soft">{c.label}</div>
          <div className="mono text-[7.5px] text-ink-faint">LEAD-0{i + 1}</div>
        </div>
      ))}

      {/* scrub handle (vertical) */}
      <div className="absolute right-[14px] top-[30px] bottom-[20px] w-[3px] rounded-full bg-ink/15" aria-hidden>
        <div className="absolute left-1/2 top-[28%] h-[54px] w-[7px] -translate-x-1/2 rounded-full bg-cobalt" />
      </div>
      <div className="mono absolute bottom-[10px] right-[6px] text-[7.5px] font-semibold uppercase tracking-[0.1em] text-ink-soft">SCRUB</div>
    </div>
  );
}

function ChangeTable({ rows, conflicts, resolutions, targetName, sourceName, baseRev }: { rows: MergeRow[]; conflicts: MergeConflict[]; resolutions: Record<string, Res>; targetName: string; sourceName: string; baseRev: number | string }) {
  // Only show substantive clause rows (skip title/meta blocks when there are many rows)
  const shown = rows.filter((r) => r.blockId !== 'b-title' && r.blockId !== 'b-header' && r.blockId !== 'b2-title' && r.blockId !== 'b2-header' && r.blockId !== 'b-parties' && r.blockId !== 'b2-parties' && r.blockId !== 'b-footer' && r.blockId !== 'b2-footer')
    .filter((r) => !(r.base && r.base.type === 'heading' && r.outcome === 'unchanged') && !(r.base && r.base.type === 'heading' && r.outcome === 'both-added'));
  const cell = (b?: Block) => (b ? blockText(b) : '—');
  return (
    <div className="rounded-2xl border border-line bg-paper-soft p-5 shadow-card">
      <h3 className="display text-[21px] leading-tight">What changes in the combined draft</h3>
      <div className="mt-3.5 overflow-x-auto thin-scroll">
        <table className="w-full min-w-[620px] border-collapse text-left">
          <thead>
            <tr className="mono border-b border-line text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">
              <th className="py-2 pr-3 font-medium">Clause</th>
              <th className="px-2 py-2 font-medium">Starting copy</th>
              <th className="px-2 py-2 font-medium">{targetName}’s draft</th>
              <th className="px-2 py-2 font-medium">{sourceName}’s draft</th>
              <th className="px-2 py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const cf = conflicts.find((c) => c.blockId === r.blockId);
              const isConflict = r.outcome === 'conflict';
              return (
                <tr key={r.blockId} className={`border-b border-ink/[0.07] text-[12px] last:border-0 ${isConflict ? 'bg-seal/[0.055]' : ''}`}>
                  <td className="py-3 pr-3 align-top font-semibold text-ink">{r.clauseLabel}</td>
                  <td className="px-2 py-3 align-top text-ink-faint"><span className="line-clamp-2">{cell(r.base)}</span></td>
                  <td className={`px-2 py-3 align-top ${r.outcome === 'ours' ? 'font-medium text-cobalt-deep' : 'text-ink-soft'}`}><span className="line-clamp-2">{cell(r.ours)}</span></td>
                  <td className={`px-2 py-3 align-top ${r.outcome === 'theirs' ? 'font-medium text-[#d0d0d0]' : 'text-ink-soft'}`}><span className="line-clamp-2">{cell(r.theirs)}</span></td>
                  <td className="px-2 py-3 align-top">
                    {isConflict ? (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-seal">
                        <span className="h-2 w-2 rounded-full bg-seal" />
                        {resolutions[cf?.id || '']?.choice ? `Resolved · ${resolutions[cf!.id].choice === 'ours' ? 'kept target' : resolutions[cf!.id].choice === 'theirs' ? 'kept source' : resolutions[cf!.id].choice === 'both' ? 'kept both' : 'custom wording'}` : 'Conflict — resolve'}
                      </span>
                    ) : r.outcome === 'ours' ? (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-cobalt-deep"><span className="h-2 w-2 rounded-full bg-cobalt" /> Keep {targetName}’s draft</span>
                    ) : r.outcome === 'theirs' ? (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#d0d0d0]"><span className="h-2 w-2 rounded-full bg-moss" /> Keep {sourceName}’s draft</span>
                    ) : r.outcome === 'deleted-ours' ? (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-seal"><span className="h-2 w-2 rounded-full bg-seal" /> Removed in {targetName}</span>
                    ) : r.outcome === 'deleted-theirs' ? (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-seal"><span className="h-2 w-2 rounded-full bg-seal" /> Removed in {sourceName}</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-faint"><span className="h-2 w-2 rounded-full bg-ink/20" /> Unchanged</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 text-[10.5px] text-ink-faint">Starting version: rev {baseRev} — located by walking both branch histories. Non-clashing edits combine automatically.</div>
    </div>
  );
}

type StepState = 'done' | 'current' | 'todo' | 'rejected';

function ResolvePath({ steps, note, noteTone = 'stale' }: { steps: { n: string; text: string; sub?: string; state: StepState }[]; note?: string; noteTone?: 'stale' | 'seal' | 'moss' }) {
  return (
    <div className="rounded-[13px] border border-line bg-paper p-3">
      <div className="mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Resolve path</div>
      <ol className="relative mt-3 space-y-[18px]">
        {steps.map((s, i) => (
          <li key={s.n} className="relative flex gap-2.5">
            {i < steps.length - 1 && <span className="absolute left-[6.5px] top-[15px] h-[calc(100%+6px)] w-[1.5px] bg-line" aria-hidden />}
            <span className={`relative z-10 mt-[3px] flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border-2 ${s.state === 'done' ? 'border-cobalt bg-cobalt' : s.state === 'current' ? 'border-cobalt bg-paper' : s.state === 'rejected' ? 'border-seal bg-seal/15' : 'border-line-strong bg-paper-soft'}`}>
              {s.state === 'done' && <span className="h-1 w-1 rounded-full bg-paper-soft" />}
              {s.state === 'current' && <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />}
              {s.state === 'rejected' && <Icon.X size={8} className="text-seal" />}
            </span>
            <div className="min-w-0">
              <div className={`mono text-[8.5px] font-semibold ${s.state === 'rejected' ? 'text-seal' : s.state === 'todo' ? 'text-ink-faint' : 'text-cobalt'}`}>{s.n}</div>
              <div className={`mt-0.5 text-[11px] font-semibold leading-snug ${s.state === 'todo' ? 'text-ink-faint' : s.state === 'rejected' ? 'text-seal' : 'text-ink'}`}>{s.text}</div>
              {s.sub && <div className="mono mt-0.5 text-[8.5px] text-ink-faint">{s.sub}</div>}
            </div>
          </li>
        ))}
      </ol>
      {note && <div className={`mt-4 rounded-md px-2 py-1.5 text-[8.5px] leading-[13px] ${noteTone === 'stale' ? 'bg-mustard/20 text-[#d7d7d7]' : noteTone === 'moss' ? 'bg-moss/15 text-[#d0d0d0]' : 'bg-seal/10 text-seal'}`}>{note}</div>}
    </div>
  );
}

function ConflictOptions({ conflict, res, custom, reason, targetName, sourceName, canEdit, onChoice, onCustom, onReason }: { conflict: MergeConflict; res?: Res; custom: string; reason: string; targetName: string; sourceName: string; canEdit: boolean; onChoice: (c: 'ours' | 'theirs' | 'both' | 'custom') => void; onCustom: (v: string) => void; onReason: (v: string) => void }) {
  const oTxt = conflict.ours ? blockText(conflict.ours) : 'Deleted in target';
  const tTxt = conflict.theirs ? blockText(conflict.theirs) : 'Deleted in source';
  const options: { key: 'ours' | 'theirs'; title: string; value: string; full: string; tag: string; tone: string }[] = [
    { key: 'ours', title: `${targetName}’s draft · target branch`, value: salientValue(conflict.ours), full: oTxt, tag: 'target', tone: '#c2c2c2' },
    { key: 'theirs', title: `${sourceName}’s draft · source branch`, value: salientValue(conflict.theirs), full: tTxt, tag: 'source', tone: '#a4a4a4' },
  ];
  return (
    <div>
      {options.map((o) => {
        const selected = res?.choice === o.key || (!res && o.key === 'theirs');
        return (
          <button key={o.key} onClick={() => canEdit && onChoice(o.key)} disabled={!canEdit} className={`mb-2 flex w-full items-center gap-3 rounded-[11px] border-2 px-3.5 py-2.5 text-left transition ${res?.choice === o.key ? 'border-cobalt bg-cobalt-wash/70' : 'border-line bg-paper-soft hover:border-line-strong'}`} aria-pressed={res?.choice === o.key}>
            <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${res?.choice === o.key ? 'border-cobalt' : 'border-ink-faint'}`}>
              {(res?.choice === o.key) && <span className="h-2 w-2 rounded-full bg-cobalt" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-semibold text-ink">{o.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="display whitespace-nowrap text-[17px] leading-tight text-ink">{o.value}</span>
                <span className="mono shrink-0 rounded-full px-2 py-[3px] text-[8px] font-medium uppercase tracking-[0.08em]" style={{ background: `${o.tone}22`, color: o.key === 'ours' ? '#d7d7d7' : '#bababa' }}>{o.tag} · proposed</span>
              </span>
              <span className="mt-0.5 block truncate text-[10.5px] text-ink-faint">{o.full}</span>
            </span>
          </button>
        );
      })}
      {canEdit && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          <button onClick={() => onChoice('custom')} className={`rounded-md border px-2.5 py-1 text-[10.5px] font-semibold transition ${res?.choice === 'custom' ? 'border-cobalt bg-cobalt text-white' : 'border-line bg-paper-soft text-ink-soft hover:border-line-strong'}`}>Or write a combined wording</button>
          <button onClick={() => onChoice('both')} className={`rounded-md border px-2.5 py-1 text-[10.5px] font-semibold transition ${res?.choice === 'both' ? 'border-seal bg-seal text-white' : 'border-line bg-paper-soft text-ink-soft hover:border-line-strong'}`}>Keep both texts</button>
        </div>
      )}
      {res?.choice === 'custom' && canEdit && (
        <textarea className="input mt-2 !text-[12px]" rows={2} value={custom} onChange={(e) => onCustom(e.target.value)} aria-label={`Combined wording for ${conflict.clauseLabel}`} placeholder="Write the agreed wording…" />
      )}
      <div className="mono mt-4 flex items-center justify-between text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">
        <span>Reason for the resolution · required</span>
        {conflict.base && <span className="normal-case tracking-normal">start: {blockText(conflict.base).slice(0, 54)}{blockText(conflict.base).length > 54 ? '…' : ''}</span>}
      </div>
      <input className={`input mt-1.5 !h-[36px] !text-[11.5px] ${res && !(reason || '').trim() ? '!border-seal' : ''}`} placeholder="e.g. aligns with the 21 June replacement source — confirm with client" value={reason} onChange={(e) => onReason(e.target.value)} disabled={!canEdit} aria-label={`Reason for resolving ${conflict.clauseLabel}`} />
      <label className="mt-2.5 flex items-center gap-2 text-[10.5px] text-ink-soft">
        <input type="checkbox" checked readOnly className="h-3.5 w-3.5 accent-cobalt" /> Keep both comments attached to the resolved clause
      </label>
    </div>
  );
}

function state_rev(c: MergeConflict) {
  return c.ours ? c.id.slice(-2) : c.theirs ? c.id.slice(-2) : '—';
}

export default function MergeStudioPage() {
  const { id: matterId } = useParams<{ id: string }>();
  const search = useSearchParams();
  const { state, user, roleIn, isMember, getMatter, branchHead, saveRevision, updateState, logActivity, toast, getDoc, ensureDocBranch } = useSamhita();
  const role = roleIn(matterId);
  const matter = getMatter(matterId);
  const isPartner = role === 'partner' && isMember(matterId);
  const canEdit = (role === 'partner' || role === 'editor') && isMember(matterId);

  const matterDocs = state.files.filter((f) => f.matter_id === matterId && f.kind === 'docx' && f.source_id !== 'FOLDER');
  const [docId, setDocId] = useState<string>(search.get('doc') || matterDocs[0]?.id || 'doc-agreement');
  const doc = getDoc(docId);
  const docBranches = state.branches.filter((b) => b.doc_id === docId);

  // Branch selection for merging: target (ours, "into") and source (theirs, "from")
  const [targetId, setTargetId] = useState<string>(search.get('into') || 'br-main');
  const [sourceId, setSourceId] = useState<string>(search.get('from') || '');
  const target = docBranches.find((b) => b.id === targetId) || docBranches.find((b) => b.name === 'main') || docBranches[0];
  const nonMain = docBranches.filter((b) => b.id !== target?.id);
  const source = nonMain.find((b) => b.id === sourceId) || nonMain.find((b) => b.state === 'In Review') || nonMain.find((b) => b.name !== 'main') || nonMain[0];

  // UI state
  const [activeReqId, setActiveReqId] = useState<string | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, Res>>({});
  const [customText, setCustomText] = useState<Record<string, string>>({});
  const [reasonDraft, setReasonDraft] = useState<Record<string, string>>({});
  const [scrub, setScrub] = useState(100);
  const [playing, setPlaying] = useState(false);
  const [myReasons, setMyReasons] = useState<Record<string, string>>({}); // conflict-resolution reasons persisted by preview
  const [newReqOpen, setNewReqOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeFail, setMergeFail] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [curChangedLabel, setCurChangedLabel] = useState<string | null>(null);
  const [activeConflictId, setActiveConflictId] = useState<string | null>(null);
  const setActiveConflict = (id: string) => { setActiveConflictId(id); if (latestPreview) { setLatestPreviewId(latestPreview.id); } };
  const [latestPreviewId, setLatestPreviewId] = useState<string | null>(null);
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ensure the selected docx has at least a main branch
  useEffect(() => {
    const d = state.files.find((f) => f.id === docId);
    if (d && d.kind === 'docx' && !state.branches.some((b) => b.doc_id === docId)) ensureDocBranch(docId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, state.branches.length]);

  // keep target sane when doc changes
  useEffect(() => {
    const bs = state.branches.filter((b) => b.doc_id === docId);
    if (!bs.some((b) => b.id === targetId)) setTargetId((bs.find((b) => b.name === 'main') || bs[0])?.id || '');
    if (sourceId && !bs.some((b) => b.id === sourceId)) setSourceId('');
    setActiveReqId(null);
    setResolutions({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  const headOf = (branchId?: string) => (branchId ? branchHead(branchId) : undefined);
  const oursHead = headOf(target?.id);
  const theirsHead = headOf(source?.id);

  // Requests involving the selected pair (most recent first)
  const pairReqs = state.reviewRequests
    .filter((r) => r.docId === docId && r.targetBranchId === target?.id && r.sourceBranchId === source?.id)
    .sort((a, b) => b.requestedAt - a.requestedAt);
  const req = state.reviewRequests.find((r) => r.id === activeReqId) || pairReqs[0] || null;
  const previews = req ? state.previews.filter((p) => p.reviewRequestId === (req as unknown as { id: string }).id).sort((a, b) => b.createdAt - a.createdAt) : [];
  const latestPreview = previews[0] || null;
  const approvals = req ? state.approvals.filter((a) => a.reviewRequestId === req.id).sort((a, b) => b.approvedAt - a.approvedAt) : [];
  const activeApproval = approvals.find((a) => a.status === 'active') || null;
  const merges = state.merges.filter((m) => m.docId === docId).sort((a, b) => b.mergedAt - a.mergedAt);
  const lastMerge = merges[0] || null;

  // Live computation for the current heads vs preview snapshot
  const live = useMemo(() => {
    if (!oursHead || !theirsHead || !source || !target) return null;
    return threeWayMerge(state.revisions, oursHead.id, theirsHead.id);
  }, [oursHead, theirsHead, state.revisions, source, target]);

  if (!matter || !user || !isMember(matterId)) return null;

  // ----- Actions -----
  const startPlay = () => {
    if (playing) { if (playRef.current) clearInterval(playRef.current); setPlaying(false); return; }
    setPlaying(true);
    setScrub(20);
    playRef.current = setInterval(() => {
      setScrub((s) => {
        if (s >= 100) { if (playRef.current) clearInterval(playRef.current); setPlaying(false); return 100; }
        return Math.min(100, s + 8);
      });
    }, 170);
  };

  const openRequest = () => {
    if (!target || !source || !oursHead || !theirsHead) return;
    if (!canEdit) { toast({ tone: 'bad', title: 'Not permitted', body: 'Only a partner or editor can request review.' }); return; }
    if (target.id === source.id) { toast({ tone: 'warn', title: 'Pick two different branches', body: 'Review is requested between separate drafts.' }); return; }
    const r: ReviewRequest = {
      id: `rr-${Date.now().toString(36)}`,
      docId,
      title: reqTitle.trim() || `${source.name} → ${target.name}`,
      description: reqDesc.trim() || `Merge ${source.name} (r${theirsHead.rev}) into ${target.name} (r${oursHead.rev}).`,
      targetBranchId: target.id,
      sourceBranchId: source.id,
      targetRevId: oursHead.id,
      sourceRevId: theirsHead.id,
      status: 'In Review',
      requestedBy: user.id,
      requestedAt: Date.now(),
    };
    updateState((prev) => ({ ...prev, reviewRequests: [r, ...prev.reviewRequests], branches: prev.branches.map((b) => (b.id === source.id ? { ...b, state: 'In Review' } : b)) }));
    logActivity(matterId, 'Review requested', `“${r.title}”: ${source.name} r${theirsHead.rev} → ${target.name} r${oursHead.rev}.`, 'review');
    setActiveReqId(r.id);
    setNewReqOpen(false);
    setReqTitle('');
    setReqDesc('');
    setResolutions({});
    setMyReasons({});
    toast({ tone: 'ok', title: 'Review requested', body: 'Now compare the drafts, resolve conflicts and generate a merge preview.' });
  };

  /** Compute the resolved combined blocks + reasons; returns null if conflicts remain unresolved. */
  const computeCombined = (conflicts: MergeConflict[], mergedBlocks: Block[], resMap: Record<string, Res>, prevReasons: Record<string, string>) => {
    const unresolved = conflicts.filter((c) => !(resMap[c.id] && resMap[c.id].reason.trim()));
    if (unresolved.length) return { error: `${unresolved.length} conflict${unresolved.length > 1 ? 's' : ''} still need a chosen wording and a recorded reason.` as string, unresolved };
    const combined = applyResolutions(mergedBlocks, conflicts, resMap);
    const record: MergeResolution[] = conflicts.map((c) => ({ conflictId: c.id, choice: resMap[c.id].choice, custom: resMap[c.id].custom, reason: resMap[c.id].reason.trim(), by: user.name, at: nowStamp() }));
    void prevReasons;
    return { combined, record, unresolved: [] as MergeConflict[] };
  };

  const generatePreview = () => {
    if (!req || !live || !oursHead || !theirsHead) return;
    if (!canEdit) { toast({ tone: 'bad', title: 'Not permitted', body: 'Only a partner or editor can resolve conflicts and prepare a preview.' }); return; }
    if (live.error) { toast({ tone: 'bad', title: 'Merge stopped', body: live.error }); return; }
    const out = computeCombined(live.conflicts, live.mergedBlocks, resolutions, myReasons);
    if ('error' in out) { toast({ tone: 'warn', title: 'Resolve conflicts first', body: out.error }); return; }
    const hash = combinedHash(out.combined, oursHead.id, theirsHead.id);
    // mark previous open/approved previews as superseded (their approvals go stale)
    const prevOpen = state.previews.filter((p) => p.reviewRequestId === req.id && p.status !== 'merged');
    setBusyAction('preview');
    setTimeout(() => {
      const p: MergePreview = {
        id: `mp-${Date.now().toString(36)}`,
        docId,
        reviewRequestId: req.id,
        targetBranchId: target!.id,
        sourceBranchId: source!.id,
        baseRevId: live.baseRev!.id,
        baseRev: live.baseRev!.rev,
        oursRevId: oursHead.id,
        oursRev: oursHead.rev,
        theirsRevId: theirsHead.id,
        theirsRev: theirsHead.rev,
        conflicts: clone(live.conflicts),
        mergedBlocks: clone(out.combined),
        resolutions: out.record,
        combinedHash: hash,
        openComments: state.comments.filter((c) => c.doc_id === docId && !c.resolved).map((c) => ({ id: c.id, blockId: c.block_id, quote: c.quote, body: c.body, author: c.author, locationUnresolved: !!c.location_unresolved })),
        createdAt: Date.now(),
        createdBy: user.id,
        status: 'open',
      };
      updateState((prev) => ({
        ...prev,
        previews: [...prev.previews.map((x) => (prevOpen.some((o) => o.id === x.id) ? { ...x, status: 'superseded' as const } : x)), p],
        approvals: prev.approvals.map((a) => (a.reviewRequestId === req.id && a.status === 'active' ? { ...a, status: 'stale' as const, staleReason: 'A newer merge preview was generated; the earlier approval covered different content.' } : a)),
        reviewRequests: prev.reviewRequests.map((r) => (r.id === req.id ? { ...r, previewId: p.id, status: 'In Review' as const } : r)),
        branches: prev.branches.map((b) => (b.id === source!.id && b.state === 'Changes Requested' ? { ...b, state: 'In Review' as const } : b)),
      }));
      const savedReasons: Record<string, string> = {};
      live.conflicts.forEach((c) => { savedReasons[c.id] = `${resolutions[c.id].choice}${resolutions[c.id].custom ? `: ${resolutions[c.id].custom}` : ''} — ${resolutions[c.id].reason}`; });
      setMyReasons(savedReasons);
      setCurChangedLabel(null);
      setBusyAction(null);
      logActivity(matterId, 'Merge preview prepared', `Base r${p.baseRev} · ${target!.name} r${p.oursRev} + ${source!.name} r${p.theirsRev} · hash ${hash}.`, 'review');
      toast({ tone: 'ok', title: 'Merge preview generated', body: `Base r${p.baseRev}, ${target!.name} r${p.oursRev} + ${source!.name} r${p.theirsRev}, combined hash ${hash}. A partner can approve exactly this preview.` });
    }, 420);
  };

  const approve = (p: MergePreview) => {
    if (!isPartner) { toast({ tone: 'bad', title: 'Only a partner may approve', body: 'Editors can request review and resolve conflicts; approval is partner-only.' }); return; }
    if (!req) return;
    if (p.status !== 'open') { toast({ tone: 'warn', title: 'This preview is no longer open', body: 'Generate a fresh preview before approving.' }); return; }
    // Verify preview still matches the current heads (stale preview guard at approval time)
    const curOurs = branchHead(p.targetBranchId), curTheirs = branchHead(p.sourceBranchId);
    if (!curOurs || !curTheirs || curOurs.id !== p.oursRevId || curTheirs.id !== p.theirsRevId) {
      updateState((prev) => ({ ...prev, previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'superseded' as const } : x)) }));
      toast({ tone: 'bad', title: 'Stale preview', body: 'A branch changed after this preview was generated. Generate a fresh preview to review the new text.' });
      return;
    }
    if (p.combinedHash !== combinedHash(p.mergedBlocks, p.oursRevId, p.theirsRevId)) {
      toast({ tone: 'bad', title: 'Preview integrity check failed', body: 'Combined text no longer matches its hash. Generate a fresh preview.' });
      return;
    }
    setBusyAction('approve');
    setTimeout(() => {
      const ap: Approval = {
        id: `ap-${Date.now().toString(36)}`,
        previewId: p.id,
        reviewRequestId: req.id,
        docId,
        targetBranchId: p.targetBranchId,
        sourceBranchId: p.sourceBranchId,
        baseRevId: p.baseRevId,
        oursRevId: p.oursRevId,
        oursRev: p.oursRev,
        theirsRevId: p.theirsRevId,
        theirsRev: p.theirsRev,
        combinedHash: p.combinedHash,
        approvedBy: user.id,
        approvedAt: Date.now(),
        status: 'active',
      };
      updateState((prev) => ({
        ...prev,
        approvals: [
          ...prev.approvals.map((a) => (a.reviewRequestId === req.id && a.status === 'active' ? { ...a, status: 'stale' as const, staleReason: 'Superseded by a newer partner approval.' } : a)),
          ap,
        ],
        previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'approved' as const } : x)),
        reviewRequests: prev.reviewRequests.map((r) => (r.id === req.id ? { ...r, status: 'Approved' as const, approvalId: ap.id } : r)),
        branches: prev.branches.map((b) => (b.id === p.sourceBranchId ? { ...b, state: 'Approved' as const } : b)),
      }));
      setBusyAction(null);
      logActivity(matterId, 'Combined draft approved', `Preview ${p.id} approved by Maya: base r${p.baseRev}, ${target!.name} r${p.oursRev}, ${source!.name} r${p.theirsRev}, combined hash ${p.combinedHash}. Approval is bound to these exact versions and text.`, 'review');
      toast({ tone: 'ok', title: 'Approved — bound to exact versions', body: `Approved ${target!.name} r${p.oursRev} + ${source!.name} r${p.theirsRev} with combined hash ${p.combinedHash}. Any change to either branch or the wording makes this approval stale.` });
    }, 380);
  };

  const rejectRequest = (r: ReviewRequest) => {
    if (!isPartner) { toast({ tone: 'bad', title: 'Only a partner may request changes', body: 'Ask Maya to review and request changes.' }); return; }
    updateState((prev) => ({
      ...prev,
      reviewRequests: prev.reviewRequests.map((x) => (x.id === r.id ? { ...x, status: 'Changes Requested' as const } : x)),
      branches: prev.branches.map((b) => (b.id === r.sourceBranchId ? { ...b, state: 'Changes Requested' as const } : b)),
    }));
    logActivity(matterId, 'Changes requested', `Partner requested changes on ${source?.name}. ${r.title}.`, 'review');
    toast({ tone: 'info', title: 'Changes requested', body: 'Edit the source branch and request review again.' });
  };

  const mergeNow = (p: MergePreview) => {
    if (!isPartner) { toast({ tone: 'bad', title: 'Only a partner may merge', body: 'Approval and merge are restricted to a partner with current case access.' }); return; }
    const ap = approvals.find((a) => a.previewId === p.id && a.status === 'active');
    const curOurs = branchHead(p.targetBranchId);
    const curTheirs = branchHead(p.sourceBranchId);
    if (!ap) {
      // No active approval → check why: stale or none
      const stale = approvals.find((a) => a.previewId === p.id && a.status === 'stale');
      if (stale) {
        toast({ tone: 'bad', title: 'Stale approval rejected', body: stale.staleReason || 'The branch or combined wording changed after approval. Generate a fresh preview and obtain fresh approval.' });
      } else {
        toast({ tone: 'warn', title: 'Approval required', body: 'Maya must approve the exact preview before it can be merged.' });
      }
      return;
    }
    // Recompute current combined text from current heads and compare with approval binding
    if (!curOurs || !curTheirs) { toast({ tone: 'bad', title: 'Merge stopped', body: 'A branch no longer exists.' }); return; }
    let reason = '';
    if (curOurs.id !== ap.oursRevId || curTheirs.id !== ap.theirsRevId) {
      reason = `Branch head changed after approval: approved ${target!.name} r${ap.oursRev} + ${source!.name} r${ap.theirsRev}; now ${target!.name} r${curOurs.rev} + ${source!.name} r${curTheirs.rev}.`;
    } else {
      const recheck = threeWayMerge(state.revisions, curOurs.id, curTheirs.id);
      if (recheck.error) { toast({ tone: 'bad', title: 'Merge stopped', body: recheck.error }); return; }
      const resMap: Record<string, Res> = {};
      p.resolutions.forEach((res) => { resMap[res.conflictId] = { choice: res.choice, custom: res.custom, reason: res.reason }; });
      // Ensure the conflict set still matches the preview
      const sameConflicts = recheck.conflicts.length === p.conflicts.length && recheck.conflicts.every((c) => p.conflicts.some((x) => x.id === c.id && blockText(x.ours) === blockText(c.ours) && blockText(x.theirs) === blockText(c.theirs)));
      const nowCombined = sameConflicts ? applyResolutions(recheck.mergedBlocks, recheck.conflicts, resMap) : null;
      const nowHash = nowCombined ? combinedHash(nowCombined, curOurs.id, curTheirs.id) : 'mismatch';
      if (!nowCombined || nowHash !== ap.combinedHash) {
        reason = `Combined wording no longer matches the approved text (approved hash ${ap.combinedHash}, current ${nowHash}).`;
      }
    }
    if (reason) {
      updateState((prev) => ({ ...prev, approvals: prev.approvals.map((a) => (a.id === ap.id ? { ...a, status: 'stale' as const, staleReason: reason } : a)), previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'superseded' as const } : x)), reviewRequests: prev.reviewRequests.map((r) => (r.id === req!.id ? { ...r, status: 'In Review' as const } : r)) }));
      setCurChangedLabel(reason);
      logActivity(matterId, 'Stale approval rejected', reason, 'review');
      toast({ tone: 'bad', title: 'Stale approval — fresh preview required', body: `${reason} The old approval is kept in history but cannot merge the changed content.` });
      return;
    }
    // All-or-nothing commit: merge revision + branch head + approval + merge record in one state update
    setMergeBusy(true);
    setMergeFail(false);
    setTimeout(() => {
      // simulate the backend going down mid-save — demonstrated via a guard; state is committed atomically or not at all
      if (mergeFail) {
        setMergeBusy(false);
        toast({ tone: 'bad', title: 'Merge interrupted — nothing was saved', body: 'The save was rolled back: no partial merge exists. The branch heads, approval and history are exactly as before. Try Merge again.' });
        return;
      }
      setBusyAction('merge');
      setTimeout(() => {
        const r0 = req!;
        const targetBr = state.branches.find((b) => b.id === p.targetBranchId)!;
        const sourceBr = state.branches.find((b) => b.id === p.sourceBranchId)!;
        const newRevId = `rev-${targetBr.id}-${p.oursRev + 1}-m${Date.now().toString(36)}`;
        const newRev: BranchRevision = {
          id: newRevId,
          branchId: targetBr.id,
          docId,
          rev: p.oursRev + 1,
          authorId: p.createdBy,
          note: `Merge of ${sourceBr.name} r${p.theirsRev} into ${targetBr.name} (base r${p.baseRev}). Approved by ${USERS.find((u) => u.id === ap.approvedBy)?.name}.`,
          parents: [p.oursRevId, p.theirsRevId],
          blocks: clone(p.mergedBlocks),
          created: Date.now(),
          kind: 'merge',
        };
        const rec: MergeRecord = {
          id: `mg-${Date.now().toString(36)}`,
          docId,
          previewId: p.id,
          approvalId: ap.id,
          targetBranchId: targetBr.id,
          sourceBranchId: sourceBr.id,
          mergedRevId: newRevId,
          mergedRev: newRev.rev,
          parents: { target: { revId: p.oursRevId, rev: p.oursRev }, source: { revId: p.theirsRevId, rev: p.theirsRev } },
          baseRev: p.baseRev,
          combinedHash: p.combinedHash,
          mergedBy: user.id,
          mergedAt: Date.now(),
        };
        updateState((prev) => ({
          ...prev,
          revisions: [...prev.revisions, newRev],
          branches: prev.branches.map((b) =>
            b.id === targetBr.id
              ? { ...b, head_rev: newRev.rev, head_id: newRevId, updated: nowStamp(), note: newRev.note, state: 'Draft' as const }
              : b.id === sourceBr.id
                ? { ...b, state: 'Merged' as const, merged_from: [targetBr.name], parent_rev: p.theirsRev }
                : b,
          ),
          approvals: prev.approvals.map((a) => (a.id === ap.id ? { ...a, status: 'merged' as const } : a)),
          previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'merged' as const } : x)),
          reviewRequests: prev.reviewRequests.map((r) => (r.id === r0.id ? { ...r, status: 'Merged' as const, mergedRevId: newRevId, mergedAt: Date.now() } : r)),
          merges: [...prev.merges, rec],
        }));
        setBusyAction(null);
        setMergeBusy(false);
        logActivity(matterId, 'Merge committed', `${sourceBr.name} r${p.theirsRev} merged into ${targetBr.name} as r${newRev.rev} from shared base r${p.baseRev} (approval ${ap.id}).`, 'merge');
        toast({ tone: 'ok', title: `Merged as revision ${newRev.rev}`, body: `${targetBr.name} now has the approved combined text. Both drafts, the approval and this merge record are linked in history.` });
      }, 600);
    }, 500);
  };

  /** Editor-side helper: bump a branch by one saved edit so the user can test stale approval quickly. */
  const simulateBranchEdit = (branchId: string, kind: 'effective' | 'liability') => {
    if (!canEdit) { toast({ tone: 'bad', title: 'Not permitted', body: 'Only a partner or editor can edit branches.' }); return; }
    const b = state.branches.find((x) => x.id === branchId);
    const h = branchHead(branchId);
    if (!b || !h) return;
    const next = clone(h.blocks);
    const stamp = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
    const targetBlock = next.find((x) => x.id === (kind === 'effective' ? 'b-effective' : 'b-liability'));
    if (targetBlock) {
      const cur = blockText(targetBlock);
      const addition = kind === 'effective' ? ` (confirmed ${stamp})` : ` [subject to schedule ${stamp}]`;
      targetBlock.runs = [{ text: cur + addition }];
    } else {
      next.push({ id: `b-extra-${Date.now().toString(36)}`, type: 'paragraph', runs: [{ text: kind === 'effective' ? `Effective-date confirmation added ${stamp}.` : `Replacement liability cap paragraph added ${stamp}.` }] });
    }
    setBusyAction(`edit-${branchId}`);
    setTimeout(() => {
      saveRevision({ branchId, blocks: next, note: `Post-approval edit on ${b.name}: ${kind} clause updated ${stamp}.`, kind: 'edit' });
      const openApproval = state.approvals.find((a) => a.status === 'active' && a.reviewRequestId === req?.id);
      if (openApproval) {
        updateState((prev) => ({
          ...prev,
          approvals: prev.approvals.map((a) => (a.id === openApproval.id ? { ...a, status: 'stale' as const, staleReason: `Branch ${b.name} changed after approval (new revision saved at ${stamp}).` } : a)),
          previews: prev.previews.map((x) => (x.id === openApproval.previewId ? { ...x, status: 'superseded' as const } : x)),
          reviewRequests: prev.reviewRequests.map((r) => (r.id === openApproval.reviewRequestId ? { ...r, status: 'In Review' as const } : r)),
        }));
        logActivity(matterId, 'Approval marked stale', `${b.name} changed after Maya approved. Earlier approval kept in history; fresh preview required.`, 'review');
        setCurChangedLabel(`${b.name} moved r${h.rev} → r${h.rev + 1} (${kind} clause edited)`);
        setBusyAction(null);
        toast({ tone: 'warn', title: 'Approval is now stale', body: `${b.name} changed after approval. The old approval stays in history but cannot merge the new content. Generate a fresh preview.` });
      } else {
        setBusyAction(null);
        toast({ tone: 'ok', title: `${b.name} saved a new revision`, body: 'Any open preview or approval for the old versions is now out of date.' });
      }
    }, 380);
  };

  const activePreview: MergePreview | null = latestPreview;
  // Is the latest preview still valid against current heads?
  const previewIsCurrent = !!activePreview && !!oursHead && !!theirsHead && activePreview.oursRevId === oursHead.id && activePreview.theirsRevId === theirsHead.id;
  const previewApproval = activePreview ? state.approvals.find((a) => a.previewId === activePreview.id) : undefined;
  const activeApprovalForPreview = previewApproval && previewApproval.status === 'active' ? previewApproval : null;
  const staleApprovalForPreview = previewApproval && (previewApproval.status === 'stale' || (previewApproval.status === 'active' && !previewIsCurrent)) ? previewApproval : null;
  const mergedApprovalForPreview = previewApproval && previewApproval.status === 'merged' ? previewApproval : null;

  const showLegend = (tone: 'base' | 'ours' | 'theirs') => (tone === 'base' ? 'border-ink/15 bg-paper/70 text-ink-soft' : tone === 'ours' ? 'border-cobalt/30 bg-cobalt-wash text-cobalt-deep' : 'border-moss/30 bg-moss/10 text-moss');

  const targetName = target?.name || 'into';
  const sourceName = source?.name || 'from';
  const branchLabel = (b: Branch | undefined) => (b ? (b.name === 'main' ? 'main' : b.name) : '—');
  const targetLabel = branchLabel(target);
  const sourceLabel = branchLabel(source);
  const targetOwner = target ? USERS.find((u) => u.id === target.author_id)?.first || targetLabel : targetLabel;
  const sourceOwner = source ? USERS.find((u) => u.id === source.author_id)?.first || sourceLabel : sourceLabel;

  // Combined text map for the stacked layer preview (from the latest preview, or live when resolutions exist)
  const combinedByBlock = new Map<string, Block[]>();
  if (previewIsCurrent && latestPreview) {
    for (const b of latestPreview.mergedBlocks) combinedByBlock.set(b.id, [...(combinedByBlock.get(b.id) || []), b]);
  } else if (live && !live.error) {
    const resolved = applyResolutions(live.mergedBlocks, live.conflicts, resolutions);
    for (const b of resolved) combinedByBlock.set(b.id, [...(combinedByBlock.get(b.id) || []), b]);
  }

  const unresolvedConflicts = live ? live.conflicts.filter((c) => !(resolutions[c.id]?.reason || '').trim() || !resolutions[c.id]?.choice) : [];
  const canGenerate = canEdit && !!live && !live.error && unresolvedConflicts.length === 0 && !busyAction;

  // Resolve-path steps (04a / 04b / 04c right-side timeline)
  const stepResolve: StepState = live && live.conflicts.length > 0 ? (unresolvedConflicts.length === 0 ? 'done' : 'current') : 'done';
  const stepPreview: StepState = previewIsCurrent && latestPreview ? (latestPreview.status === 'merged' ? 'done' : 'done') : (staleApprovalForPreview || (latestPreview && !previewIsCurrent) ? 'rejected' : unresolvedConflicts.length === 0 ? 'current' : 'todo');
  const stepApprove: StepState = activeApprovalForPreview ? 'done' : mergedApprovalForPreview ? 'done' : staleApprovalForPreview ? 'rejected' : previewIsCurrent && latestPreview ? 'current' : 'todo';
  const stepMerge: StepState = mergedApprovalForPreview || (activeApprovalForPreview && !previewIsCurrent) ? 'done' : activeApprovalForPreview ? 'current' : 'todo';
  const mergedRecord = latestPreview ? state.merges.find((m) => m.previewId === latestPreview.id) : undefined;

  return (
    <MatterShell matterId={matterId} wide>
      <MatterHeader
        matterId={matterId}
        title="Reconcile three versions."
        subtitle="Compare the saved starting draft with both branches. Non-clashing edits combine automatically; a clause changed differently on each side needs a lawyer’s decision."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <select className="input !h-8 !w-auto max-w-[200px] text-[12px]" value={docId} onChange={(e) => setDocId(e.target.value)} aria-label="Agreement to merge">
              {matterDocs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <span className="mono hidden items-center rounded-full border border-line bg-paper-soft px-3 py-1.5 text-[10px] uppercase tracking-[0.08em] text-ink-soft sm:inline-flex">
              Preview {latestPreview ? latestPreview.combinedHash.slice(1, 5) : '—'} · {latestPreview ? latestPreview.status : 'none'}
            </span>
            <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="btn btn-sm"><Icon.Doc size={13} /> Open editor</Link>
          </div>
        }
      />

      {!doc || docBranches.length === 0 ? (
        <div className="card rounded-xl p-10 text-center text-[13px] text-ink-faint">No editable agreement in this matter.</div>
      ) : (
        <div className="space-y-4">
          {/* Eyebrow + source chips row (BASE · OURS · THEIRS) */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="mono text-[10px] font-semibold uppercase tracking-[0.1em] text-cobalt">
                Merge Studio · {previewIsCurrent && latestPreview ? (latestPreview.status === 'merged' ? 'Merged' : activeApprovalForPreview ? 'Approved — ready to merge' : 'Preview ready') : live && live.conflicts.length > 0 ? 'Step 2 of 3 · Resolve conflicts' : 'Step 1 of 3 · Stack drafts'}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-ink-faint">
                <span>Shared starting version:</span>
                {live && live.baseRev ? (
                  <span className="rounded-full border border-line bg-paper-soft px-2.5 py-0.5 font-medium text-ink-soft">r{live.baseRev.rev} on {state.branches.find((b) => b.id === live.baseRev!.branchId)?.name || 'main'}</span>
                ) : (
                  <span className="text-seal">{live?.error || 'searching saved history…'}</span>
                )}
                {live && !live.error && (
                  <span>· {live.rows.length} clauses compared · {live.conflicts.length === 0 ? 'no clashes' : `${live.conflicts.length} clash${live.conflicts.length > 1 ? 'es' : ''}${unresolvedConflicts.length === 0 ? ' resolved' : ''}`}</span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <SourceChip kind="BASE" name={`v1 · r${live?.baseRev?.rev ?? '?'} · shared`} />
              <SourceChip kind="OURS" name={target ? `${targetLabel} · r${target.head_rev}` : 'No target branch'} />
              <SourceChip kind="THEIRS" name={source ? `${sourceLabel} · r${source.head_rev}` : 'No source branch yet'} />
            </div>
          </div>

          {/* Draft pickers + actions (needed to create branches / bump revisions) */}
          <section className="card rounded-2xl p-4 sm:p-5">
            <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr]">
              <div className="rounded-xl border border-mustard/35 bg-mustard/[0.06] p-3">
                <div className="mono text-[9px] font-medium uppercase tracking-[0.1em] text-[#d7d7d7]">Into · target branch (OURS)</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <Icon.Branch size={15} className="text-[#d7d7d7]" />
                  <select className="input !h-8 flex-1 !w-auto text-[13px] font-semibold" value={target?.id || ''} onChange={(e) => { setTargetId(e.target.value); setActiveReqId(null); setResolutions({}); setMyReasons({}); }} aria-label="Target branch (into)">
                    {docBranches.map((b) => <option key={b.id} value={b.id}>{b.name} · r{b.head_rev}</option>)}
                  </select>
                  <Chip tone={target?.state === 'Approved' ? 'moss' : 'neutral'}>{target?.state}</Chip>
                </div>
                <div className="mt-1.5 text-[11px] text-ink-faint">{oursHead ? `Head r${oursHead.rev} · ${USERS.find((u) => u.id === oursHead.authorId)?.name} · ${new Date(oursHead.created).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}` : 'No head'}</div>
                {target && canEdit && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button className="btn btn-sm" onClick={() => simulateBranchEdit(target.id, 'liability')} disabled={!!busyAction} title="Saves a new revision on the target branch to test stale approval"><Icon.Edit size={12} /> Edit {targetLabel}: liability</button>
                    <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="btn btn-sm"><Icon.Doc size={12} /> Open in editor</Link>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-center"><span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-paper text-ink-faint"><Icon.Merge size={18} /></span></div>
              <div className="rounded-xl border border-cobalt/30 bg-cobalt/[0.045] p-3">
                <div className="mono text-[9px] font-medium uppercase tracking-[0.1em] text-cobalt">From · source branch (THEIRS)</div>
                {source ? (
                  <>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <Icon.Branch size={15} className="text-cobalt" />
                      <select className="input !h-8 flex-1 !w-auto text-[13px] font-semibold" value={source.id} onChange={(e) => { setSourceId(e.target.value); setActiveReqId(null); setResolutions({}); setMyReasons({}); }} aria-label="Source branch (from)">
                        {nonMain.map((b) => <option key={b.id} value={b.id}>{b.name} · r{b.head_rev}</option>)}
                      </select>
                      <Chip tone={source.state === 'Approved' ? 'moss' : source.state === 'In Review' ? 'cobalt' : source.state === 'Changes Requested' ? 'seal' : source.state === 'Merged' ? 'dark' : 'neutral'}>{source.state}</Chip>
                    </div>
                    <div className="mt-1.5 text-[11px] text-ink-faint">{theirsHead ? `Head r${theirsHead.rev} · ${USERS.find((u) => u.id === theirsHead.authorId)?.name} · ${new Date(theirsHead.created).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}` : 'No head'}</div>
                    {canEdit && <button className="btn btn-sm mt-2" onClick={() => simulateBranchEdit(source.id, 'effective')} disabled={!!busyAction} title="Saves a new revision on the source branch to test stale approval"><Icon.Edit size={12} /> Edit {sourceLabel}: effective date</button>}
                  </>
                ) : (
                  <div className="mt-1.5 rounded-lg border border-dashed border-cobalt/35 px-3 py-2.5 text-[12px] leading-relaxed text-ink-faint">
                    No second branch yet. Open the <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="font-semibold text-cobalt hover:underline">editor</Link> and use <strong>Branch from r{oursHead?.rev ?? 1}</strong> — e.g. <span className="mono">arjun-liability</span> or <span className="mono">nisha-notice</span> — then edit the same clause differently on each branch.
                  </div>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              {canEdit ? (
                <button className="btn btn-primary btn-sm" onClick={() => { setNewReqOpen(true); setReqTitle(`${sourceName} → ${targetName}`); setReqDesc(`Merge ${sourceName} r${theirsHead?.rev ?? '?'} into ${targetName} r${oursHead?.rev ?? '?'}.`); }} disabled={!source || !target || source.id === target.id}>
                  <Icon.Send size={13} /> Request review
                </button>
              ) : (
                <Chip tone="ochre">Approval &amp; merge: partner only</Chip>
              )}
              {pairReqs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {pairReqs.map((r) => (
                    <button key={r.id} onClick={() => { setActiveReqId(r.id); setResolutions({}); setMyReasons({}); }} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${req?.id === r.id ? 'border-ink bg-ink text-paper-soft' : 'border-line bg-paper-soft text-ink-soft hover:border-line-strong'}`}>
                      {r.title} <span className="opacity-70">· {r.status}</span>
                    </button>
                  ))}
                </div>
              )}
              <span className="ml-auto hidden text-[11px] text-ink-faint lg:inline">{isPartner ? 'You can resolve conflicts, approve exact previews and merge.' : 'Approval and merge are partner-only (Maya). You can stack, resolve and prepare previews.'}</span>
            </div>
          </section>

          {source && target && live && live.error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-seal/30 bg-seal/[0.05] px-4 py-3 text-[12.5px] text-seal" role="alert">
              <Icon.Alert size={16} className="mt-0.5 shrink-0" />
              <div><strong>Merge stopped.</strong> {live.error} Both drafts stay separate and unchanged.</div>
            </div>
          )}

          {source && target && live && !live.error && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,688px)_minmax(0,1fr)]">
              {/* ---------- LEFT COLUMN: stacked layers + change table ---------- */}
              <div className="min-w-0 space-y-5">
                <GitHubMergeDiff
                  docName={doc?.name || 'Agreement'}
                  rows={live.rows}
                  conflicts={live.conflicts}
                  resolutions={resolutions}
                  reasonDraft={reasonDraft}
                  customText={customText}
                  targetName={targetOwner}
                  sourceName={sourceOwner}
                  targetLabel={targetLabel}
                  sourceLabel={sourceLabel}
                  targetRev={oursHead?.rev ?? '?'}
                  sourceRev={theirsHead?.rev ?? '?'}
                  baseRev={live.baseRev?.rev ?? '?'}
                  canEdit={canEdit}
                  onChoose={(conflict, choice) => {
                    setResolutions((prev) => {
                      const cur = prev[conflict.id] || { choice, reason: '' };
                      const fallback = blockText(conflict.ours || conflict.theirs || { id: '', type: 'paragraph', runs: [] });
                      return { ...prev, [conflict.id]: { ...cur, choice, custom: choice === 'custom' ? (customText[conflict.id] || cur.custom || fallback) : undefined } };
                    });
                    if (choice === 'custom' && !customText[conflict.id]) {
                      setCustomText((p) => ({ ...p, [conflict.id]: blockText(conflict.ours || conflict.theirs || { id: '', type: 'paragraph', runs: [] }) }));
                    }
                    setActiveConflictId(conflict.id);
                  }}
                  onCustom={(conflict, v) => {
                    setCustomText((p) => ({ ...p, [conflict.id]: v }));
                    setResolutions((p) => ({ ...p, [conflict.id]: { ...(p[conflict.id] || { choice: 'custom' as const, reason: '' }), choice: 'custom' as const, custom: v } }));
                  }}
                  onReason={(conflict, v) => {
                    setReasonDraft((p) => ({ ...p, [conflict.id]: v }));
                    setResolutions((p) => ({ ...p, [conflict.id]: { ...(p[conflict.id] || { choice: 'theirs' as const }), reason: v } }));
                  }}
                />

                {/* Scrub control for the combined preview */}
                <section className="rounded-2xl border border-line bg-paper-soft p-4 shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="mono text-[9px] font-medium uppercase tracking-[0.1em] text-cobalt">Combined text · scrub</div>
                      <div className="display mt-0.5 text-[18px] leading-tight">{latestPreview && previewIsCurrent ? (latestPreview.status === 'merged' ? 'Merged text (committed)' : latestPreview.status === 'approved' ? 'Approved combined text' : 'Preview combined text') : 'Live combined text'}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Icon.Play size={14} className="text-cobalt" />
                      <input type="range" min={0} max={100} value={scrub} onChange={(e) => setScrub(Number(e.target.value))} className="scrub-range w-[150px] sm:w-[200px]" style={{ ['--pct' as string]: `${scrub}%` }} aria-label="Scrub combined text reveal" />
                      <span className="mono w-9 text-right text-[11px] text-ink-faint">{scrub}%</span>
                      <button className="btn btn-sm" onClick={startPlay}>{playing ? 'Pause' : 'Play'}</button>
                    </div>
                  </div>
                  <div className="mt-3 rounded-xl border border-line bg-paper/70 p-3.5">
                    {previewIsCurrent && latestPreview ? (
                      <div className="relative max-h-[220px] overflow-y-auto thin-scroll pr-1">
                        <div className="space-y-1.5">
                          {latestPreview.mergedBlocks.map((b, i) => (
                            <div key={b.id + i} className={`rounded-md px-2.5 py-1.5 text-[12.5px] leading-relaxed ${b.type === 'heading' ? 'display bg-paper-soft text-[14px] text-ink' : b.type === 'title' ? 'display bg-paper-soft text-[15px] text-ink' : 'bg-paper-soft/70 text-ink-soft'}`}>
                              {blockText(b)}
                            </div>
                          ))}
                        </div>
                        <div className="pointer-events-none absolute inset-0 bg-paper/70 backdrop-blur-[1px] transition-opacity duration-200" style={{ opacity: 1 - scrub / 100 }} aria-hidden />
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {(() => {
                          const blocks = applyResolutions(live.mergedBlocks, live.conflicts, resolutions);
                          return blocks.map((b, i) => (
                            <div key={b.id + i} className={`rounded-md px-2.5 py-1.5 text-[12.5px] leading-relaxed ${b.type === 'heading' || b.type === 'title' ? 'display bg-paper-soft text-[14px] text-ink' : 'bg-paper-soft/70 text-ink-soft'}`}>
                              {blockText(b)}
                              {live.conflicts.some((c) => c.blockId === b.id) && !resolutions[live.conflicts.find((c) => c.blockId === b.id)!.id]?.choice && (
                                <span className="ml-2 rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-semibold text-seal">unresolved — final wording chosen in the panel →</span>
                              )}
                            </div>
                          ));
                        })()}
                        <div className="pt-1 text-[11px] text-ink-faint">This is the live combination from the current heads. Generate a preview to lock the exact text and hash for approval.</div>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* ---------- RIGHT COLUMN: decision / approval / stale panel + timeline ---------- */}
              <div className="min-w-0">
                <section className="rounded-2xl border-[1.5px] border-ink bg-paper-soft p-5 shadow-card">
                  <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_208px]">
                    <div className="min-w-0">
                      {/* Header */}
                      {(() => {
                        const conflict = (activeConflictId && live.conflicts.find((c) => c.id === activeConflictId)) || live.conflicts.find((c) => !resolutions[c.id]?.choice) || live.conflicts.find((c) => !(resolutions[c.id]?.reason || '').trim()) || live.conflicts[0] || null;
                        if (mergedApprovalForPreview || (staleApprovalForPreview && latestPreview && latestPreview.status !== 'merged')) {
                          // ---- STALE APPROVAL panel (frame 04c) or MERGED panel ----
                          if (mergedApprovalForPreview) {
                            return (
                              <>
                                <div className="mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-moss">Merged · commit {mergedRecord?.id || '—'} · revision r{mergedRecord?.mergedRev ?? '?'}</div>
                                <h3 className="display mt-2 text-[26px] leading-tight">Merged into {targetLabel}</h3>
                                <p className="mt-1.5 max-w-[400px] text-[12.5px] leading-relaxed text-ink-soft">The approved combined text was committed atomically with its merge record. Both drafts, the approval and the shared starting version stay linked in history.</p>
                                <div className="mt-4 rounded-xl border border-line bg-paper p-3.5 text-[12px]">
                                  <div className="grid grid-cols-[110px_1fr] gap-y-1.5">
                                    <span className="mono text-[9px] uppercase tracking-[0.08em] text-ink-faint">APPROVER</span><span className="font-semibold">{USERS.find((u) => u.id === mergedApprovalForPreview.approvedBy)?.name}</span>
                                    <span className="mono text-[9px] uppercase tracking-[0.08em] text-ink-faint">OURS</span><span className="mono text-[11px]">{targetLabel} · r{mergedApprovalForPreview.oursRev}</span>
                                    <span className="mono text-[9px] uppercase tracking-[0.08em] text-ink-faint">THEIRS</span><span className="mono text-[11px]">{sourceLabel} · r{mergedApprovalForPreview.theirsRev}</span>
                                    <span className="mono text-[9px] uppercase tracking-[0.08em] text-ink-faint">COMBINED</span><span className="mono text-[11px]">{mergedApprovalForPreview.combinedHash} · base r{mergedRecord?.baseRev ?? live.baseRev?.rev}</span>
                                  </div>
                                </div>
                                <div className="mt-4 flex flex-wrap gap-2">
                                  <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="btn btn-primary"><Icon.Doc size={14} /> Open merged draft</Link>
                                  <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="btn"><Icon.Download size={14} /> Export approved DOCX in editor</Link>
                                </div>
                              </>
                            );
                          }
                          // stale panel
                          const ap = staleApprovalForPreview;
                          const changedBranch = curChangedLabel || (ap && oursHead && oursHead.id !== ap.oursRevId ? `${targetLabel} moved r${ap.oursRev} → r${oursHead.rev}` : ap && theirsHead && theirsHead.id !== ap.theirsRevId ? `${sourceLabel} moved r${ap.theirsRev} → r${theirsHead.rev}` : 'combined wording changed');
                          const currentHash = previewIsCurrent && latestPreview ? latestPreview.combinedHash : (() => { try { return combinedHash(applyResolutions(live.mergedBlocks, live.conflicts, resolutions), oursHead!.id, theirsHead!.id); } catch { return '—'; } })();
                          return (
                            <>
                              <div className="mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-seal">Stale approval · fresh preview required</div>
                              <h3 className="display mt-2 text-[26px] leading-tight">The approval no longer matches.</h3>
                              <p className="mt-1.5 max-w-[400px] text-[12.5px] leading-relaxed text-ink-soft">Maya approved a specific combined text for specific branch revisions. {ap?.staleReason || 'A branch or the combined wording changed afterwards.'} The old approval stays in history but cannot merge this result.</p>
                              <div className="mt-4 rounded-xl border border-line bg-paper p-3.5">
                                <div className="mono text-[8.5px] uppercase tracking-[0.1em] text-ink-faint">Approved earlier · now stale</div>
                                <div className="mono mt-1 text-[11px] text-ink-faint line-through decoration-seal/70 decoration-[2px]">{targetLabel} r{ap?.oursRev} + {sourceLabel} r{ap?.theirsRev} · {ap?.combinedHash}</div>
                                <div className="my-3 h-px bg-line" />
                                <div className="mono text-[8.5px] uppercase tracking-[0.1em] text-ink-faint">Current heads</div>
                                <div className="mono mt-1 text-[11px] font-medium text-ink">{targetLabel} r{oursHead?.rev} + {sourceLabel} r{theirsHead?.rev} · {currentHash}</div>
                                <div className="mt-1.5 text-[11px] font-semibold text-seal">Δ {changedBranch}</div>
                              </div>
                              <div className="mt-4 mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Next, in order</div>
                              <ol className="mt-2 space-y-2.5">
                                {[
                                  ['Re-stack the current heads', `Compare ${targetLabel} r${oursHead?.rev} with ${sourceLabel} r${theirsHead?.rev} against shared base r${live.baseRev?.rev}.`],
                                  ['Resolve any clash again', 'A changed clause needs a fresh choice and reason — earlier decisions stay in history only.'],
                                  ['Generate a fresh preview and get a new partner approval', 'Approval binds to the new branch revisions and the new combined hash.'],
                                ].map(([t, d], i) => (
                                  <li key={i} className="flex gap-2.5">
                                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-ink" />
                                    <div><div className="text-[12px] font-semibold text-ink">{t}</div><div className="text-[11px] leading-snug text-ink-faint">{d}</div></div>
                                  </li>
                                ))}
                              </ol>
                              {/* Earlier approval is stale. If the new heads still clash, decide again on the NEW texts — old reasons stay in history only. */}
                              {live.conflicts.length > 0 && (() => {
                                const c0 = live.conflicts.find((c) => !resolutions[c.id]?.choice || !(resolutions[c.id]?.reason || '').trim()) || live.conflicts[0];
                                const r0 = resolutions[c0.id];
                                return (
                                  <div className="mt-4 rounded-xl border border-seal/25 bg-seal/[0.025] p-3">
                                    <div className="mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-seal">Resolve again on the new heads · {c0.clauseLabel}</div>
                                    <div className="mt-1 text-[11px] leading-snug text-ink-faint">
                                      Old reason kept in history: <span className="line-through">{latestPreview?.resolutions.find((r) => r.conflictId === c0.id)?.reason || 'none recorded'}</span>
                                    </div>
                                    <div className="mt-2.5">
                                      <ConflictOptions
                                        conflict={c0}
                                        res={r0}
                                        custom={customText[c0.id] || (r0?.choice === 'custom' ? r0.custom || '' : '')}
                                        reason={reasonDraft[c0.id] || r0?.reason || ''}
                                        targetName={targetOwner}
                                        sourceName={sourceOwner}
                                        canEdit={canEdit}
                                        onChoice={(choice) => {
                                          setResolutions((prev) => {
                                            const cur = prev[c0.id] || { choice, reason: '' };
                                            return { ...prev, [c0.id]: { ...cur, choice, custom: choice === 'custom' ? (customText[c0.id] || cur.custom || blockText(c0.ours || c0.theirs || { id: '', type: 'paragraph', runs: [] })) : undefined } };
                                          });
                                          setActiveConflictId(c0.id);
                                        }}
                                        onCustom={(v) => { setCustomText((p) => ({ ...p, [c0.id]: v })); setResolutions((p) => ({ ...p, [c0.id]: { ...(p[c0.id] || { choice: 'custom' as const, reason: '' }), choice: 'custom' as const, custom: v } })); }}
                                        onReason={(v) => { setReasonDraft((p) => ({ ...p, [c0.id]: v })); setResolutions((p) => ({ ...p, [c0.id]: { ...(p[c0.id] || { choice: 'theirs' as const }), reason: v } })); }}
                                      />
                                    </div>
                                  </div>
                                );
                              })()}
                              <div className="mt-4 flex flex-wrap gap-2">
                                {canEdit && (
                                  <button className="btn btn-primary" onClick={generatePreview} disabled={!live || !!busyAction || unresolvedConflicts.length > 0}>
                                    {busyAction === 'preview' ? <Icon.Spinner size={14} /> : <Icon.Refresh size={14} />} Generate fresh preview
                                  </button>
                                )}
                                <button className="btn btn-sm btn-danger" onClick={() => mergeNow(latestPreview!)} title="The server rejects a stale approval even if someone retries the old merge request">
                                  <Icon.Stop size={12} /> Retry old merge (rejected)
                                </button>
                              </div>
                              <p className="mt-2.5 text-[11px] leading-snug text-ink-faint">Retrying the old approval is rejected by the same check that runs on every merge: the approval’s revisions and combined hash must equal the current branch heads and re-derived text.</p>
                            </>
                          );
                        }
                        if (conflict && !(previewIsCurrent && latestPreview)) {
                          // ---- CONFLICT panel (frame 04a) — shown only while no current preview exists for these heads ----
                          const r = resolutions[conflict.id];
                          const cIdx = live.conflicts.indexOf(conflict) + 1;
                          return (
                            <>
                              <div className="mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-seal">Conflict · clause {String(cIdx).padStart(2, '0')} · {conflict.clauseLabel}</div>
                              <h3 className="display mt-2 text-[26px] leading-tight">Choose the figure to keep.</h3>
                              <p className="mt-1.5 max-w-[392px] text-[12.5px] leading-relaxed text-ink-soft">Both proposals stay recorded in history. Pick one candidate, keep both texts, or write a combined wording — the reason you give is stored with the choice.</p>
                              <div className="mt-4">
                                <ConflictOptions
                                  conflict={conflict}
                                  res={r}
                                  custom={customText[conflict.id] || (r?.choice === 'custom' ? r.custom || '' : '')}
                                  reason={reasonDraft[conflict.id] || r?.reason || ''}
                                  targetName={targetOwner}
                                  sourceName={sourceOwner}
                                  canEdit={canEdit}
                                  onChoice={(choice) => {
                                    setResolutions((prev) => {
                                      const cur = prev[conflict.id] || { choice, reason: '' };
                                      return { ...prev, [conflict.id]: { ...cur, choice, custom: choice === 'custom' ? (customText[conflict.id] || cur.custom || blockText(conflict.ours || conflict.theirs || { id: '', type: 'paragraph', runs: [] })) : undefined } };
                                    });
                                    if (choice === 'custom' && !customText[conflict.id]) setCustomText((p) => ({ ...p, [conflict.id]: blockText(conflict.ours || conflict.theirs || { id: '', type: 'paragraph', runs: [] }) }));
                                  }}
                                  onCustom={(v) => { setCustomText((p) => ({ ...p, [conflict.id]: v })); setResolutions((p) => ({ ...p, [conflict.id]: { ...(p[conflict.id] || { choice: 'custom' as const, reason: '' }), choice: 'custom' as const, custom: v } })); }}
                                  onReason={(v) => { setReasonDraft((p) => ({ ...p, [conflict.id]: v })); setResolutions((p) => ({ ...p, [conflict.id]: { ...(p[conflict.id] || { choice: 'theirs' as const }), reason: v } })); }}
                                />
                              </div>
                              {live.conflicts.length > 1 && (
                                <div className="mt-4 flex flex-wrap gap-1.5">
                                  {live.conflicts.map((c, i) => {
                                    const okRes = !!(resolutions[c.id]?.choice && (resolutions[c.id]?.reason || '').trim());
                                    return (
                                      <button key={c.id} onClick={() => setActiveConflict(c.id)} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition ${c.id === conflict.id ? 'border-ink bg-ink text-paper-soft' : okRes ? 'border-moss/40 bg-moss/10 text-[#d0d0d0]' : 'border-seal/35 bg-seal/[0.06] text-seal'}`}>
                                        {String(i + 1).padStart(2, '0')} {c.clauseLabel} · {okRes ? resolutions[c.id].choice : 'open'}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
                                <button className="btn btn-primary" onClick={generatePreview} disabled={!canGenerate}>
                                  {busyAction === 'preview' ? <Icon.Spinner size={14} /> : <Icon.Merge size={14} />} {latestPreview && previewIsCurrent ? 'Generate fresh preview' : 'Generate merge preview'}
                                </button>
                                <span className="text-[11.5px] leading-snug text-ink-soft">
                                  {unresolvedConflicts.length === 0
                                    ? `${live.conflicts.length} of ${live.conflicts.length} clash${live.conflicts.length > 1 ? 'es' : ''} resolved with a recorded reason. Generate the preview to lock the combined text and hash.`
                                    : `${unresolvedConflicts.length} of ${live.conflicts.length} clash${live.conflicts.length > 1 ? 'es' : ''} still need a chosen wording and a reason.`}
                                </span>
                              </div>
                            </>
                          );
                        }
                        if (latestPreview && previewIsCurrent && activeApprovalForPreview) {
                          // ---- APPROVED panel (frame 04b) ----
                          const ap = activeApprovalForPreview;
                          return (
                            <>
                              <div className="mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-moss">Approved · exact preview · ready to merge</div>
                              <h3 className="display mt-2 text-[26px] leading-tight">Approval receipt.</h3>
                              <p className="mt-1.5 max-w-[400px] text-[12.5px] leading-relaxed text-ink-soft">This approval covers only the two saved branch revisions and the combined text below. Change either draft or the wording and it goes stale.</p>
                              <div className="mt-4 rounded-xl border border-line bg-paper p-3.5">
                                <div className="grid grid-cols-[112px_1fr] gap-y-2 text-[12px]">
                                  {[
                                    ['APPROVER', USERS.find((u) => u.id === ap.approvedBy)?.name || ap.approvedBy],
                                    ['APPROVED AT', new Date(ap.approvedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })],
                                    ['OURS', `${targetLabel} · r${ap.oursRev} (${oursHead?.id.slice(-6)})`],
                                    ['THEIRS', `${sourceLabel} · r${ap.theirsRev} (${theirsHead?.id.slice(-6)})`],
                                    ['COMBINED TEXT', `hash ${ap.combinedHash} · base r${latestPreview.baseRev}`],
                                  ].map(([k, v]) => (
                                    <React.Fragment key={k}>
                                      <span className="mono self-center text-[8.5px] font-medium uppercase tracking-[0.08em] text-ink-faint">{k}</span>
                                      <span className={`${k === 'OURS' || k === 'THEIRS' || k === 'COMBINED TEXT' ? 'mono text-[11px]' : 'font-semibold'} text-ink`}>{v}</span>
                                    </React.Fragment>
                                  ))}
                                </div>
                              </div>
                              <div className="mono mt-4 text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">Checks before merge</div>
                              <ul className="mt-2 space-y-2.5">
                                {[
                                  ['Partner with current case access', `${USERS.find((u) => u.id === user.id)?.name} · ${role?.replace('_', ' ')}`],
                                  ['Both branch heads match the approval', `${targetLabel} r${oursHead?.rev} + ${sourceLabel} r${theirsHead?.rev} — unchanged since approval`],
                                  ['Re-derived combined text matches the approved hash', `${ap.combinedHash} recomputed from the current heads and recorded decisions`],
                                  ['One atomic commit with idempotent retry', 'Merged revision, branch head, approval state and merge record save together or not at all'],
                                ].map(([t, d]) => (
                                  <li key={t} className="flex gap-2.5">
                                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-moss text-white"><Icon.Check size={10} /></span>
                                    <div><div className="text-[12px] font-semibold text-ink">{t}</div><div className="text-[11px] leading-snug text-ink-faint">{d}</div></div>
                                  </li>
                                ))}
                              </ul>
                              <div className="mt-4 flex flex-wrap items-center gap-2">
                                {isPartner ? (
                                  <button className="btn btn-primary !h-10 px-5" onClick={() => mergeNow(latestPreview)} disabled={mergeBusy || !!busyAction}>
                                    {mergeBusy || busyAction === 'merge' ? <Icon.Spinner size={15} /> : <Icon.Merge size={15} />} {mergeBusy ? 'Saving merge…' : `Merge into ${targetLabel}`}
                                  </button>
                                ) : (
                                  <span className="rounded-lg bg-ink/[0.05] px-3 py-2 text-[12px] text-ink-soft"><strong>Only a partner may merge.</strong> Sign in as Maya — or change a branch above to see the approval go stale.</span>
                                )}
                                <button className="btn btn-sm" onClick={() => { setActiveReqId(null); setResolutions({}); setMyReasons({}); }}>Start a fresh request</button>
                              </div>
                              {isPartner && (
                                <label className="mt-3 flex items-start gap-2 text-[11px] leading-snug text-ink-faint">
                                  <input type="checkbox" className="mt-0.5 accent-seal" checked={mergeFail} onChange={(e) => setMergeFail(e.target.checked)} />
                                  <span><strong className="text-ink-soft">Simulate server stop at commit.</strong> All-or-nothing: either the merged revision, branch head, approval and merge record commit together, or the previous intact state remains. Retry after restart is safe.</span>
                                </label>
                              )}
                            </>
                          );
                        }
                        // ---- Preview ready / needs approval ----
                        const pp = latestPreview && previewIsCurrent ? latestPreview : null;
                        return (
                          <>
                            <div className="mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-cobalt">{pp ? 'Preview generated · awaiting partner approval' : 'No preview generated yet'}</div>
                            <h3 className="display mt-2 text-[26px] leading-tight">{pp ? 'Lock the combined text.' : 'Prepare the merge preview.'}</h3>
                            <p className="mt-1.5 max-w-[400px] text-[12.5px] leading-relaxed text-ink-soft">
                              {pp ? <>Preview <span className="mono text-[11px]">{pp.id}</span> combines {targetLabel} r{pp.oursRev} + {sourceLabel} r{pp.theirsRev} from base r{pp.baseRev}. {isPartner ? 'Approving binds your name to these exact revisions and the combined hash.' : 'Ask Maya (partner) to sign in and approve — editors can prepare and resolve, but cannot approve.'}</> : live.conflicts.length > 0 ? 'Resolve every conflict with a recorded reason, then generate a preview to lock the combined text and hash.' : 'No clashes found. Generate a preview to lock the combined text and hash for partner approval.'}
                            </p>
                            {pp && (
                              <div className="mt-4 rounded-xl border border-line bg-paper p-3.5">
                                <div className="grid grid-cols-[112px_1fr] gap-y-1.5 text-[12px]">
                                  <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-ink-faint">BASE</span><span className="mono text-[11px]">r{pp.baseRev} · shared starting version</span>
                                  <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-ink-faint">OURS</span><span className="mono text-[11px]">{targetLabel} · r{pp.oursRev}</span>
                                  <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-ink-faint">THEIRS</span><span className="mono text-[11px]">{sourceLabel} · r{pp.theirsRev}</span>
                                  <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-ink-faint">COMBINED</span><span className="mono text-[11px]">hash {pp.combinedHash}</span>
                                  <span className="mono text-[8.5px] uppercase tracking-[0.08em] text-ink-faint">DECISIONS</span><span className="text-[11.5px]">{pp.resolutions.length ? pp.resolutions.map((rr) => `${rr.choice} — ${rr.reason}`).join(' · ') : 'No conflicts to resolve'}</span>
                                </div>
                              </div>
                            )}
                            <div className="mt-4 flex flex-wrap items-center gap-2">
                              {canEdit && !pp && (
                                <button className="btn btn-primary" onClick={generatePreview} disabled={!canGenerate}>
                                  {busyAction === 'preview' ? <Icon.Spinner size={14} /> : <Icon.Merge size={14} />} Generate merge preview
                                </button>
                              )}
                              {isPartner && pp && (
                                <button className="btn btn-primary" onClick={() => approve(pp)} disabled={!!busyAction}><Icon.Shield size={14} /> Approve exact preview as Maya</button>
                              )}
                              {!isPartner && pp && <span className="rounded-md bg-ochre/15 px-2.5 py-1.5 text-[11.5px] font-medium text-[#d7d7d7]">Partner approval required — sign in as Maya to approve and merge</span>}
                            </div>
                            {unresolvedConflicts.length > 0 && (
                              <p className="mt-2 text-[11.5px] font-medium text-seal">{unresolvedConflicts.length} clash{unresolvedConflicts.length > 1 ? 'es' : ''} still need a chosen wording and a recorded reason before a preview can be generated.</p>
                            )}
                          </>
                        );
                      })()}

                      {/* Decision trail list for all conflicts when resolved */}
                      {live.conflicts.length > 1 && (
                        <div className="mt-5 border-t border-line pt-3">
                          <div className="mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-faint">All clashes in this merge</div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {live.conflicts.map((c, i) => {
                              const okRes = !!(resolutions[c.id]?.choice && (resolutions[c.id]?.reason || '').trim());
                              return (
                                <span key={c.id} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium ${okRes ? 'border-moss/35 bg-moss/10 text-[#d0d0d0]' : 'border-seal/35 bg-seal/[0.06] text-seal'}`}>
                                  {String(i + 1).padStart(2, '0')} {c.clauseLabel} · {okRes ? resolutions[c.id].choice : 'open'}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right mini-column: Resolve path */}
                    <div className="min-w-0">
                      <ResolvePath
                        steps={[
                          { n: '02', text: 'Conflict resolved by lawyer', state: live.conflicts.length === 0 ? 'done' : stepResolve, sub: live.conflicts.length ? `${live.conflicts.filter((c) => resolutions[c.id]?.choice && (resolutions[c.id]?.reason || '').trim()).length} of ${live.conflicts.length} decided` : undefined },
                          { n: '03', text: 'Fresh preview generated', state: stepPreview, sub: latestPreview && previewIsCurrent ? `hash ${latestPreview.combinedHash}` : undefined },
                          { n: '04', text: 'Maya approves exact hash', state: stepApprove, sub: activeApprovalForPreview ? `approved ${new Date(activeApprovalForPreview.approvedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })}` : undefined },
                          { n: '05', text: 'Atomic merge into main', state: stepMerge },
                        ]}
                        note={
                          mergedApprovalForPreview
                            ? `MERGED · r${mergedRecord?.mergedRev ?? '?'} · hash ${mergedApprovalForPreview.combinedHash}`
                            : staleApprovalForPreview
                              ? `PRIOR APPROVAL · STALE\nhash ${staleApprovalForPreview.combinedHash} · retained in history`
                              : activeApprovalForPreview
                                ? `APPROVED · hash ${activeApprovalForPreview.combinedHash}\nsealed to both branch heads`
                                : approvals.filter((a) => a.status === 'stale').length > 0
                                  ? 'EARLIER APPROVALS STAY IN HISTORY'
                                  : 'NOTHING IS MERGED YET'
                        }
                        noteTone={mergedApprovalForPreview || activeApprovalForPreview ? 'moss' : staleApprovalForPreview ? 'seal' : 'stale'}
                      />
                    </div>
                  </div>
                </section>

                {/* History: approvals, merges */}
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <section className="card rounded-xl p-4">
                    <div className="flex items-center justify-between">
                      <div className="eyebrow">Approval history</div>
                      <span className="text-[11px] text-ink-faint">{approvals.length} record{approvals.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="mt-3 space-y-2">
                      {approvals.length === 0 && <div className="text-[12px] text-ink-faint">No approvals yet. {isPartner ? 'Approve an exact preview to create one.' : 'Only Maya (partner) can approve.'}</div>}
                      {approvals.map((a) => (
                        <div key={a.id} className={`rounded-lg border px-3 py-2.5 text-[12px] ${a.status === 'active' ? 'border-moss/30 bg-moss/[0.04]' : a.status === 'stale' ? 'border-seal/30 bg-seal/[0.035]' : 'border-line bg-paper/50'}`}>
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold">{USERS.find((u) => u.id === a.approvedBy)?.name} approved</span>
                            <Chip tone={a.status === 'active' ? 'moss' : a.status === 'stale' ? 'seal' : 'dark'}>{a.status === 'stale' ? 'Stale — rejected' : a.status}</Chip>
                          </div>
                          <div className="mono mt-1 text-[10.5px] text-ink-soft">ours r{a.oursRev} + theirs r{a.theirsRev} · base r{state.revisions.find((r) => r.id === a.baseRevId)?.rev ?? '?'} · {a.combinedHash}</div>
                          <div className="mt-0.5 text-[10.5px] text-ink-faint">{new Date(a.approvedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</div>
                          {a.staleReason && <div className="mt-1 text-[11px] leading-snug text-seal">{a.staleReason}</div>}
                        </div>
                      ))}
                    </div>
                  </section>
                  <section className="card rounded-xl p-4">
                    <div className="flex items-center justify-between">
                      <div className="eyebrow">Merge history</div>
                      <span className="text-[11px] text-ink-faint">{merges.length} commit{merges.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      {merges.length === 0 && <div className="text-[12px] text-ink-faint">No completed merge yet. Each merge records both parents, the shared base, approval, combined hash and actor.</div>}
                      {merges.map((m) => (
                        <div key={m.id} className="rounded-lg border border-moss/25 bg-moss/[0.035] px-3 py-2.5 text-[12px]">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-ink"><Icon.Merge size={13} className="text-moss" /> {state.branches.find((b) => b.id === m.targetBranchId)?.name} ← {state.branches.find((b) => b.id === m.sourceBranchId)?.name}</span>
                            <Chip tone="moss">r{m.mergedRev}</Chip>
                          </div>
                          <div className="mono mt-1 text-[10.5px] text-ink-soft">parents: ours r{m.parents.target.rev} + theirs r{m.parents.source.rev} · base r{m.baseRev}</div>
                          <div className="mt-0.5 text-[10.5px] text-ink-faint">by {USERS.find((u) => u.id === m.mergedBy)?.name} · {new Date(m.mergedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} · {m.combinedHash}</div>
                        </div>
                      ))}
                      {lastMerge && <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="btn btn-sm w-full"><Icon.Doc size={12} /> Open merged draft in editor</Link>}
                    </div>
                  </section>
                </div>

                {req && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-paper-soft px-4 py-2.5 text-[11.5px] text-ink-faint">
                    <span>Review request <strong className="text-ink-soft">{req.title}</strong> · state <strong className="text-ink-soft">{req.status}</strong> · Draft → In Review → (Changes Requested ↔ In Review) → Approved → Merged</span>
                    {isPartner && ['In Review', 'Changes Requested'].includes(req.status) && !activeApprovalForPreview && (
                      <button className="btn btn-sm btn-danger" onClick={() => rejectRequest(req)}><Icon.X size={12} /> Request changes on {sourceLabel}</button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {(!source || !target || !live) && (
            <section className="grid gap-5 rounded-2xl border border-line bg-paper-soft p-5 shadow-card lg:grid-cols-[minmax(0,1fr)_320px]">
              <div>
                <div className="mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-cobalt">Step 1 of 3 · Stack separate drafts</div>
                <h3 className="display mt-2 text-[26px] leading-tight">Two drafts, one shared starting point.</h3>
                <p className="mt-2 max-w-[560px] text-[13px] leading-relaxed text-ink-soft">
                  Merge Studio compares the saved text of two branches against the version they both started from. Nothing in <span className="mono">{targetLabel}</span> changes until a partner approves an exact preview and merges it.
                </p>
                <ol className="mt-4 grid gap-2.5 sm:grid-cols-3">
                  {[
                    ['01', 'Branch from the saved draft', `Open the editor on ${targetLabel || 'main'} and press “Branch from r${oursHead?.rev ?? 1}”.`],
                    ['02', 'Edit differently on each branch', 'Change a clause on the new branch; change the same or another clause on main.'],
                    ['03', 'Stack, resolve, approve, merge', 'Come back here, pick the two branches and compare the layers.'],
                  ].map(([n, t, d]) => (
                    <li key={n} className="rounded-xl border border-line bg-paper p-3">
                      <div className="mono text-[9px] font-semibold text-cobalt">{n}</div>
                      <div className="mt-1 text-[12.5px] font-semibold leading-snug">{t}</div>
                      <div className="mt-1 text-[11.5px] leading-snug text-ink-faint">{d}</div>
                    </li>
                  ))}
                </ol>
                <Link href={`/matter/${matterId}/editor?doc=${docId}`} className="btn btn-primary mt-4"><Icon.Branch size={14} /> Open editor to create a branch</Link>
              </div>
              <div className="relative h-[220px] overflow-hidden rounded-[14px] bg-[#131313]">
                <div className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.07) 0.7px, transparent 0.8px)', backgroundSize: '7px 7px' }} />
                {[
                  { t: 'Starting draft', s: `shared base · r${oursHead?.rev ?? 1}`, c: '#999999', x: 24, y: 66, r: -3 },
                  { t: `${targetLabel} · current`, s: `target branch · r${oursHead?.rev ?? 1}`, c: '#c2c2c2', x: 128, y: 44, r: -0.5 },
                  { t: 'Second branch', s: 'create in editor', c: '#a4a4a4', x: 236, y: 62, r: 3, dashed: true },
                ].map((c) => (
                  <div key={c.t} className={`absolute h-[130px] w-[180px] rounded-[9px] px-3 py-2.5 ${c.dashed ? 'border-2 border-dashed' : 'border border-line-strong shadow-[0_16px_26px_-18px_rgba(0, 0, 0, 0.7)]'}`} style={{ left: c.x, top: c.y, background: '#1b1b1b', transform: `rotate(${c.r}deg)`, borderTop: `3px solid ${c.c}`, borderColor: c.dashed ? c.c : undefined }}>
                    <div className="mono text-[8px] uppercase tracking-[0.1em] text-ink-faint">{c.s}</div>
                    <div className="display mt-1 text-[17px] leading-tight">{c.t}</div>
                    <div className="mt-3 space-y-1">
                      <div className="h-1.5 w-4/5 rounded-full bg-ink/10" />
                      <div className="h-1.5 w-3/5 rounded-full bg-ink/10" />
                      <div className="h-1.5 w-2/3 rounded-full bg-ink/10" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* New request modal */}
      {newReqOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm" onClick={() => setNewReqOpen(false)}>
          <div className="card w-full max-w-md rounded-xl p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Request review">
            <div className="flex items-start justify-between">
              <div>
                <div className="eyebrow">Review request</div>
                <h3 className="display mt-1 text-[23px]">{sourceName} → {targetName}</h3>
              </div>
              <button className="rounded p-1 text-ink-faint hover:bg-ink/5" onClick={() => setNewReqOpen(false)} aria-label="Close"><Icon.X size={15} /></button>
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">This asks a partner to review merging <strong>{sourceName} r{theirsHead?.rev}</strong> into <strong>{targetName} r{oursHead?.rev}</strong>. Both drafts stay untouched until an approved merge is committed.</p>
            <label htmlFor="rr-title" className="mb-1 mt-4 block text-[11.5px] font-semibold text-ink-soft">Title</label>
            <input id="rr-title" className="input" value={reqTitle} onChange={(e) => setReqTitle(e.target.value)} />
            <label htmlFor="rr-desc" className="mb-1 mt-3 block text-[11.5px] font-semibold text-ink-soft">Note for the reviewer</label>
            <textarea id="rr-desc" className="input min-h-[70px]" rows={3} value={reqDesc} onChange={(e) => setReqDesc(e.target.value)} />
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn" onClick={() => setNewReqOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={openRequest}><Icon.Send size={13} /> Send review request</button>
            </div>
          </div>
        </div>
      )}
    </MatterShell>
  );
}

function resolveCombinedForRow(row: MergeRow, previewBlocks: Block[] | null, resolutions: Record<string, Res>, live: { mergedBlocks: Block[]; conflicts: MergeConflict[] }, conflict?: MergeConflict): Block[] | null {
  if (previewBlocks) return previewBlocks.filter((b) => b.id === row.blockId);
  if (conflict) {
    const r = resolutions[conflict.id];
    if (!r) return null;
    return applyResolutions(live.mergedBlocks, live.conflicts, resolutions).filter((b) => b.id === row.blockId);
  }
  return applyResolutions(live.mergedBlocks, live.conflicts, {}).filter((b) => b.id === row.blockId);
}

function ConflictCell({ conflict, res, custom, reason, savedReason, canEdit, onChoice, onCustom, onReason, onReset }: { conflict: MergeConflict; res?: Res; custom: string; reason: string; savedReason?: string; canEdit: boolean; onChoice: (c: 'ours' | 'theirs' | 'both' | 'custom') => void; onCustom: (v: string) => void; onReason: (v: string) => void; onReset: () => void }) {
  const oursText = conflict.ours ? blockText(conflict.ours) : '(deleted in target)';
  const theirsText = conflict.theirs ? blockText(conflict.theirs) : '(deleted in source)';
  const baseText = conflict.base ? blockText(conflict.base) : '(not in base)';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone="seal">Conflict</Chip>
        <span className="text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">{conflict.kind === 'delete-vs-edit' ? 'delete vs edit' : 'same clause, different wording'}</span>
      </div>
      <div className="text-[11px] leading-snug text-ink-faint">Start: <span className="text-ink-soft">{baseText}</span></div>
      {!res && (
        <div className="space-y-1">
          <div className="rounded border border-cobalt/30 bg-cobalt/[0.06] px-2 py-1.5 text-[11.5px] leading-snug"><strong className="text-cobalt-deep">Target ({conflict.ours ? 'r…' : 'deleted'}):</strong> {oursText}</div>
          <div className="rounded border border-moss/30 bg-moss/[0.07] px-2 py-1.5 text-[11.5px] leading-snug"><strong className="text-moss">Source:</strong> {theirsText}</div>
          <div className="rounded border border-dashed border-ink/20 px-2 py-1.5 text-[11px] italic text-ink-faint">Both proposals kept. Choose one, keep both, or write a combined wording — a reason is required.</div>
        </div>
      )}
      {res && (
        <div className="rounded border border-ink/15 bg-white/[0.08] px-2 py-1.5 text-[11.5px] leading-snug">
          <strong>Chosen:</strong> {res.choice === 'ours' ? oursText : res.choice === 'theirs' ? theirsText : res.choice === 'both' ? `${oursText}  ·  ${theirsText}` : res.custom || custom}
        </div>
      )}
      {canEdit ? (
        <>
          <div className="flex flex-wrap gap-1">
            {([
              ['ours', conflict.kind === 'delete-vs-edit' ? 'Keep target' : 'Keep target'],
              ['theirs', 'Keep source'],
              ['both', 'Keep both'],
              ['custom', 'Write combined'],
            ] as const).map(([c, label]) => (
              <button key={c} onClick={() => onChoice(c)} className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${res?.choice === c ? 'border-cobalt bg-cobalt text-white' : 'border-ink/15 bg-paper-soft text-ink-soft hover:border-ink/35'}`}>{label}</button>
            ))}
          </div>
          {res?.choice === 'custom' && (
            <textarea className="input !text-[12px]" rows={2} value={custom} onChange={(e) => onCustom(e.target.value)} aria-label={`Combined wording for ${conflict.clauseLabel}`} placeholder="Write the agreed wording…" />
          )}
          <input
            className={`input !h-8 !text-[12px] ${res && !(reason || savedReason || '').trim() ? '!border-seal' : ''}`}
            placeholder="Reason for this choice (required)"
            value={reason || (res ? savedReason || '' : '')}
            onChange={(e) => onReason(e.target.value)}
            aria-label={`Reason for resolving ${conflict.clauseLabel}`}
          />
          {res && (reason || savedReason) && <button className="text-[10.5px] text-ink-faint underline hover:text-ink" onClick={onReset}>Reset this choice</button>}
        </>
      ) : (
        <div className="text-[11px] text-ink-faint">Only a partner or editor can resolve conflicts. Invited reviewers see both texts and may comment.</div>
      )}
    </div>
  );
}
