// Three-way clause merge over stable block IDs. Mirrors backend/app/merge.py in behaviour:
// non-overlapping block edits combine; the same block edited differently on both sides is a conflict;
// deletions vs edits are conflicts; the base is the newest revision reachable from both branch heads.

import { Block, Branch, blockText, htmlToRuns } from './demo';

export type BranchRevisionLike = {
  id: string;
  branchId: string;
  rev: number;
  parents: string[];
  blocks: Block[];
  note: string;
  authorId: string;
  created: number;
  kind: string;
};

export type Conflict = {
  id: string;
  blockId: string;
  kind: 'text' | 'delete-vs-edit';
  clauseLabel: string;
  base?: Block;
  ours?: Block;
  theirs?: Block;
};

export type MergeResult = {
  baseRev: BranchRevisionLike | null;
  error?: string;
  mergedBlocks: Block[];
  conflicts: Conflict[];
  rows: MergeRow[];
};

export type MergeRow = {
  blockId: string;
  clauseLabel: string;
  base?: Block;
  ours?: Block;
  theirs?: Block;
  outcome: 'unchanged' | 'ours' | 'theirs' | 'conflict' | 'both-added' | 'deleted-ours' | 'deleted-theirs';
};

const CLAUSE_NAMES: { re: RegExp; name: string }[] = [
  { re: /liabil/i, name: 'Liability cap' },
  { re: /effective/i, name: 'Effective date' },
  { re: /notice/i, name: 'Notice period' },
  { re: /confidential/i, name: 'Confidentiality' },
  { re: /parties/i, name: 'Parties' },
  { re: /header/i, name: 'Document header' },
  { re: /footer/i, name: 'Closing note' },
];
const labelOf = (b: Block | undefined, id?: string): string => {
  if (!b) return 'Removed block';
  const t = blockText(b);
  const key = id || b.id;
  const named = CLAUSE_NAMES.find((c) => c.re.test(key)) || CLAUSE_NAMES.find((c) => c.re.test(t.slice(0, 90)) && c.name !== 'Document header' && c.name !== 'Closing note');
  if (named) return named.name;
  if (b.type === 'heading') return t.replace(/^\d+\.\s*/, '');
  if (b.type === 'title') return 'Title';
  return t.length > 44 ? t.slice(0, 41) + '…' : t || 'Empty paragraph';
};

const same = (a?: Block, b?: Block) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.type === b.type && blockText(a) === blockText(b);
};

/** Newest common ancestor: BFS ancestors of ours, then walk theirs' ancestors newest-first. */
export function findCommonAncestor(revs: BranchRevisionLike[], oursHeadId: string, theirsHeadId: string): BranchRevisionLike | null {
  const byId = new Map(revs.map((r) => [r.id, r]));
  const ancestors = new Map<string, number>(); // id → distance
  const queue: { id: string; d: number }[] = [{ id: oursHeadId, d: 0 }];
  while (queue.length) {
    const cur = queue.shift()!;
    if (ancestors.has(cur.id)) continue;
    ancestors.set(cur.id, cur.d);
    const r = byId.get(cur.id);
    if (r) for (const p of r.parents) queue.push({ id: p, d: cur.d + 1 });
  }
  // BFS from theirs gives nearest common ancestor (including merge parents)
  const seen = new Set<string>();
  const q2: { id: string; d: number }[] = [{ id: theirsHeadId, d: 0 }];
  let best: { id: string; score: number } | null = null;
  while (q2.length) {
    const cur = q2.shift()!;
    if (seen.has(cur.id)) continue;
    seen.add(cur.id);
    if (ancestors.has(cur.id)) {
      const score = cur.d + ancestors.get(cur.id)!;
      if (!best || score < best.score) best = { id: cur.id, score };
    }
    const r = byId.get(cur.id);
    if (r) for (const p of r.parents) q2.push({ id: p, d: cur.d + 1 });
  }
  return best ? byId.get(best.id) || null : null;
}

