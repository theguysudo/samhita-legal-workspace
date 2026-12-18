// Mobile offline outbox. One queued edit per branch, kept in localStorage so a
// phone that loses signal can finish writing and flush on reconnect.
// ponytail: localStorage only (same as desktop); IndexedDB when an edit outgrows ~5MB.
import { Block, blockText } from './demo';

export type OutboxEntry = {
  id: string;
  matterId: string;
  docId: string;
  branchId: string;
  baseRevId: string;
  baseBlocks: Block[];
  blocks: Block[];
  note: string;
  at: number;
};

const KEY = 'samhita_mobile_outbox_v1';
export const OUTBOX_EVENT = 'samhita:mobile-outbox';

export function readOutbox(): OutboxEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as OutboxEntry[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOutbox(list: OutboxEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {
    /* quota */
  }
  window.dispatchEvent(new Event(OUTBOX_EVENT));
}

export function queueEdit(entry: OutboxEntry) {
  const rest = readOutbox().filter((e) => !(e.matterId === entry.matterId && e.docId === entry.docId && e.branchId === entry.branchId));
  writeOutbox([...rest, entry]);
}

export function removeOutboxEntry(id: string) {
  writeOutbox(readOutbox().filter((e) => e.id !== id));
}

export function outboxFor(branchId: string): OutboxEntry | undefined {
  return readOutbox().find((e) => e.branchId === branchId);
}

/** Three-way reconcile for offline edits: base = revision we branched from, server = head now, mine = phone text. */
export function reconcileOutbox(base: Block[], server: Block[], mine: Block[]) {
  const out: Block[] = [];
  const conflicts: { blockId: string; serverBlock: Block; myBlock: Block }[] = [];
  const byId = (arr: Block[]) => new Map(arr.map((b) => [b.id, b]));
  const sb = byId(server);
  const mb = byId(mine);
  const bb = byId(base);
  const ids = Array.from(new Set([...server.map((b) => b.id), ...mine.map((b) => b.id)]));
  for (const id of ids) {
    const s = sb.get(id);
    const m = mb.get(id);
    const b = bb.get(id);
    const sig = (x?: Block) => (x ? blockText(x) + '|' + x.type : null);
    const sTxt = sig(s);
    const mTxt = sig(m);
    const bTxt = sig(b);
    if (sTxt === mTxt) { if (s) out.push(s); continue; }
    if (mTxt === bTxt) { if (s) out.push(s); continue; }
    if (sTxt === bTxt) { if (m) out.push(m); continue; }
    if (m && s) { conflicts.push({ blockId: id, serverBlock: s, myBlock: m }); out.push(m); }
    else if (m) out.push(m);
    else if (s) out.push(s);
  }
  return { blocks: out, conflicts };
}