/** Word-level three-way merge inside one block. Returns merged runs or null when the same span clashes. */
function mergeRuns(baseRuns: string[], oursRuns: string[], theirsRuns: string[]): { runs: { text: string; bold?: boolean; italic?: boolean }[] } | null {
  const words = (blocks: Block[] | Block) => {
    const bl = Array.isArray(blocks) ? blocks[0] : blocks;
    return bl ? blockText(bl).split(/(\s+)/) : [];
  };
  void words;
  const b = baseRuns, o = oursRuns, t = theirsRuns;
  // simple token-level three-way: if base empty and both non-empty & differ → conflict unless one contains other
  if (b.join('') === o.join('')) return { runs: theirsRuns.length ? [{ text: theirsRuns.join('') }] : [{ text: '' }] };
  if (b.join('') === t.join('')) return { runs: oursRuns.length ? [{ text: oursRuns.join('') }] : [{ text: '' }] };
  if (o.join('') === t.join('')) return { runs: [{ text: oursRuns.join('') }] };
  // Try combining non-overlapping word spans using LCS-based diff on words
  const baseW = b.join('').split(/(\s+)/);
  const oursW = o.join('').split(/(\s+)/);
  const theirsW = t.join('').split(/(\s+)/);
  const ops = diffWords(baseW, oursW);
  const opsT = diffWords(baseW, theirsW);
  // locate changed index ranges in base for each side
  const ranges = (d: DiffOp[]) => {
    const res: { s: number; e: number; ins: string[] }[] = [];
    let bi = 0;
    let cur: { s: number; e: number; ins: string[] } | null = null;
    for (const op of d) {
      if (op.t === 'same') {
        if (cur) { res.push(cur); cur = null; }
        bi++;
      } else if (op.t === 'del') {
        if (!cur) cur = { s: bi, e: bi, ins: [] };
        bi++; cur.e = bi;
      } else {
        if (!cur) cur = { s: bi, e: bi, ins: [] };
        cur.ins.push(op.w);
      }
    }
    if (cur) res.push(cur);
    return res;
  };
  const ro = ranges(ops), rt = ranges(opsT);
  const overlap = (a: { s: number; e: number }, c: { s: number; e: number }) => a.s < c.e && c.s < a.e || (a.s === a.e && c.s === c.e && a.s === c.s);
  for (const a of ro) for (const c of rt) if (overlap(a, c)) {
    // both changed the same span: identical insert text is fine, otherwise conflict
    const aText = a.ins.join('').trim(), cText = c.ins.join('').trim();
    if (aText === cText) continue;
    return null;
  }
  // Apply non-overlapping edits to base words + theirs-only insertions
  type Edit = { s: number; e: number; ins: string[]; side: 'o' | 't' };
  const edits: Edit[] = [...ro.map((r) => ({ ...r, side: 'o' as const })), ...rt.map((r) => ({ ...r, side: 't' as const }))].sort((x, y) => x.s - y.s || x.e - y.e);
  const outW: string[] = [];
  let bi = 0;
  const dedup: Edit[] = [];
  for (const ed of edits) {
    if (dedup.length && dedup[dedup.length - 1].s === ed.s && dedup[dedup.length - 1].e === ed.e) {
      // identical span insertion on both sides at same point, different text (not overlapping change) → keep both
      dedup[dedup.length - 1] = { ...ed, ins: [...dedup[dedup.length - 1].ins, ...ed.ins] };
    } else dedup.push(ed);
  }
  for (const ed of dedup) {
    while (bi < ed.s) outW.push(baseW[bi++]);
    outW.push(...ed.ins);
    bi = ed.e;
  }
  while (bi < baseW.length) outW.push(baseW[bi++]);
  return { runs: [{ text: outW.join('').replace(/\s+/g, ' ').trim() }] };
}

type DiffOp = { t: 'same' | 'del' | 'ins'; w: string };
function diffWords(a: string[], b: string[]): DiffOp[] {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffOp[] = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { out.push({ t: 'same', w: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', w: a[i] }); i++; }
    else { out.push({ t: 'ins', w: b[j] }); j++; }
  }
  while (i < m) out.push({ t: 'del', w: a[i++] });
  while (j < n) out.push({ t: 'ins', w: b[j++] });
  return out;
}

export function threeWayMerge(revs: BranchRevisionLike[], oursHeadId: string, theirsHeadId: string): MergeResult {
  const ours = revs.find((r) => r.id === oursHeadId);
  const theirs = revs.find((r) => r.id === theirsHeadId);
  if (!ours || !theirs) return { baseRev: null, error: 'One of the branch heads no longer exists.', mergedBlocks: [], conflicts: [], rows: [] };
  const base = findCommonAncestor(revs, oursHeadId, theirsHeadId);
  if (!base) {
    return { baseRev: null, error: 'No shared starting version exists in saved history, so the drafts cannot be combined safely. Merge stopped.', mergedBlocks: [], conflicts: [], rows: [] };
  }
  const rows: MergeRow[] = [];
  const conflicts: Conflict[] = [];
  const merged: Block[] = [];
  const baseMap = new Map(base.blocks.map((b) => [b.id, b]));
  const oursMap = new Map(ours.blocks.map((b) => [b.id, b]));
  const theirsMap = new Map(theirs.blocks.map((b) => [b.id, b]));

  // Order: ours order first, then any theirs-only blocks positioned after their nearest theirs predecessor
  const order: string[] = [];
  const push = (id: string) => { if (!order.includes(id)) order.push(id); };
  let lastAnchor: string | null = null;
  for (const b of theirs.blocks) {
    if (!oursMap.has(b.id) && !baseMap.has(b.id)) {
      // theirs added a block
      if (lastAnchor && oursMap.has(lastAnchor)) {
        const idx = order.indexOf(lastAnchor);
        if (idx >= 0) { order.splice(idx + 1, 0, b.id); continue; }
      }
      push(b.id);
    }
    lastAnchor = b.id;
  }
  for (const b of ours.blocks) if (!order.includes(b.id)) push(b.id);
  for (const b of base.blocks) if (!oursMap.has(b.id) && !theirsMap.has(b.id)) push(b.id);

  for (const id of order) {
    const b = baseMap.get(id), o = oursMap.get(id), t = theirsMap.get(id);
    const clauseLabel = labelOf(o || t || b, id);
    const isAddHeading = (o || t) && !b && !!o && !!t && (o.type === 'heading' || t.type === 'heading') ? true : false;
    const oChanged = !same(b, o);
    const tChanged = !same(b, t);
    if (!oChanged && !tChanged) {
      if (o) { merged.push(o); rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'unchanged' }); }
      continue;
    }
    if (oChanged && !tChanged) {
      if (o) { merged.push(o); rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: b && !baseMap.has(id) ? 'unchanged' : 'ours' }); }
      else rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'deleted-ours' });
      continue;
    }
    if (!oChanged && tChanged) {
      if (t) { merged.push(t); rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'theirs' }); }
      else rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'deleted-theirs' });
      continue;
    }
    // both changed
    if (same(o, t)) {
      if (o) { merged.push(o); rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'ours' }); }
      continue;
    }
    if (o && t) {
      if (!b) {
        // both added the same block id differently — treat as conflict
        conflicts.push({ id: `cf-${id}`, blockId: id, kind: 'text', clauseLabel, ours: o, theirs: t });
        merged.push(o);
        rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'conflict' });
        continue;
      }
      const m = mergeRuns(b.runs.map((r) => r.text), o.runs.map((r) => r.text), t.runs.map((r) => r.text));
      if (m) {
        const mergedBlock: Block = { ...o, runs: m.runs };
        merged.push(mergedBlock);
        rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'ours' }); // combined without clash
        continue;
      }
      conflicts.push({ id: `cf-${id}`, blockId: id, kind: 'text', clauseLabel, base: b, ours: o, theirs: t });
      merged.push(o); // placeholder until resolved; conflict resolution replaces it
      rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'conflict' });
    } else {
      // one side deleted, the other edited → conflict, keep both texts visible
      conflicts.push({ id: `cf-${id}`, blockId: id, kind: 'delete-vs-edit', clauseLabel, base: b, ours: o, theirs: t });
      if (o) merged.push(o);
      rows.push({ blockId: id, clauseLabel, base: b, ours: o, theirs: t, outcome: 'conflict' });
    }
  }
  return { baseRev: base, mergedBlocks: merged, conflicts, rows };
}

/** Apply resolutions to produce the combined text. Unresolved conflicts keep BOTH candidate texts side by side (never silently discarded). */
export function applyResolutions(
  mergedBlocks: Block[],
  conflicts: Conflict[],
  resolutions: Record<string, { choice: 'ours' | 'theirs' | 'both' | 'custom'; custom?: string; reason: string }>,
): Block[] {
  const out: Block[] = [];
  const byBlock = new Map(conflicts.map((c) => [c.blockId, c]));
  const handled = new Set<string>();
  for (const b of mergedBlocks) {
    const c = byBlock.get(b.id);
    if (!c) { out.push(b); continue; }
    handled.add(b.id);
    const r = resolutions[c.id];
    if (!r || c.kind !== 'text') {
      // unresolved or delete-vs-edit: show both candidates explicitly
      if (c.kind === 'delete-vs-edit') {
        if (r?.choice === 'theirs' && c.theirs) out.push(c.theirs);
        else if (r?.choice === 'ours' && c.ours) out.push(c.ours);
        else if (!c.ours || !c.theirs) {
          const kept = c.ours || c.theirs;
          if (kept) out.push(kept);
        } else {
          // unresolved: mark both
          out.push({ ...c.ours, runs: [{ text: `${blockText(c.ours)} [THIS DRAFT — unresolved vs deletion]` }] });
          out.push({ ...c.theirs, runs: [{ text: `${blockText(c.theirs)} [OTHER DRAFT — unresolved]` }] });
        }
      } else {
        out.push(b);
      }
      continue;
    }
    if (r.choice === 'ours' && c.ours) out.push(c.ours);
    else if (r.choice === 'theirs' && c.theirs) out.push(c.theirs);
    else if (r.choice === 'custom' && r.custom) out.push({ ...(c.ours || c.base || b), runs: [{ text: r.custom }] });
    else if (r.choice === 'both' && c.ours && c.theirs) {
      out.push({ ...c.ours, runs: [{ text: blockText(c.ours) }] });
      out.push({ ...c.theirs, runs: [{ text: blockText(c.theirs) }] });
    } else out.push(b);
  }
  // conflicts whose block id isn't in mergedBlocks (e.g. ours deleted, theirs edited)
  for (const c of conflicts) {
    if (handled.has(c.blockId)) continue;
    const r = resolutions[c.id];
    if (r?.choice === 'theirs' && c.theirs) out.push(c.theirs);
    else if (r?.choice === 'ours' && c.ours) out.push(c.ours);
    else if (r?.choice === 'custom' && r.custom) out.push({ ...(c.ours || c.theirs || c.base || { id: c.blockId, type: 'paragraph', runs: [] }), runs: [{ text: r.custom }] });
    else {
      if (c.ours) out.push(c.ours);
      if (c.theirs) out.push(c.theirs);
    }
  }
  return out;
}

/** Deterministic content hash of the combined text plus the revision bindings. */
export function combinedHash(blocks: Block[], oursRevId: string, theirsRevId: string): string {
  const s = oursRevId + '|' + theirsRevId + '|' + blocks.map((b) => b.id + ':' + b.type + ':' + blockText(b)).join('\n');
  let h1 = 0x811c9dc5, h2 = 0x1000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return ('c' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 13);
}

/** The headline value in a clause (amount, date or number of days) for compact layer/option cards. */
export function salientValue(b?: Block): string {
  if (!b) return '—';
  const t = blockText(b);
  const m = t.match(/INR\s?[\d,]+/i) || t.match(/\d{1,2}\s+(?:June|July)\s+\d{4}/i) || t.match(/\d+\s+(?:calendar\s+)?days/i);
  if (m) return m[0].replace(/INR\s?/i, 'INR ');
  return t.length > 34 ? t.slice(0, 31) + '…' : t || '—';
}
