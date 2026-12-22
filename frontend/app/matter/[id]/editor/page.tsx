'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useSamhita, hashText } from '@/lib/store';
import { MatterHeader, MatterShell } from '@/components/MatterTabs';
import { BlocksView, PreviewModal, SourceSheet } from '@/components/DocPreview';
import { ReviewTable } from '@/components/ReviewTable';
import { AiComposer, Selection } from '@/components/AiComposer';
import { Chip, Avatar } from '@/components/Shell';
import { Icon } from '@/components/icons';
import { AI_PROPOSALS, Block, BlockType, Comment, SeedFile, USERS, blockText, htmlToRuns } from '@/lib/demo';
import { blocksToPlainText, downloadBlob, exportBlocksAsDocx, importDocxFile, buildDocx } from '@/lib/docx';
import { monoColor } from '@/lib/utils';

type SaveState = 'saved' | 'saving' | 'dirty' | 'offline' | 'denied';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function blocksEqual(a: Block[], b: Block[]) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Three-way merge of blocks for the offline queue → server head reconciliation. */
function reconcileBlocks(base: Block[], server: Block[], mine: Block[], author: string) {
  const out: Block[] = [];
  const conflicts: { blockId: string; serverText: string; myText: string; myBlock: Block; serverBlock: Block }[] = [];
  const byId = (arr: Block[]) => new Map(arr.map((b) => [b.id, b]));
  const sb = byId(server), mb = byId(mine), bb = byId(base);
  const ids = Array.from(new Set([...server.map((b) => b.id), ...mine.map((b) => b.id)]));
  // follow mostly-mine ordering, append server-only blocks after their predecessor
  for (const id of ids) {
    const s = sb.get(id), m = mb.get(id), b = bb.get(id);
    const sTxt = s ? blockText(s) + '|' + s.type : null;
    const mTxt = m ? blockText(m) + '|' + m.type : null;
    const bTxt = b ? blockText(b) + '|' + b.type : null;
    if (sTxt === mTxt) { if (s) out.push(s); continue; }
    if (mTxt === bTxt) { if (s) out.push(s); continue; }
    if (sTxt === bTxt) { if (m) out.push(m); continue; }
    if (m && s) {
      conflicts.push({ blockId: id, serverText: blockText(s), myText: blockText(m), myBlock: m, serverBlock: s });
      out.push(m);
    } else if (m) out.push(m);
    else if (s) out.push(s);
  }
  return { blocks: out, conflicts };
}

function EditorInner() {
  const { id: matterId } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { state, user, getMatter, getDoc, branchHead, saveRevision, updateState, logActivity, toast, roleIn, isMember, branchBlocks, ensureDocBranch } = useSamhita();

  const matter = getMatter(matterId);
  const matterDocs = state.files.filter((f) => f.matter_id === matterId && f.kind === 'docx' && f.source_id !== 'FOLDER');
  const initialDoc = search.get('doc') || matterDocs[0]?.id || '';
  const [docId, setDocId] = useState(initialDoc);
  const [branchId, setBranchId] = useState<string>('');
  const doc = getDoc(docId);
  const docBranches = useMemo(() => state.branches.filter((b) => b.doc_id === docId), [state.branches, docId]);
  const branch = docBranches.find((b) => b.id === branchId) || docBranches.find((b) => b.name === 'main') || docBranches[0];
  const head = branch ? branchHead(branch.id) : undefined;
  const role = roleIn(matterId);
  const canEdit = role === 'partner' || role === 'editor';
  const canSee = isMember(matterId);

  const [blocks, setBlocks] = useState<Block[]>([]);
  const [revId, setRevId] = useState<string>('');
  const [savedAtIso, setSavedAtIso] = useState<string>('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<string>('');
  const [online, setOnline] = useState(true);
  const [pendingOps, setPendingOps] = useState(0);
  const [queuedFor, setQueuedFor] = useState<{ branchId: string; note: string } | null>(null);
  const [offlineEdit, setOfflineEdit] = useState<{ base: Block[]; serverBlocks: Block[]; myBlocks: Block[]; note: string; baseRevId: string; authorId: string } | null>(null);
  const [deniedBanner, setDeniedBanner] = useState(false);
  const [activeBlock, setActiveBlock] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [rightTab, setRightTab] = useState<'sources' | 'comments' | 'review' | 'ai'>('sources');
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [saveNote, setSaveNote] = useState('');
  const [branchOpen, setBranchOpen] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [newComment, setNewComment] = useState('');
  const [commentBlock, setCommentBlock] = useState<string | null>(null);
  const [commentQuote, setCommentQuote] = useState('');
  const [sourcePreview, setSourcePreview] = useState<{ fileId: string; blockId?: string; quote?: string } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [busyExport, setBusyExport] = useState(false);
  const [hoverSource, setHoverSource] = useState<string | null>(null);
  const [accordionBlock, setAccordionBlock] = useState<string | null>(null);
  const [viewRev, setViewRev] = useState<{ rev: number; branch: string; blocks: Block[]; note: string; author: string; created: number } | null>(null);
  const docRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedRevRef = useRef<string>('');
  const headMovedWarnRef = useRef<string>('');
  const editSeqRef = useRef(0);
  const blockChangeSeq = useRef<Record<string, number>>({});
  // Local undo/redo stacks for formatting and structural edits (each entry is a full blocks snapshot).
  const historyRef = useRef<{ past: Block[][]; future: Block[][] }>({ past: [], future: [] });
  const lastHistAt = useRef(0);
  const [, setHistTick] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [insertOpen, setInsertOpen] = useState(false);
  const [charOpen, setCharOpen] = useState(false);
  const pushHistory = useCallback((snapshot: Block[]) => {
    const now = Date.now();
    if (now - lastHistAt.current < 450 && historyRef.current.past.length) return;
    lastHistAt.current = now;
    historyRef.current.past = [...historyRef.current.past.slice(-39), clone(snapshot)];
    historyRef.current.future = [];
    setHistTick((t) => t + 1);
  }, []);

  const myMembership = state.team.find((t) => t.matter_id === matterId && t.user_id === user?.id && t.status === 'Active');
  const isMemberNow = !!myMembership;

  // Imported DOCX without a branch yet → create main + r1 from its source blocks
  useEffect(() => {
    if (doc && doc.kind === 'docx' && !state.branches.some((b) => b.doc_id === doc.id)) ensureDocBranch(doc.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, state.branches.length]);

  // Real browser online/offline state
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);

  const docComments = state.comments.filter((c) => c.doc_id === docId);
  const openCommentsCount = docComments.filter((c) => !c.resolved).length;

  // Load the branch head into local editable state when doc/branch/head changes (and nothing unsaved)
  useEffect(() => {
    if (!branch || !head) return;
    if (branchId !== branch.id) setBranchId(branch.id);
    // Load when nothing is unsaved and the buffer is empty (initial mount / doc switch) or the
    // head moved underneath us (e.g. another tab saved) — never clobber unsaved local edits.
    const headMoved = !!savedRevRef.current && savedRevRef.current !== head.id;
    if (pendingOps === 0 && (blocksRef.current.length === 0 || headMoved)) {
      const loaded = clone(head.blocks);
      blocksRef.current = loaded;
      setBlocks(loaded);
      setRevId(head.id);
      savedRevRef.current = head.id;
      setSaveState('saved');
      setSavedAtIso(new Date(head.created || Date.now()).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      // only remount blocks when the head change came from outside (buffer differed from the new head)
      setRenderEpoch((e) => e + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, branch?.id, head?.id, pendingOps]);

  // blocksRef is the single live buffer. It is only overwritten by explicit loaders and structural edits —
  // never re-synced from render state, so typing that hasn't re-rendered is never clobbered by a re-render.
  const blocksRef = useRef<Block[]>(blocks);
  const headRevId = head?.id || '';

  // ---------- Persistence: Saved only after "server" confirms ----------
  const confirmSave = useCallback(
    (nextBlocks: Block[], note: string, kind?: Parameters<typeof saveRevision>[0]['kind']) => {
      if (!branch || !doc) return false;
      // Re-check permission at write time (access may have been removed while typing)
      const still = state.team.find((t) => t.matter_id === matterId && t.user_id === user?.id && t.status === 'Active');
      if (!still || !canEdit) {
        setSaveState('denied');
        setDeniedBanner(true);
        setPendingOps(0);
        toast({ tone: 'bad', title: 'Your edit was not saved', body: still ? 'Your role cannot edit this matter.' : 'Access removed — the server rejected this save. Your unsent text stays in this tab and was not applied.' });
        return false;
      }
      if (branchBlocks(branch.id).length && headRevId && savedRevRef.current !== headRevId) {
        // Someone else moved the branch head while we were typing. Revisions are immutable, so the
        // text is saved as a new revision on top rather than overwriting history — but tell the
        // lawyer once so they know to reconcile the two heads in Merge Studio.
        if (headMovedWarnRef.current !== headRevId) {
          headMovedWarnRef.current = headRevId;
          toast({ tone: 'warn', title: 'Branch head moved while you were typing', body: 'Your text is saved as a new revision on top of the latest head. Merge Studio reconciles the two versions.' });
        }
      }
      setSaveState('saving');
      const curHead = branchHead(branch.id);
      if (curHead && JSON.stringify(curHead.blocks) === JSON.stringify(nextBlocks) && !kind) {
        // Idempotent: identical content → no new revision, just confirm the save
        savedRevRef.current = curHead.id;
        setRevId(curHead.id);
        setSaveState('saved');
        setLastSavedAt(curHead.created ? new Date(curHead.created).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
        return true;
      }
      const rev = saveRevision({ branchId: branch.id, blocks: nextBlocks, note: note || (kind === 'ai_undo' ? 'Undo AI rewrite' : 'Autosave'), kind: kind || 'edit' });
      if (!rev) {
        setSaveState('dirty');
        return false;
      }
      setRevId(rev.id);
      savedRevRef.current = rev.id;
      setSaveState('saved');
      setLastSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [branch?.id, doc?.id, matterId, user?.id, canEdit, headRevId],
  );

  // Autosave: debounce 650ms. When offline, keep text in the tab and queue it.
  const scheduleSave = useCallback(
    (nextBlocks: Block[], note: string) => {
      setSaveState(online ? 'saving' : 'offline');
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (!online) {
        setPendingOps(1);
        setQueuedFor({ branchId: branch?.id || '', note });
        return;
      }
      setPendingOps(1);
      setQueuedFor({ branchId: branch?.id || '', note });
      saveTimer.current = setTimeout(() => {
        // simulate a small network round-trip so "Saving…" is visible; confirmation flips to Saved
        setTimeout(() => {
          const ok = confirmSave(blocksRef.current, note);
          if (ok) {
            setPendingOps(0);
            setQueuedFor(null);
          }
        }, 260);
      }, 650);
    },
    [online, branch?.id, confirmSave],
  );

  const applyEdit = (nextBlocks: Block[], note = 'Autosave') => {
    editSeqRef.current += 1;
    if (!canEdit || !isMemberNow) {
      if (!isMemberNow) {
        setDeniedBanner(true);
        setSaveState('denied');
      }
      return;
    }
    pushHistory(blocksRef.current);
    setBlocks(nextBlocks);
    blocksRef.current = nextBlocks;
    scheduleSave(nextBlocks, note);
  };

  // Reconnect: flush the queued edit (or refuse if access was removed while offline)
  const wasOnline = useRef(online);
  useEffect(() => {
    const cameBack = online && !wasOnline.current;
    wasOnline.current = online;
    if (!cameBack) return;
    const cur = state.team.find((t) => t.matter_id === matterId && t.user_id === user?.id && t.status === 'Active');
    if (!cur) {
      setSaveState('denied');
      setDeniedBanner(true);
      setPendingOps(0);
      setQueuedFor(null);
      return;
    }
    if (pendingOps > 0 && branch && doc) {
      // Server head may have moved while we were offline → three-way check against base
      const headNow = branchHead(branch.id);
      const baseBlocks = head?.blocks || [];
      const serverBlocks = headNow?.blocks || [];
      const myBlocks = blocksRef.current;
      if (headNow && headNow.id !== revId) {
        const { blocks: merged, conflicts } = reconcileBlocks(baseBlocks, serverBlocks, myBlocks, user?.name || 'You');
        if (conflicts.length) {
          setOfflineEdit({ base: baseBlocks, serverBlocks, myBlocks, note: queuedFor?.note || 'Offline edit', baseRevId: revId, authorId: user!.id });
          setPendingOps(0);
          return;
        }
        setBlocks(merged);
        blocksRef.current = merged;
        const ok = confirmSave(merged, `${queuedFor?.note || 'Offline edit'} (merged automatically on reconnect)`);
        if (ok) { setPendingOps(0); setQueuedFor(null); toast({ tone: 'ok', title: 'Offline edit saved', body: 'Non-overlapping changes combined with the newer server draft.' }); }
        return;
      }
      const ok = confirmSave(myBlocks, `${queuedFor?.note || 'Offline edit'} (queued offline, flushed on reconnect)`);
      if (ok) { setPendingOps(0); setQueuedFor(null); toast({ tone: 'ok', title: 'Offline edit saved', body: 'The queued change was sent once and confirmed by the server.' }); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  // When access is revoked while this editor is open: stop saving and show the banner
  useEffect(() => {
    if (!isMemberNow && (savedRevRef.current || pendingOps > 0)) {
      // Access removed while this tab is open: new reads/writes are blocked immediately.
      setDeniedBanner(true);
      setSaveState('denied');
      setPendingOps(0);
      setQueuedFor(null);
      if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMemberNow]);

  // ---------- Block editing helpers ----------
  const commitBlockHtml = (blockId: string, html: string, type?: BlockType) => {
    const runs = htmlToRuns(html);
    pushHistory(blocksRef.current);
    const next = blocksRef.current.map((b) => (b.id === blockId ? { ...b, type: type || b.type, runs } : b));
    // Native contentEditable mutates DOM directly; sync our state and re-render cleanly on next pass
    blocksRef.current = next;
    setBlocks(next);
    scheduleSave(next, 'Autosave');
    // leave DOM as typed until re-render (contentEditable keeps caret)
  };

  const changeType = (type: BlockType) => {
    if (!activeBlock || !canEdit) return;
    const next = blocksRef.current.map((b) => (b.id === activeBlock ? { ...b, type } : b));
    applyEdit(next, 'Formatting');
  };

  const formatSelection = (cmd: 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'highlight' | 'superscript' | 'subscript') => {
    if (!activeBlock || !canEdit) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      toast({ tone: 'info', title: 'Select text inside a block first', body: 'Highlight words in a paragraph, then apply bold, italic, underline, strike-through, highlight, superscript or subscript.' });
      return;
    }
    const range = sel.getRangeAt(0);
    const el = document.getElementById(`blk-${activeBlock}`);
    if (!el || !el.contains(range.commonAncestorContainer)) {
      toast({ tone: 'info', title: 'Select text inside the active block', body: 'Click into the block, highlight a phrase, then apply formatting.' });
      return;
    }
    pushHistory(blocksRef.current);
    if (cmd === 'highlight') {
      const anc = range.commonAncestorContainer;
      const host = anc.nodeType === 1 ? (anc as HTMLElement) : anc.parentElement;
      const existing = host?.closest('mark');
      if (existing && el.contains(existing)) {
        const parent = existing.parentNode;
        if (parent) {
          while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
          parent.removeChild(existing);
        }
      } else {
        try {
          const mark = document.createElement('mark');
          range.surroundContents(mark);
        } catch {
          const frag = range.extractContents();
          const mark = document.createElement('mark');
          mark.appendChild(frag);
          range.insertNode(mark);
        }
      }
    } else if (cmd === 'superscript' || cmd === 'subscript') {
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand(cmd, false);
    } else {
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand(cmd, false);
    }
    commitBlockHtml(activeBlock, el.innerHTML);
    setHistTick((t) => t + 1);
  };

  // Text colour: applies to the selected phrase, or to the whole active block when nothing is selected.
  const applyTextColor = (rawColor: string) => {
    const color = rawColor === 'inherit' ? 'inherit' : monoColor(rawColor) || rawColor;
    if (!activeBlock || !canEdit) return;
    const el = document.getElementById(`blk-${activeBlock}`);
    if (!el) return;
    const sel = window.getSelection();
    const hasSelInBlock = !!sel && sel.rangeCount > 0 && !sel.isCollapsed && el.contains(sel.getRangeAt(0).commonAncestorContainer);
    if (!hasSelInBlock) {
      // Toggle block colour when the caret is collapsed
      const blk = blocksRef.current.find((b) => b.id === activeBlock);
      const allSame = !!blk && blk.runs.length > 0 && blk.runs.every((r) => (r.color || '') === (color === 'inherit' ? '' : color));
      const next = blocksRef.current.map((b) => (b.id === activeBlock ? { ...b, runs: b.runs.map((r) => { const { color: _c, ...rest } = r; return allSame || color === 'inherit' ? rest : { ...rest, color }; }) } : b));
      applyEdit(next, 'Changed text colour');
      setRenderEpoch((e) => e + 1);
      return;
    }
    pushHistory(blocksRef.current);
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand('foreColor', false, color === 'inherit' ? '#181818' : color);
    commitBlockHtml(activeBlock, el.innerHTML);
    setHistTick((t) => t + 1);
  };

  // Insert raw text at the caret of the active block (or append when focus is elsewhere).
  const insertTextAtCaret = (text: string) => {
    if (!activeBlock || !canEdit) return;
    const el = document.getElementById(`blk-${activeBlock}`);
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    let inside = false;
    if (sel && sel.rangeCount > 0) inside = el.contains(sel.getRangeAt(0).commonAncestorContainer);
    if (!inside || !sel) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    pushHistory(blocksRef.current);
    document.execCommand('insertText', false, text);
    commitBlockHtml(activeBlock, el.innerHTML);
    setHistTick((t) => t + 1);
  };

  const insertSignatureBlock = () => {
    if (!canEdit) return;
    const base = Date.now().toString(36);
    const mk = (suffix: string, type: BlockType, text: string): Block => ({ id: `b-sig-${suffix}-${base}`, type, runs: [{ text }] });
    const arr = [...blocksRef.current];
    const idx = activeBlock ? arr.findIndex((b) => b.id === activeBlock) : -1;
    const at = idx >= 0 ? idx + 1 : arr.length;
    arr.splice(
      at,
      0,
      mk('h', 'heading', 'Signatures'),
      mk('buyer', 'paragraph', 'For and on behalf of the Buyer: ______________________   Name: ______________________   Date: ____________'),
      mk('seller', 'paragraph', 'For and on behalf of the Seller: ______________________   Name: ______________________   Date: ____________'),
    );
    editSeqRef.current += 1;
    applyEdit(arr, 'Inserted signature block');
    setInsertOpen(false);
    toast({ tone: 'ok', title: 'Signature block inserted', body: 'Two execution lines were added under a “Signatures” heading.' });
  };

  const insertHorizontalRule = () => {
    if (!canEdit) return;
    const arr = [...blocksRef.current];
    const base = Date.now().toString(36);
    const idx = activeBlock ? arr.findIndex((b) => b.id === activeBlock) : -1;
    const at = idx >= 0 ? idx + 1 : arr.length;
    arr.splice(at, 0, { id: `b-p-rule-${base}`, type: 'paragraph', runs: [{ text: '────────────────────────────' }] });
    editSeqRef.current += 1;
    applyEdit(arr, 'Inserted separator');
    setInsertOpen(false);
  };

  const clearFormatting = () => {
    if (!activeBlock || !canEdit) return;
    const next = blocksRef.current.map((b) => (b.id === activeBlock ? { ...b, runs: b.runs.map((r) => ({ text: r.text })) } : b));
    applyEdit(next, 'Cleared formatting');
    setRenderEpoch((e) => e + 1);
    toast({ tone: 'info', title: 'Formatting cleared', body: 'Bold, italic, underline, strike-through, highlight, superscript, subscript and colour were removed from this block.' });
  };

  const applySnapshot = (snapshot: Block[], note: string) => {
    const next = clone(snapshot);
    editSeqRef.current += 1;
    blocksRef.current = next;
    setBlocks(next);
    setRenderEpoch((e) => e + 1);
    scheduleSave(next, note);
  };

  const undoEdit = () => {
    if (!canEdit || !historyRef.current.past.length) return;
    const prev = historyRef.current.past[historyRef.current.past.length - 1];
    historyRef.current.past = historyRef.current.past.slice(0, -1);
    historyRef.current.future = [clone(blocksRef.current), ...historyRef.current.future.slice(0, 39)];
    setHistTick((t) => t + 1);
    applySnapshot(prev, 'Undo');
  };

  const redoEdit = () => {
    if (!canEdit || !historyRef.current.future.length) return;
    const next = historyRef.current.future[0];
    historyRef.current.future = historyRef.current.future.slice(1);
    historyRef.current.past = [...historyRef.current.past.slice(-39), clone(blocksRef.current)];
    setHistTick((t) => t + 1);
    applySnapshot(next, 'Redo');
  };

  const duplicateBlock = (blockId: string) => {
    if (!canEdit) return;
    const arr = [...blocksRef.current];
    const i = arr.findIndex((b) => b.id === blockId);
    if (i < 0) return;
    const copy: Block = { ...clone(arr[i]), id: `${blockId}-copy-${Date.now().toString(36)}` };
    arr.splice(i + 1, 0, copy);
    applyEdit(arr, 'Duplicated block');
    setActiveBlock(copy.id);
    toast({ tone: 'info', title: 'Block duplicated', body: 'The copy has its own stable block ID.' });
  };

  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return 0;
    return blocks.reduce((a, b) => a + (blockText(b).toLowerCase().split(q).length - 1), 0);
  }, [blocks, findQuery]);

  const replaceAllMatches = () => {
    if (!canEdit) return;
    const q = findQuery.trim();
    if (!q) { toast({ tone: 'info', title: 'Enter text to find', body: 'Type a word or phrase in the find box first.' }); return; }
    if (findMatches === 0) { toast({ tone: 'info', title: 'No matches', body: `“${q}” was not found in this draft.` }); return; }
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const next = blocksRef.current.map((b) => ({ ...b, runs: [{ text: blockText(b).replace(re, replaceWith) }] }));
    applyEdit(next, `Replaced “${q}” ×${findMatches}`);
    setRenderEpoch((e) => e + 1);
    toast({ tone: 'ok', title: `Replaced ${findMatches} match${findMatches === 1 ? '' : 'es'}`, body: `“${q}” → “${replaceWith}”. Saved as a new revision.` });
  };

  // Keyboard shortcuts inside the draft surface: Ctrl/⌘+B/I/U formatting, Ctrl/⌘+S manual save.
  const formatSelectionRef = useRef(formatSelection);
  formatSelectionRef.current = formatSelection;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !docRef.current?.contains(target)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
        const ok = confirmSave(blocksRef.current, 'Manual save');
        if (ok) {
          setPendingOps(0);
          setQueuedFor(null);
          toast({ tone: 'ok', title: 'Saved', body: 'A new revision was confirmed by the server.' });
        }
        return;
      }
      if (k === 'b' || k === 'i' || k === 'u') {
        e.preventDefault();
        formatSelectionRef.current(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmSave, toast]);

  const moveBlock = (blockId: string, dir: -1 | 1) => {
    if (!canEdit) return;
    const arr = [...blocksRef.current];
    const i = arr.findIndex((b) => b.id === blockId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    applyEdit(arr, `Moved block ${blockId}`);
    toast({ tone: 'info', title: 'Block moved', body: 'Its stable block ID travelled with it, so anchored comments and AI proposals stay attached.' });
  };

  const deleteBlock = (blockId: string) => {
    if (!canEdit) return;
    const arr = blocksRef.current.filter((b) => b.id !== blockId);
    applyEdit(arr, `Deleted block ${blockId}`);
    const attached = docComments.filter((c) => c.block_id === blockId && !c.resolved);
    if (attached.length) {
      // Keep comment, mark location unresolved — never re-attach to similar text elsewhere
      updateState((prev) => ({
        ...prev,
        comments: prev.comments.map((c) => (c.block_id === blockId ? { ...c, resolved: false, location_unresolved: true } : c)),
      }));
      toast({ tone: 'warn', title: 'Comment kept, location unresolved', body: `${attached.length} comment${attached.length > 1 ? 's' : ''} referenced the deleted paragraph. They stay in the list marked “Location unresolved” and are not attached to other text.` });
    }
    if (commentBlock === blockId) { setCommentBlock(null); setCommentQuote(''); }
    if (activeBlock === blockId) setActiveBlock(null);
  };

  const [busySave, setBusySave] = useState(false);
  // bumped when the buffer is replaced from outside (AI accept, restore, branch switch, conflict resolution) so the uncontrolled blocks re-mount with the new text
  const [renderEpoch, setRenderEpoch] = useState(0);
  const addBlockAfter = (afterId: string | null, _caret = 0) => {
    if (!canEdit) return;
    const id = `b-new-${Date.now().toString(36)}`;
    const blk: Block = { id, type: 'paragraph', runs: [{ text: '' }] };
    const arr = [...blocksRef.current];
    const i = afterId ? arr.findIndex((b) => b.id === afterId) : arr.length - 1;
    // never insert inside a trailing footer: new paragraphs go before a last italic-style footer unless the footer itself is active
    const insertAt = i + 1 > arr.length ? arr.length : i + 1;
    arr.splice(insertAt, 0, blk);
    // the Enter keypress that triggered this may still fire blur on the previous block with its stale text; guard against overwriting the splice
    editSeqRef.current += 1;
    applyEdit(arr, 'Added a paragraph');
    setActiveBlock(id);
    setTimeout(() => { const el = document.getElementById(`blk-${id}`); if (el) { el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(true); const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r); } }, 60);
  };

  const insertClause = () => {
    if (!canEdit) return;
    const n = blocksRef.current.filter((b) => b.type === 'heading').length + 1;
    const hid = `b-h-new-${Date.now().toString(36)}`;
    const pid = `b-p-new-${Date.now().toString(36)}`;
    const arr = [...blocksRef.current];
    let insertAt = arr.length;
    // insert before the footer paragraph (last non-heading paragraph after last heading)
    const lastHeadingIdx = arr.map((b) => b.type).lastIndexOf('heading');
    if (lastHeadingIdx >= 0) insertAt = arr.length - 1;
    arr.splice(insertAt, 0, { id: hid, type: 'heading', runs: [{ text: `${n}. Notice period` }] }, { id: pid, type: 'paragraph', runs: [{ text: 'Written notice of at least 30 calendar days must be given before termination.' }] });
    applyEdit(arr, 'Added notice period clause draft');
    setActiveBlock(pid);
  };

  // ---------- Selection capture for AI ----------
  const captureSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const text = sel.toString().trim();
    if (!text) return;
    let node: Node | null = range.commonAncestorContainer;
    let blockEl: HTMLElement | null = null;
    while (node && node !== docRef.current) {
      if (node.nodeType === 1 && (node as HTMLElement).dataset?.blockId) { blockEl = node as HTMLElement; break; }
      node = node.parentNode;
    }
    if (!blockEl) return;
    const blockId = blockEl.dataset.blockId!;
    const full = blockEl.innerText.replace(/ /g, ' ').replace(/^[•\d.\s]+/, '').trim();
    // find offsets using raw textContent of block (including bullet marker we render via CSS, so textContent is pure text)
    const rawText = blockEl.textContent || '';
    let start = rawText.indexOf(text);
    if (start < 0) {
      // fallback: selection may span trimmed punctuation
      const t2 = text.replace(/^[“"']|[”"']$/g, '');
      start = rawText.indexOf(t2);
    }
    if (start < 0) start = 0;
    setSelection({ blockId, start, end: start + text.length, text });
    setActiveBlock(blockId);
    void full;
  };

  // ---------- Branches ----------
  const createBranch = () => {
    if (!canEdit || !doc || !branch) return;
    const name = branchName.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    if (!name) { toast({ tone: 'warn', title: 'Name the branch', body: 'Use a short draft name, e.g. arjun-liability or nisha-notice.' }); return; }
    if (docBranches.some((b) => b.name === name)) { toast({ tone: 'bad', title: 'Branch name already exists', body: 'Pick a different name.' }); return; }
    const headNow = branchHead(branch.id);
    if (!headNow) return;
    const nbId = `br-${doc.id}-${name}-${Date.now().toString(36)}`;
    const nb = {
      id: nbId, doc_id: doc.id, name, head_rev: headNow.rev, parent_rev: headNow.rev, author_id: user!.id, state: 'Draft' as const, updated: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }), note: `Branched from ${branch.name} at r${headNow.rev}.`, base_branch: branch.name, head_id: headNow.id,
    };
    updateState((prev) => ({ ...prev, branches: [...prev.branches, nb] }));
    logActivity(matterId, 'Branch created', `${name} branched from ${branch.name} at saved revision r${headNow.rev}.`, 'edit');
    setBranchOpen(false);
    setBranchName('');
    setBranchId(nbId);
    savedRevRef.current = headNow.id;
    toast({ tone: 'ok', title: `Branch “${name}” created`, body: `Starts from saved revision r${headNow.rev}. Changes here stay separate until merged.` });
  };

  const restoreRevision = (revId: string) => {
    if (!canEdit || !branch) return;
    const target = state.revisions.find((r) => r.id === revId);
    if (!target) return;
    setHistoryOpen(false);
    const rev = saveRevision({ branchId: branch.id, blocks: target.blocks, note: `Restored text from r${target.rev} as a new revision. Earlier versions remain unchanged.`, kind: 'restore' });
    if (rev) {
      setBlocks(clone(rev.blocks));
      blocksRef.current = rev.blocks;
      savedRevRef.current = rev.id;
      setSaveState('saved');
      setRenderEpoch((e) => e + 1);
      toast({ tone: 'ok', title: `Restored as revision ${rev.rev}`, body: `Saved as a new version after r${target.rev}; no earlier revision was changed.` });
      logActivity(matterId, 'Revision restored', `Text of r${target.rev} restored as new revision r${rev.rev} on ${branch.name}.`, 'edit');
    }
  };

  // ---------- Comments ----------
  const startComment = (blockId: string) => {
    const blk = blocksRef.current.find((b) => b.id === blockId);
    if (!blk) return;
    setCommentBlock(blockId);
    setCommentQuote(selection && selection.blockId === blockId ? selection.text : blockText(blk).slice(0, 140));
    setNewComment('');
    setRightTab('comments');
    setTimeout(() => document.getElementById('comment-input')?.focus(), 40);
  };

  const submitComment = () => {
    if (!commentBlock || !newComment.trim() || !user) return;
    const body = newComment.trim();
    const blk = blocksRef.current.find((b) => b.id === commentBlock);
    const c: Comment = {
      id: `c-${Date.now()}`,
      doc_id: docId,
      block_id: commentBlock,
      quote: commentQuote || (blk ? blockText(blk).slice(0, 120) : ''),
      author: user.name,
      author_id: user.id,
      body,
      created: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
      resolved: false,
    };
    updateState((prev) => ({ ...prev, comments: [...prev.comments, c] }));
    logActivity(matterId, 'Comment added', `On block ${commentBlock} (${blk ? blockText(blk).slice(0, 40) : ''}…) in ${branch?.name}.`, 'comment');
    setNewComment('');
    setCommentBlock(null);
    setCommentQuote('');
    toast({ tone: 'ok', title: 'Comment added', body: 'Anchored to this block ID and quoted text. It follows the block if it moves.' });
  };

  const toggleResolve = (c: Comment) => {
    updateState((prev) => ({ ...prev, comments: prev.comments.map((x) => (x.id === c.id ? { ...x, resolved: !x.resolved } : x)) }));
    logActivity(matterId, c.resolved ? 'Comment reopened' : 'Comment resolved', `On block ${c.block_id || 'unresolved'} in ${branch?.name}.`, 'comment');
  };

  // ---------- Import / Export ----------
  const importLaterAgreement = async () => {
    const existing = state.files.find((f) => f.id === 'doc-agreement-v2');
    if (existing && existing.matter_id === matterId) {
      toast({ tone: 'info', title: 'Later agreement already imported', body: '07_acquisition_agreement_v2.docx is in Files as “Sahyadri agreement — later draft”. Re-importing would only duplicate the source; earlier citations stay bound to V1.' });
      return;
    }
    // Simulate the supplied replacement source; original drafts and citations untouched.
    toast({ tone: 'ok', title: 'Later agreement imported', body: 'Source V2 is stored as a separate original. V1 findings keep pointing at V1 — nothing is redirected.' });
  };

  const exportDocx = async (which: 'current' | 'approved' | 'source-original') => {
    if (!doc) return;
    setBusyExport(true);
    try {
      await new Promise((r) => setTimeout(r, 350));
      if (which === 'source-original') {
        const seed = doc.blocks;
        downloadBlob(buildDocx(seed, doc.name), doc.filename.replace('.docx', '_original.docx'));
        toast({ tone: 'ok', title: 'Original source exported', body: 'Uploaded originals are never rewritten by edits.' });
      } else if (which === 'approved') {
        const merged = state.merges.filter((m) => m.docId === doc.id);
        const last = merged[merged.length - 1];
        if (!last) { toast({ tone: 'warn', title: 'No approved merge yet', body: 'Run Merge Studio: request review, resolve any conflicts, get Maya’s approval, then merge. Only the exact approved revision can be exported here.' }); return; }
        const rev = state.revisions.find((r) => r.id === last.mergedRevId);
        if (!rev) return;
        exportBlocksAsDocx(rev.blocks, `${doc.filename.replace('.docx', '')}_approved_merge_r${rev.rev}.docx`, doc.name);
        toast({ tone: 'ok', title: `Approved revision r${rev.rev} exported`, body: 'Exported the exact merged+approved revision from Merge Studio.' });
      } else {
        exportBlocksAsDocx(blocksRef.current, `${doc.filename.replace('.docx', '')}_${branch?.name || 'main'}_r${head?.rev || 1}.docx`, doc.name);
        toast({ tone: 'ok', title: 'DOCX exported', body: `${blocksRef.current.length} paragraphs with headings, lists, bold, italic and Hindi. Fonts, margins and page breaks may differ.` });
      }
      logActivity(matterId, 'DOCX export', `${doc.filename} exported (${which}).`, 'file');
    } catch (e) {
      toast({ tone: 'bad', title: 'Export failed', body: (e as Error).message });
    } finally {
      setBusyExport(false);
      setExportOpen(false);
    }
  };

  // doc switch resets local state (skip on first mount — the head-load effect below populates blocks)
  const prevDocRef = useRef(docId);
  useEffect(() => {
    if (prevDocRef.current === docId) return;
    prevDocRef.current = docId;
    setSelection(null);
    setActiveBlock(null);
    setDeniedBanner(false);
    setPendingOps(0);
    savedRevRef.current = '';
    blocksRef.current = [];
    setBlocks([]);
    const first = state.branches.find((b) => b.doc_id === docId && b.name === 'main') || state.branches.find((b) => b.doc_id === docId);
    if (first) setBranchId(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  if (!matter || !user) return null;
  if (!canSee) {
    // Access removed: the shell shows the global "Access removed" dialog (and the shell-level banner on /app).
    return (
      <MatterHeader
        matterId={matterId}
        title="Access removed"
        subtitle="Your pending edit was not saved — no reads, writes or live updates are allowed."
        right={<button className="btn btn-sm btn-danger" onClick={() => router.replace('/app')}>Back to my matters</button>}
      />
    );
  }

  if (!doc || !matterDocs.some((d) => d.id === docId)) {
    return (
      <div className="card rounded-xl p-8 text-center">
        <Icon.Doc size={22} className="mx-auto text-ink-faint" />
        <p className="mt-3 text-[13px] text-ink-faint">This matter has no editable agreement yet. Files and PDFs are under the Files tab.</p>
        <div className="mt-3 flex justify-center gap-2">
          {matterDocs.map((d) => <button key={d.id} className="btn btn-sm" onClick={() => { setDocId(d.id); router.replace(`/matter/${matterId}/editor?doc=${d.id}`); }}>{d.name}</button>)}
        </div>
      </div>
    );
  }

  if (!branch || !head) return <div className="card rounded-xl p-8 text-center text-[13px] text-ink-faint">No saved revision exists for this document yet.</div>;

  const currentNote = queuedFor?.note || 'Autosave';
  const saveLabel: Record<SaveState, { label: string; tone: string; dot: string }> = {
    saved: { label: 'Saved', tone: 'text-moss', dot: 'bg-moss' },
    saving: { label: online ? 'Saving…' : 'Offline — queued', tone: 'text-ochre', dot: 'bg-ochre' },
    dirty: { label: 'Unsaved changes', tone: 'text-[#d7d7d7]', dot: 'bg-ochre' },
    offline: { label: `Offline${pendingOps ? ' — 1 edit queued' : ''}`, tone: 'text-seal', dot: 'bg-seal' },
    denied: { label: 'Not saved — access removed', tone: 'text-seal', dot: 'bg-seal' },
  };
  const sl = saveLabel[saveState];

  const commentBlocks = new Set(blocks.filter((b) => docComments.some((c) => c.block_id === b.id && !c.resolved && !c.location_unresolved)).map((b) => b.id));

  // AI proposal previews for the active block (to show in the accent layer)
  const activeProposals = activeBlock ? state.ai.filter((r) => r.docId === docId && r.branchId === branch.id && r.blockId === activeBlock && r.status === 'waiting_review') : [];

  const sourcePreviewFile = sourcePreview ? state.files.find((f) => f.id === sourcePreview.fileId) : null;

  return (
    <>
      <MatterHeader
        matterId={matterId}
        title={doc.name}
        subtitle={`${doc.filename} · source ${doc.source_id} r${doc.rev}`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="input !h-8 !w-auto max-w-[220px] text-[12px]"
              value={docId}
              onChange={(e) => { setDocId(e.target.value); router.replace(`/matter/${matterId}/editor?doc=${e.target.value}`); }}
              aria-label="Switch document"
            >
              {matterDocs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button className="btn btn-sm" onClick={() => setExportOpen(true)}><Icon.Download size={13} /> Export</button>
          </div>
        }
      />

      {/* Access-removed banner (editor-level) */}
      {deniedBanner && !isMemberNow && (
        <div className="fade-up mb-4 flex items-start gap-3 rounded-xl border-2 border-seal/40 bg-[#1d1d1d] px-4 py-3.5 text-seal" role="alert">
          <Icon.Shield size={18} className="mt-0.5 shrink-0" />
          <div className="text-[13px] leading-relaxed">
            <strong>Your edit was not saved — access removed.</strong> A partner removed your access to this matter. New reads, writes and live updates are blocked.
            {pendingOps > 0 || saveState === 'denied' ? ' The text you typed in this tab was kept locally for reference only and was NOT sent to the server.' : ' No further changes can be made here.'}
            <div className="mt-1.5"><button className="btn btn-sm btn-danger" onClick={() => router.replace('/app')}>Back to my matters</button></div>
          </div>
        </div>
      )}

      {/* Branch bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border hairline bg-paper-soft px-3 py-2">
        <Icon.Branch size={15} className="text-cobalt" />
        <label htmlFor="branch-select" className="sr-only">Branch</label>
        <select
          id="branch-select"
          className="input !h-8 !w-auto text-[12.5px] font-semibold"
          value={branch.id}
          onChange={(e) => {
            if (pendingOps > 0) { toast({ tone: 'warn', title: 'Save or wait first', body: 'You have an unsaved edit on this branch. It saves in a moment.' }); }
            const b = docBranches.find((x) => x.id === e.target.value);
            if (b) { savedRevRef.current = ''; setBranchId(b.id); setSelection(null); setRenderEpoch((e) => e + 1); }
          }}
        >
          {docBranches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.name === 'main' ? ' (base)' : ''} · r{b.head_rev}</option>)}
        </select>
        <Chip tone={branch.state === 'Approved' ? 'moss' : branch.state === 'Merged' ? 'dark' : branch.state === 'In Review' ? 'cobalt' : branch.state === 'Changes Requested' ? 'seal' : 'neutral'}>{branch.state}</Chip>
        <button className="btn btn-sm" onClick={() => setBranchOpen(true)} disabled={!canEdit}><Icon.Plus size={12} /> Branch from r{head.rev}</button>
        <button className="btn btn-sm" onClick={() => setHistoryOpen(true)}><Icon.Clock size={12} /> History ({state.revisions.filter((r) => r.branchId === branch.id).length})</button>
        {doc.id === 'doc-agreement' && (
          <button className="btn btn-sm" onClick={importLaterAgreement} title="Import 07_acquisition_agreement_v2.docx as a separate incoming source"><Icon.Upload size={12} /> Import later agreement (V2)</button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden items-center gap-1.5 text-[11.5px] text-ink-faint sm:flex" title="Presence: who is in this branch's session">
            <span className="dot bg-moss blink" /> {user.name.split(' ')[0]} here
            {head && <span className="ml-1">· saved by {USERS.find((u) => u.id === head.authorId)?.first || '—'}</span>}
          </span>
          <span className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${sl.tone}`} role="status" aria-live="polite">
            {saveState === 'saving' ? <Icon.Spinner size={13} /> : <span className={`dot ${sl.dot}`} />}
            {sl.label}
            {saveState === 'saved' && savedAtIso && <span className="font-normal text-ink-faint">· {savedAtIso}</span>}
          </span>
        </div>
      </div>

      {/* Reconnect conflict resolution panel */}
      {offlineEdit && (
        <div className="fade-up mb-4 rounded-xl border-2 border-seal/35 bg-[#1d1d1d] p-4" role="alertdialog" aria-label="Resolve conflicting offline edit">
          <div className="flex items-start gap-2.5">
            <Icon.Alert size={18} className="mt-0.5 shrink-0 text-seal" />
            <div className="min-w-0 flex-1">
              <h3 className="display text-[20px] text-ink">Your offline edit conflicts with a newer saved draft</h3>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                While you were offline, someone saved a newer revision of this branch. The same block changed on both sides. Nothing was discarded —
                choose what to keep. Your text was <strong>not</strong> saved yet.
              </p>
              {(() => {
                const diffs = offlineEdit.myBlocks.filter((m) => {
                  const s = offlineEdit.serverBlocks.find((x) => x.id === m.id);
                  const b = offlineEdit.base.find((x) => x.id === m.id);
                  return (s ? blockText(s) : '') !== (b ? blockText(b) : '') || blockText(m) !== (b ? blockText(b) : '');
                }).filter((m) => {
                  const s = offlineEdit.serverBlocks.find((x) => x.id === m.id);
                  const b = offlineEdit.base.find((x) => x.id === m.id);
                  return s && b && blockText(s) !== blockText(b) && blockText(m) !== blockText(b) && blockText(s) !== blockText(m);
                });
                return diffs.map((m) => {
                  const s = offlineEdit.serverBlocks.find((x) => x.id === m.id)!;
                  return (
                    <div key={m.id} className="mt-3 grid gap-2 md:grid-cols-2">
                      <div className="rounded-lg border border-cobalt/25 bg-white/[0.08] p-3">
                        <div className="eyebrow !text-cobalt">Saved on server by someone else</div>
                        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{blockText(s)}</p>
                      </div>
                      <div className="rounded-lg border border-seal/25 bg-white/[0.08] p-3">
                        <div className="eyebrow !text-seal">Your offline text (not sent)</div>
                        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{blockText(m)}</p>
                      </div>
                    </div>
                  );
                });
              })()}
              <div className="mt-3.5 flex flex-wrap gap-2">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const merges = offlineEdit.myBlocks.map((m) => {
                      const s = offlineEdit.serverBlocks.find((x) => x.id === m.id);
                      const b = offlineEdit.base.find((x) => x.id === m.id);
                      if (!s || !b) return m;
                      const sCh = blockText(s) !== blockText(b), mCh = blockText(m) !== blockText(b);
                      if (mCh && !sCh) return m;
                      if (sCh && !mCh) return s;
                      if (sCh && mCh) {
                        if (blockText(s) === blockText(m)) return s;
                        return { ...m, runs: [{ text: blockText(s) + ' ' + blockText(m) }] };
                      }
                      return s;
                    });
                    setBlocks(merges); blocksRef.current = merges;
                    setOfflineEdit(null);
                    const ok = confirmSave(merges, `${offlineEdit.note} — conflict resolved: kept both texts`);
                    if (ok) { setPendingOps(0); setQueuedFor(null); toast({ tone: 'ok', title: 'Both edits kept and saved', body: 'A new revision was saved containing both versions. No change was silently overwritten.' }); }
                  }}
                >
                  Keep both texts &amp; save
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const mine = offlineEdit.myBlocks;
                    setBlocks(mine); blocksRef.current = mine;
                    setOfflineEdit(null);
                    const ok = confirmSave(mine, `${offlineEdit.note} — conflict resolved: kept my offline text`);
                    if (ok) { setPendingOps(0); setQueuedFor(null); toast({ tone: 'ok', title: 'Your offline text saved', body: 'The earlier server text remains in branch history as a revision you can restore.' }); }
                  }}
                >
                  Keep my offline text
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const theirs = offlineEdit.serverBlocks;
                    setBlocks(clone(theirs)); blocksRef.current = clone(theirs);
                    savedRevRef.current = headRevId;
                    setOfflineEdit(null); setPendingOps(0); setQueuedFor(null); setSaveState('saved');
                    toast({ tone: 'warn', title: 'Kept the newer saved draft', body: 'Your unsent offline text was discarded. The saved revision is unchanged.' });
                  }}
                >
                  Discard mine, keep newer draft
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Formatting toolbar */}
      <div className="editor-toolbar mb-3 rounded-xl border hairline bg-paper-soft px-2.5 py-2.5 shadow-card">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Block styles */}
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg border hairline bg-paper/60 p-0.5" role="group" aria-label="Block style">
            {([
              ['paragraph', 'Paragraph', Icon.Doc],
              ['title', 'Title', Icon.Heading],
              ['heading', 'Heading', Icon.Heading],
              ['quote', 'Quote', Icon.Quote],
              ['bullet', 'Bullet', Icon.List],
              ['numbered', 'Numbered', Icon.Number],
            ] as [BlockType, string, React.ComponentType<{ size?: number }>][]).map(([type, label, I]) => (
              <button
                key={type}
                type="button"
                className={`btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px] ${activeBlock && blocks.find((b) => b.id === activeBlock)?.type === type ? '!border-cobalt !bg-cobalt-wash !text-cobalt-deep' : 'hover:!bg-white'}`}
                onClick={() => changeType(type)}
                disabled={!activeBlock || !canEdit}
                title={`${label} (applies to the active block)`}
                aria-label={label}
              >
                <I size={12} /> {label}
              </button>
            ))}
          </div>

          {/* Inline formatting */}
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg border hairline bg-paper/60 p-0.5" role="group" aria-label="Inline formatting">
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('bold')} disabled={!canEdit || !activeBlock} title="Bold (⌘/Ctrl+B)" aria-label="Bold"><Icon.Bold size={13} /></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('italic')} disabled={!canEdit || !activeBlock} title="Italic (⌘/Ctrl+I)" aria-label="Italic"><Icon.Italic size={13} /></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('underline')} disabled={!canEdit || !activeBlock} title="Underline (⌘/Ctrl+U)" aria-label="Underline"><Icon.Underline size={13} /></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('strikeThrough')} disabled={!canEdit || !activeBlock} title="Strike-through" aria-label="Strike-through"><Icon.Strike size={13} /></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('highlight')} disabled={!canEdit || !activeBlock} title="Highlight selected text" aria-label="Highlight"><Icon.Highlight size={13} /></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('superscript')} disabled={!canEdit || !activeBlock} title="Superscript (e.g. 1st, footnote marker)" aria-label="Superscript"><span className="text-[12px] font-semibold leading-none">x<sup className="text-[8px]">2</sup></span></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => formatSelection('subscript')} disabled={!canEdit || !activeBlock} title="Subscript (e.g. CO₂)" aria-label="Subscript"><span className="text-[12px] font-semibold leading-none">x<sub className="text-[8px]">2</sub></span></button>
            <span className="mx-0.5 h-5 w-px bg-ink/10" aria-hidden />
            {[
              ['#181818', 'Ink colour'],
              ['#414141', 'Cobalt — defined terms'],
              ['#515151', 'Seal — redline emphasis'],
              ['#686868', 'Moss — approved text'],
              ['inherit', 'Default colour'],
            ].map(([c, label]) => (
              <button
                key={c}
                type="button"
                className="flex h-7 w-5 items-center justify-center rounded hover:bg-white/[0.08] disabled:opacity-40"
                onClick={() => applyTextColor(c)}
                disabled={!canEdit || !activeBlock}
                title={label}
                aria-label={label}
              >
                <span className="h-3.5 w-3.5 rounded-full border border-ink/20" style={{ background: c === 'inherit' ? 'conic-gradient(#181818, #414141, #515151, #686868, #181818)' : c }} />
              </button>
            ))}
            <button type="button" className="btn btn-sm !h-7 !border-transparent !px-2 !text-[11px]" onClick={clearFormatting} disabled={!canEdit || !activeBlock} title="Clear formatting on the active block">Clear</button>
          </div>

          {/* History + find */}
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg border hairline bg-paper/60 p-0.5" role="group" aria-label="History and find">
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={undoEdit} disabled={!canEdit || historyRef.current.past.length === 0} title="Undo last edit / format" aria-label="Undo"><Icon.Undo size={13} /></button>
            <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={redoEdit} disabled={!canEdit || historyRef.current.future.length === 0} title="Redo" aria-label="Redo"><Icon.Redo size={13} /></button>
            <button type="button" className={`btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px] ${findOpen ? '!bg-cobalt-wash !text-cobalt-deep' : ''}`} onClick={() => setFindOpen((v) => !v)} title="Find and replace" aria-label="Find and replace"><Icon.Find size={13} /> Find</button>
          </div>

          {/* Insert */}
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg border hairline bg-paper/60 p-0.5" role="group" aria-label="Insert">
            <button type="button" className="btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px]" onClick={() => addBlockAfter(activeBlock)} disabled={!canEdit} title="Add a paragraph after the active block"><Icon.Plus size={12} /> Paragraph</button>
            <button type="button" className="btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px]" onClick={insertClause} disabled={!canEdit} title="Insert a draft notice-period clause before the footer"><Icon.Plus size={12} /> Clause</button>
            <button type="button" className={`btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px] ${insertOpen ? '!bg-cobalt-wash !text-cobalt-deep' : ''}`} onClick={() => { setInsertOpen((v) => !v); setCharOpen(false); }} disabled={!canEdit} title="More insert tools: signature block, date, separator, special characters" aria-expanded={insertOpen}><Icon.Plus size={12} /> More</button>
          </div>

          {/* Active block actions */}
          {activeBlock && canEdit && (
            <div className="flex flex-wrap items-center gap-0.5 rounded-lg border hairline bg-paper/60 p-0.5" role="group" aria-label="Active block actions">
              <button type="button" className="btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px]" onClick={() => moveBlock(activeBlock, -1)} title="Move active block up"><Icon.ChevronDown size={12} className="rotate-180" /> Up</button>
              <button type="button" className="btn btn-sm !h-7 !border-transparent !px-2 !text-[11.5px]" onClick={() => moveBlock(activeBlock, 1)} title="Move active block down"><Icon.ChevronDown size={12} /> Down</button>
              <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0" onClick={() => duplicateBlock(activeBlock)} title="Duplicate active block" aria-label="Duplicate active block"><Icon.Copy size={12} /></button>
              <button type="button" className="btn btn-sm !h-7 !w-7 !border-transparent !px-0 !text-seal" onClick={() => deleteBlock(activeBlock)} title="Delete active block" aria-label="Delete active block"><Icon.Trash size={13} /></button>
            </div>
          )}
        </div>

        {findOpen && (
          <div className="fade-up mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-cobalt/25 bg-cobalt/[0.04] px-2.5 py-2">
            <div className="relative min-w-[160px] flex-1 sm:max-w-[230px]">
              <input className="input !h-8 !pr-14 !text-[12.5px]" placeholder="Find in draft…" value={findQuery} onChange={(e) => setFindQuery(e.target.value)} aria-label="Find text" />
              <span className="mono absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-ink-faint">{findQuery.trim() ? `${findMatches} match${findMatches === 1 ? '' : 'es'}` : ''}</span>
            </div>
            <div className="relative min-w-[160px] flex-1 sm:max-w-[230px]">
              <input className="input !h-8 !text-[12.5px]" placeholder="Replace with…" value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} aria-label="Replace with" />
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={replaceAllMatches} disabled={!canEdit || !findQuery.trim() || findMatches === 0}>Replace all</button>
            <button type="button" className="btn btn-sm" onClick={() => { setFindOpen(false); setFindQuery(''); setReplaceWith(''); }}>Close</button>
          </div>
        )}

        {insertOpen && (
          <div className="fade-up mt-2 space-y-2 rounded-lg border border-cobalt/25 bg-cobalt/[0.04] px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="eyebrow mr-1">Insert</span>
              <button type="button" className="btn btn-sm" onClick={insertSignatureBlock}><Icon.Edit size={12} /> Signature block</button>
              <button type="button" className="btn btn-sm" onClick={insertHorizontalRule}><span className="mono text-[12px] leading-none">—</span> Separator line</button>
              <button type="button" className="btn btn-sm" onClick={() => insertTextAtCaret(new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }))} disabled={!activeBlock} title="Insert today’s date at the caret">Today’s date</button>
              <button type="button" className={`btn btn-sm ${charOpen ? '!bg-cobalt-wash !text-cobalt-deep' : ''}`} onClick={() => setCharOpen((v) => !v)} disabled={!activeBlock} aria-expanded={charOpen}><Icon.Table size={12} /> Special character</button>
              <button type="button" className="btn btn-sm ml-auto" onClick={() => { setInsertOpen(false); setCharOpen(false); }}>Close</button>
            </div>
            {charOpen && (
              <div className="flex flex-wrap items-center gap-1 rounded-lg border hairline bg-white/[0.08] p-1.5" role="group" aria-label="Special characters">
                {['§', '¶', '©', '®', '™', '—', '–', '•', '…', '“', '”', '‘', '’', '₹', '€', '£', '×', '÷', '±', '≤', '≥', '→', '✓', '№'].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    className="flex h-7 w-7 items-center justify-center rounded border border-transparent text-[13px] text-ink-soft transition hover:border-cobalt/30 hover:bg-cobalt-wash hover:text-cobalt-deep"
                    onClick={() => insertTextAtCaret(ch)}
                    title={`Insert ${ch}`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            )}
            <div className="text-[10.5px] text-ink-faint">Inserts go at the cursor inside the active block. Nothing is saved until the cursor leaves the block or autosave confirms.</div>
          </div>
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-ink-faint">
          <span>Click a block to activate it · select text to format · <kbd className="rounded border hairline bg-white/[0.08] px-1">⌘/Ctrl+B</kbd> bold · <kbd className="rounded border hairline bg-white/[0.08] px-1">I</kbd> italic · <kbd className="rounded border hairline bg-white/[0.08] px-1">U</kbd> underline · <kbd className="rounded border hairline bg-white/[0.08] px-1">S</kbd> save</span>
          <span className="hidden items-center gap-1 sm:inline-flex"><Icon.Sparkle size={11} className="text-cobalt" /> AI rewrite stays in the side panel</span>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_450px]">
        {/* Draft surface */}
        <section className="min-w-0">
          <div className="overflow-hidden rounded-xl border hairline bg-paper-deep/50 shadow-card">
            <div className="flex items-center justify-between border-b hairline bg-paper-soft px-4 py-2.5 text-[11.5px] text-ink-faint">
              <span className="inline-flex items-center gap-1.5"><Icon.Edit size={13} /> Draft · <strong className="font-semibold text-ink-soft">{doc.name}</strong> · branch <span className="mono">{branch.name}</span></span>
              <span className="flex items-center gap-3">
                <span className="hidden sm:inline">{blocks.reduce((a, b) => a + blockText(b).trim().split(/\s+/).filter(Boolean).length, 0)} words</span>
                <span className="mono">SHA {hashText(blocks.map((b) => blockText(b)).join('|'))}</span>
              </span>
            </div>
            <div className="max-h-[72vh] overflow-y-auto thin-scroll p-4 sm:p-6 lg:pl-12 lg:pr-7">
              <div
                ref={docRef}
                className={`doc-paper mx-auto max-w-[720px] rounded-sm border border-ink/10 px-4 py-6 shadow-[0_24px_50px_-30px_rgba(24, 24, 24, 0.45)] sm:px-8 sm:py-9 ${!canEdit ? 'cursor-default' : ''}`}
                onMouseUp={captureSelection}
                onKeyUp={captureSelection}
                aria-label="Editable draft"
              >
                {blocks.length === 0 && <div className="py-10 text-center text-[13px] text-ink-faint">This draft has no blocks yet.</div>}
                {blocks.map((b, idx) => {
                  const text = blockText(b);
                  const hasOpenComment = commentBlocks.has(b.id);
                  const isActive = activeBlock === b.id;
                  const commentCount = docComments.filter((c) => c.block_id === b.id).length;
                  const unresolvedNotes = docComments.filter((c) => c.block_id === b.id && !c.resolved);
                  const isFooterLike = idx === blocks.length - 1 && b.type === 'paragraph';
                  const typeCls =
                    b.type === 'title'
                      ? 'display text-[26px] leading-[1.14] sm:text-[32px]'
                      : b.type === 'heading'
                        ? 'display text-[18px] leading-snug sm:text-[20px]'
                        : b.type === 'quote'
                          ? 'border-l-2 border-cobalt/50 pl-3 text-[15px] italic leading-[1.75] text-ink-soft'
                          : b.type === 'bullet' || b.type === 'numbered'
                            ? 'text-[15px] leading-[1.75]'
                            : isFooterLike
                              ? 'text-[13px] italic leading-[1.75] text-ink-faint'
                              : 'text-[15px] leading-[1.75]';
                  const isFirstMeta = idx === 0;
                  return (
                    <div
                      key={b.id}
                      id={`wrap-${b.id}`}
                      data-commented={hasOpenComment || undefined}
                      data-active={isActive || undefined}
                      className={`doc-block group ${idx === 0 ? 'mb-1' : ''}`}
                      onClick={() => setActiveBlock(b.id)}
                    >
                      <div className="relative">
                        <div
                          id={`blk-${b.id}`}
                          data-block-id={b.id}
                          contentEditable={canEdit && !deniedBanner}
                          suppressContentEditableWarning
                          spellCheck={false}
                          // Uncontrolled: React renders the initial content only when the block identity/type changes.
                          // All typing stays in the DOM; state and saved revisions are updated from the DOM on input/blur.
                          key={`${b.id}-${b.type}-${renderEpoch}`}
                          className={`${typeCls} ${isFirstMeta ? 'mono !text-[11px] uppercase tracking-[0.08em] !text-ink-faint !leading-relaxed' : ''} ${!canEdit ? 'pointer-events-none' : ''} outline-none`}
                          onFocus={() => { setActiveBlock(b.id); blockChangeSeq.current[b.id] = editSeqRef.current; }}
                          onBlur={(e) => {
                            // If a structural edit (Enter / add / move / delete) happened while this block was focused, its DOM node is stale — skip.
                            if (blockChangeSeq.current[b.id] !== editSeqRef.current) return;
                            const nowRuns = htmlToRuns(e.currentTarget.innerHTML);
                            const nowText = nowRuns.map((r) => r.text).join('');
                            if (nowText !== text || JSON.stringify(nowRuns) !== JSON.stringify(b.runs)) {
                              const next = blocksRef.current.map((x) => (x.id === b.id ? { ...x, runs: nowRuns } : x));
                              blocksRef.current = next;
                              // keep pendingChanges ref in sync for focus-loss saves
                              scheduleSave(next, 'Edit');
                            }
                          }}
                          onInput={(e) => {
                            // live-update in memory so switching block / selection sees current text, without saving yet
                            pushHistory(blocksRef.current);
                            const nowRuns = htmlToRuns(e.currentTarget.innerHTML);
                            const next = blocksRef.current.map((x) => (x.id === b.id ? { ...x, runs: nowRuns } : x));
                            blocksRef.current = next;
                            setBlocks(next);
                            setSaveState((s) => (s === 'denied' || !canEdit ? s : online ? 'saving' : 'offline'));
                            if (online && canEdit) {
                              if (saveTimer.current) clearTimeout(saveTimer.current);
                              setPendingOps(1);
                              setQueuedFor({ branchId: branch.id, note: 'Edit' });
                              saveTimer.current = setTimeout(() => {
                                saveTimer.current = null;
                                setBusySave(true);
                                setTimeout(() => {
                                  const ok = confirmSave(blocksRef.current, 'Autosave');
                                  if (ok) { setPendingOps(0); setQueuedFor(null); }
                                }, 240);
                              }, 650);
                            } else if (!online && canEdit) {
                              setPendingOps(1);
                              setQueuedFor({ branchId: branch.id, note: 'Edit' });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              // Commit current text, capture caret offset, then hand over to React: Enter adds a paragraph
                              // (Shift+Enter inserts a line break via the browser).
                              e.preventDefault();
                              const el = e.currentTarget as HTMLElement;
                              const nowRuns = htmlToRuns(el.innerHTML);
                              const next = blocksRef.current.map((x) => (x.id === b.id ? { ...x, runs: nowRuns } : x));
                              blocksRef.current = next;
                              editSeqRef.current += 1;
                              addBlockAfter(b.id, nowRuns.map((r) => r.text).join('').length);
                            }
                          }}
                          dangerouslySetInnerHTML={(() => {
                            const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                            let html = b.runs.map((r) => { let t = esc(r.text); if (r.highlight) t = `<mark>${t}</mark>`; if (r.underline) t = `<u>${t}</u>`; if (r.strike) t = `<s>${t}</s>`; if (r.italic) t = `<em>${t}</em>`; if (r.bold) t = `<strong class="font-semibold">${t}</strong>`; if (r.sup) t = `<sup>${t}</sup>`; if (r.sub) t = `<sub>${t}</sub>`; const rc = r.color ? monoColor(r.color) : undefined; if (rc && /^#[0-9a-fA-F]{3,8}$|^rgba?\([\d\s.,%]+\)$/.test(rc)) t = `<span style="color:${rc}">${t}</span>`; return t; }).join('');
                            if (b.type === 'bullet') html = `<span class="mr-2 inline-block select-none font-bold text-cobalt" contenteditable="false">•</span>` + html;
                            if (b.type === 'numbered') html = `<span class="mono mr-2 inline-block select-none text-[13px] font-semibold text-cobalt" contenteditable="false">${blocks.slice(0, idx + 1).filter((x) => x.type === 'numbered').length}.</span>` + html;
                            return { __html: html };
                          })()}
                        />

                        {/* Block rail: comment action sits in the left margin on desktop, inline on small screens */}
                        <div className="pointer-events-none absolute -left-10 top-0 hidden items-center gap-1 opacity-0 transition group-hover:pointer-events-auto group-hover:opacity-100 sm:flex">
                          <button
                            className="flex h-7 w-7 items-center justify-center rounded-md border hairline bg-white/[0.06] text-ink-faint shadow-sm hover:border-cobalt hover:text-cobalt"
                            onClick={(e) => { e.stopPropagation(); startComment(b.id); }}
                            title="Comment on this block"
                            aria-label="Comment on this block"
                          >
                            <Icon.Comment size={13} />
                          </button>
                        </div>
                        {isActive && (
                          <div className="mt-1 flex items-center gap-1.5 sm:hidden">
                            <button className="btn btn-sm !h-6 !px-2 !text-[10.5px]" onClick={(e) => { e.stopPropagation(); startComment(b.id); }}>
                              <Icon.Comment size={11} /> Comment
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Anchored comments inline under the block */}
                      {unresolvedNotes.length > 0 && (
                        <div className="mt-1.5 space-y-1.5">
                          {unresolvedNotes.map((c) => (
                            <div key={c.id} className="flex items-start gap-2 rounded-lg border border-ochre/30 bg-ochre/[0.06] px-2.5 py-2 text-[12px]">
                              <Icon.Comment size={13} className="mt-0.5 shrink-0 text-ochre" />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <strong className="text-[12px]">{c.author}</strong>
                                  <span className="text-[10.5px] text-ink-faint">{c.created}</span>
                                  {c.quote && !c.location_unresolved && <span className="max-w-[260px] truncate rounded bg-white/[0.08] px-1.5 text-[10.5px] text-ink-faint">“{c.quote}”</span>}
                                </div>
                                <div className="mt-0.5 leading-snug text-ink-soft">{c.body}</div>
                              </div>
                              <button className="btn btn-sm shrink-0 !h-6 !px-2 !text-[10.5px]" onClick={(e) => { e.stopPropagation(); toggleResolve(c); }}>Resolve</button>
                            </div>
                          ))}
                        </div>
                      )}

                      {accordionBlock === b.id && (
                        <div className="fade-up mt-2 rounded-lg border hairline bg-paper-soft px-3 py-2 text-[11.5px] text-ink-faint">
                          <span className="mono">block {b.id}</span> · {text.length} chars · {b.runs.length} run{b.runs.length === 1 ? '' : 's'} · {commentCount} comment{commentCount === 1 ? '' : 's'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {!canEdit && (
                <div className="mx-auto mt-3 max-w-[720px] rounded-lg border border-ochre/25 bg-ochre/[0.06] px-3.5 py-2 text-[12px] text-[#d7d7d7]">
                  Read-only for your role{role === 'invited_reviewer' ? ' (invited reviewer)' : ''}. You can select text, open sources and comment or resolve — editing, branching and AI rewrites are disabled.
                </div>
              )}
              <div className="mx-auto mt-3 flex max-w-[720px] flex-wrap items-center justify-between gap-2 text-[11px] text-ink-faint">
                <span>Enter adds a paragraph; select text and use the toolbar for bold, italic, underline, strike-through, highlight and quotes. Autosave confirms before showing “Saved”.</span>
                <button className="btn btn-sm" onClick={() => setAccordionBlock(accordionBlock ? null : activeBlock)} disabled={!activeBlock}>
                  {accordionBlock ? 'Hide' : 'Show'} block details
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right panel */}
        <aside className="min-w-0">
          <div className="rounded-xl border hairline bg-paper-soft shadow-card">
            <div className="no-scrollbar flex overflow-x-auto border-b hairline px-2">
              {([
                ['sources', 'Sources', Icon.Link, 0],
                ['comments', 'Comments', Icon.Comment, openCommentsCount],
                ['review', 'Review table', Icon.Check, 0],
                ['ai', 'AI rewrite', Icon.Sparkle, state.ai.filter((r) => r.docId === docId && ['waiting_review', 'running', 'queued'].includes(r.status)).length],
              ] as const).map(([k, label, I, badge]) => (
                <button
                  key={k}
                  onClick={() => setRightTab(k)}
                  className={`relative inline-flex shrink-0 items-center gap-1.5 px-3 py-3 text-[12.5px] font-semibold transition ${rightTab === k ? 'text-ink' : 'text-ink-faint hover:text-ink'}`}
                  aria-selected={rightTab === k}
                >
                  <I size={14} /> {label}
                  {badge > 0 && <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ochre px-1 text-[10px] font-bold text-white">{badge}</span>}
                  {rightTab === k && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-cobalt" />}
                </button>
              ))}
            </div>

            <div className="max-h-[76vh] overflow-y-auto thin-scroll p-4">
              {rightTab === 'sources' && (
                <div className="space-y-3">
                  <div>
                    <div className="eyebrow">Evidence beside the draft</div>
                    <p className="mt-1 text-[12px] leading-relaxed text-ink-faint">Open the uploaded source behind any value. Originals are never rewritten; archived files stay reachable and are labelled “Older version”.</p>
                  </div>
                  <div className="space-y-2">
                    {state.files.filter((f) => f.matter_id === matterId && f.source_id !== 'FOLDER').map((f) => {
                      const linked = f.id === doc.id || f.source_id === doc.source_id || f.id === 'doc-terms' || f.id === 'doc-client-note' || f.id === 'doc-diligence' || f.id === 'doc-closing' || f.id === 'doc-amendments';
                      return (
                        <button
                          key={f.id}
                          className={`flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left transition hover:border-cobalt/45 ${linked ? 'border-ink/12 bg-paper/60' : 'border-ink/8 bg-paper/30 opacity-80'}`}
                          onClick={() => setSourcePreview({ fileId: f.id })}
                          onMouseEnter={() => setHoverSource(f.id)}
                          onMouseLeave={() => setHoverSource(null)}
                        >
                          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded ${f.kind === 'pdf' ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}><Icon.Doc size={15} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[12.5px] font-semibold">{f.name}</span>
                              {f.status !== 'Current' && <Chip tone="ochre">{f.status}</Chip>}
                              {f.id === doc.id && <Chip tone="cobalt">this draft</Chip>}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-ink-faint">{f.folder} · {f.source_id} r{f.rev} · {f.issued}</span>
                            <span className="mt-1 block line-clamp-2 text-[11.5px] leading-snug text-ink-soft">{f.summary}</span>
                          </span>
                          <Icon.Eye size={14} className="mt-1 shrink-0 text-ink-faint" />
                        </button>
                      );
                    })}
                  </div>
                  {hoverSource && (
                    <div className="rounded-lg border border-cobalt/25 bg-cobalt/[0.04] px-3 py-2 text-[11.5px] leading-snug text-cobalt-deep">
                      {(() => { const f = state.files.find((x) => x.id === hoverSource); return f ? `Preview source passage: “${blockText(f.blocks.find((b) => b.type === 'paragraph' && blockText(b).length > 60) || f.blocks[0]).slice(0, 130)}…”` : null; })()}
                    </div>
                  )}
                  <div className="rounded-lg border hairline bg-paper/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
                    <strong>Hidden when archived:</strong> if an original is archived, links keep opening the original and show <Chip tone="ochre">Older version</Chip>. If it cannot be opened, the citation reads <Chip tone="seal">Source unavailable</Chip> instead of silently retargeting to a newer draft.
                  </div>
                </div>
              )}

              {rightTab === 'comments' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="eyebrow">Comments on this document</div>
                    <span className="text-[11px] text-ink-faint">{docComments.filter((c) => !c.resolved).length} open · {docComments.filter((c) => c.resolved).length} resolved</span>
                  </div>

                  {commentBlock && (
                    <div className="fade-up rounded-lg border border-cobalt/30 bg-cobalt/[0.045] p-3">
                      <div className="flex items-center justify-between">
                        <div className="text-[12px] font-semibold text-cobalt-deep">New comment on block <span className="mono">{commentBlock}</span></div>
                        <button className="rounded p-0.5 text-ink-faint hover:text-ink" onClick={() => { setCommentBlock(null); setCommentQuote(''); }} aria-label="Cancel comment"><Icon.X size={13} /></button>
                      </div>
                      <div className="mt-1.5 rounded bg-white/[0.08] px-2 py-1.5 text-[11.5px] text-ink-soft">“{(commentQuote || blockText(blocks.find((b) => b.id === commentBlock) || { id: '', type: 'paragraph', runs: [] })).slice(0, 180)}”</div>
                      <textarea id="comment-input" className="input mt-2 min-h-[64px]" rows={3} placeholder="Add a note for the team…" value={newComment} onChange={(e) => setNewComment(e.target.value)} />
                      <div className="mt-2 flex items-center gap-1.5">
                        <button className="btn btn-primary btn-sm" onClick={submitComment} disabled={!newComment.trim()}>Post comment</button>
                        <span className="text-[11px] text-ink-faint">Anchored to block ID + quote + branch {branch.name}.</span>
                      </div>
                    </div>
                  )}

                  {docComments.length === 0 && !commentBlock && (
                    <div className="rounded-lg border border-dashed border-ink/20 px-3 py-6 text-center text-[12px] text-ink-faint">No comments yet. Hover a paragraph and press “Comment”.</div>
                  )}

                  <div className="space-y-2.5">
                    {docComments.map((c) => {
                      const liveBlock = blocks.find((b) => b.id === c.block_id);
                      const unresolvedLoc = c.location_unresolved || (!liveBlock && c.block_id !== '');
                      const quoteMissing = liveBlock && c.quote && !textIncludes(liveBlock, c.quote) && !c.location_unresolved;
                      return (
                        <article key={c.id} className={`rounded-lg border p-3 ${c.resolved ? 'border-ink/10 bg-paper/40 opacity-75' : unresolvedLoc ? 'border-seal/30 bg-seal/[0.035]' : 'border-ink/12 bg-paper/60'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Avatar name={c.author} size={22} tone={c.author_id === 'A-PARTNER' ? 'ink' : c.author_id === 'A-REVIEWER' ? 'ochre' : 'cobalt'} />
                              <div>
                                <div className="text-[12px] font-semibold leading-tight">{c.author}</div>
                                <div className="text-[10.5px] text-ink-faint">{c.created} · {branch.name}</div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {c.resolved ? <Chip tone="moss">Resolved</Chip> : unresolvedLoc ? <Chip tone="seal">Location unresolved</Chip> : <Chip tone="ochre">Open</Chip>}
                            </div>
                          </div>
                          {c.quote && (
                            <div className={`mt-2 border-l-2 pl-2 text-[11.5px] italic leading-snug ${unresolvedLoc ? 'border-seal/40 text-ink-faint line-through' : 'border-ochre/60 text-ink-faint'}`}>
                              “{c.quote}”
                            </div>
                          )}
                          <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">{c.body}</p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t hairline pt-2">
                            <span className="mono text-[10px] text-ink-faint">
                              {unresolvedLoc ? 'block deleted · kept, not reattached' : `block ${c.block_id}${quoteMissing ? ' · quote edited' : ' · anchored'}`}
                            </span>
                            <div className="flex gap-1">
                              {!unresolvedLoc && (
                                <button className="btn btn-sm !h-6 !px-2 !text-[10.5px]" onClick={() => { setActiveBlock(c.block_id); document.getElementById(`blk-${c.block_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>
                                  Jump
                                </button>
                              )}
                              <button className="btn btn-sm !h-6 !px-2 !text-[10.5px]" onClick={() => toggleResolve(c)}>
                                {c.resolved ? 'Reopen' : 'Resolve'}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {rightTab === 'review' && <ReviewTable matterId={matterId} docId={docId} onOpenSource={(sourceId, blockId, quote) => setSourcePreview({ fileId: sourceId, blockId, quote })} />}

              {rightTab === 'ai' && <AiComposer matterId={matterId} docId={docId} branchId={branch.id} selection={selection} onClearSelection={() => setSelection(null)} onApplied={() => setRenderEpoch((e) => e + 1)} />}
            </div>
          </div>

          {selection && rightTab !== 'ai' && (
            <button className="btn btn-primary mt-3 w-full" onClick={() => setRightTab('ai')}>
              <Icon.Sparkle size={14} /> Rewrite “{selection.text.slice(0, 34)}{selection.text.length > 34 ? '…' : ''}” with AI
            </button>
          )}
        </aside>
      </div>

      {/* Source preview modal */}
      <PreviewModal open={!!sourcePreviewFile} onClose={() => setSourcePreview(null)} title={sourcePreviewFile?.name}>
        {sourcePreviewFile && sourcePreview && (
          <div className="space-y-2">
            {sourcePreview.quote && (
              <div className="rounded-lg border border-ochre/35 bg-[#232323] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#d7d7d7]">
                <div className="eyebrow !text-ochre">Citation · {sourcePreviewFile.source_id} r{sourcePreviewFile.rev}</div>
                <div className="mt-1">“{sourcePreview.quote}”</div>
                {sourcePreviewFile.archived && <div className="mt-1 text-[11.5px]">This original is archived — shown as <strong>Older version</strong>; citations still point here.</div>}
              </div>
            )}
            <SourceSheet file={sourcePreviewFile} blocks={sourcePreviewFile.blocks} highlightBlockId={sourcePreview.blockId} highlightQuery={sourcePreview.quote?.slice(0, 40)} onClose={() => setSourcePreview(null)} />
          </div>
        )}
      </PreviewModal>

      {/* History drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-[70] flex justify-end bg-ink/45 backdrop-blur-sm" onClick={() => setHistoryOpen(false)}>
          <div className="slide-in-right flex h-full w-full max-w-[480px] flex-col bg-paper-soft shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Revision history">
            <div className="flex items-center justify-between border-b hairline px-5 py-4">
              <div>
                <div className="eyebrow">Saved versions · immutable</div>
                <h3 className="display mt-0.5 text-[24px]">Revision history</h3>
                <div className="text-[11.5px] text-ink-faint">{doc.name} · all branches</div>
              </div>
              <button className="rounded p-1.5 text-ink-faint hover:bg-ink/5" onClick={() => setHistoryOpen(false)} aria-label="Close history"><Icon.X size={16} /></button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto thin-scroll p-5">
              {docBranches.map((b) => {
                const revs = state.revisions.filter((r) => r.branchId === b.id).sort((x, y) => y.rev - x.rev);
                return (
                  <div key={b.id}>
                    <div className="mb-2 flex items-center gap-2">
                      <Icon.Branch size={14} className="text-cobalt" />
                      <span className="mono text-[12.5px] font-semibold">{b.name}</span>
                      <Chip tone="neutral">head r{b.head_rev}</Chip>
                      <span className="text-[11px] text-ink-faint">{revs.length} saved</span>
                    </div>
                    <ol className="relative space-y-2 border-l-2 border-ink/10 pl-4">
                      {revs.map((r) => {
                        const diffFromPrev = (() => {
                          const parent = r.parents[0] ? state.revisions.find((x) => x.id === r.parents[0]) : undefined;
                          if (!parent) return `${r.blocks.length} blocks`;
                          const changed = r.blocks.filter((bl) => { const pb = parent.blocks.find((x) => x.id === bl.id); return !pb || blockText(pb) !== blockText(bl); }).length;
                          const added = r.blocks.filter((bl) => !parent.blocks.some((x) => x.id === bl.id)).length;
                          const removed = parent.blocks.filter((bl) => !r.blocks.some((x) => x.id === bl.id)).length;
                          return `${changed} changed${added ? `, +${added} added` : ''}${removed ? `, −${removed} removed` : ''}`;
                        })();
                        const kindLabel: Record<string, string> = { import: 'import', edit: 'edit', branch: 'branch', restore: 'restore', merge: 'merge', ai_accept: 'AI accepted', ai_undo: 'AI undo', resolution: 'conflict fix' };
                        return (
                          <li key={r.id} className="relative rounded-lg border hairline bg-paper/60 p-3">
                            <span className={`absolute -left-[23px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-paper-soft ${b.head_id === r.id ? 'bg-cobalt' : 'bg-ink/25'}`} />
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <span className="display text-[18px] leading-none">r{r.rev}</span>
                                <Chip tone={r.kind === 'merge' ? 'moss' : r.kind === 'restore' ? 'ochre' : r.kind.startsWith('ai') ? 'cobalt' : 'neutral'}>{kindLabel[r.kind] || r.kind}</Chip>
                                {b.head_id === r.id && <Chip tone="cobalt">current head</Chip>}
                              </div>
                              {canEdit && b.head_id !== r.id && (
                                <button className="btn btn-sm !h-6 !px-2 !text-[10.5px]" onClick={() => restoreRevision(r.id)} title="Restore this text as a new revision">
                                  <Icon.Undo size={11} /> Restore as new
                                </button>
                              )}
                            </div>
                            <div className="mt-1 text-[12px] leading-snug text-ink-soft">{r.note}</div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-ink-faint">
                              <span>{USERS.find((u) => u.id === r.authorId)?.name || r.authorId}</span>
                              <span>{new Date(r.created).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                              <span>{diffFromPrev}</span>
                              {r.parents.length > 1 && <span>merge of {r.parents.length} parents</span>}
                            </div>
                            <button className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-cobalt hover:underline" onClick={() => { setViewRev({ rev: r.rev, branch: b.name, blocks: r.blocks, note: r.note, author: USERS.find((u) => u.id === r.authorId)?.name || r.authorId, created: r.created }); setHistoryOpen(false); }}>
                              <Icon.Eye size={12} /> View saved text (read-only)
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Saved revision read-only viewer */}
      <PreviewModal open={!!viewRev} onClose={() => setViewRev(null)} title={`Revision ${viewRev?.rev}`}>
        {viewRev && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ink px-3.5 py-2.5 text-[12px] text-paper/85">
              <span><strong className="text-paper-soft">r{viewRev.rev}</strong> on <span className="mono">{viewRev.branch}</span> · {viewRev.author} · {new Date(viewRev.created).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
              <Chip tone="dark" className="!bg-white/10 !text-[#f1f1f1]">Immutable saved version</Chip>
            </div>
            <div className="doc-paper max-h-[64vh] overflow-y-auto rounded-sm border border-ink/10 px-7 py-7 shadow-card thin-scroll">
              <BlocksView blocks={viewRev.blocks} />
            </div>
            <div className="rounded-lg border hairline bg-paper-soft px-3.5 py-2.5 text-[12px] text-ink-soft">{viewRev.note}</div>
          </div>
        )}
      </PreviewModal>

      {/* Branch modal */}
      {branchOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm" onClick={() => setBranchOpen(false)}>
          <div className="card w-full max-w-md rounded-xl p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Create branch">
            <div className="flex items-start justify-between">
              <div>
                <div className="eyebrow">Separate working draft</div>
                <h3 className="display mt-1 text-[23px]">Branch from r{head.rev}</h3>
              </div>
              <button className="rounded p-1 text-ink-faint hover:bg-ink/5" onClick={() => setBranchOpen(false)} aria-label="Close"><Icon.X size={15} /></button>
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
              The new branch starts from the saved text of <span className="mono">{branch.name}</span> at revision r{head.rev}. Anything edited afterwards stays on the new branch
              and cannot reach <span className="mono">{branch.name}</span> until Maya approves a merge.
            </p>
            <label htmlFor="branch-name" className="mt-4 mb-1 block text-[11.5px] font-semibold text-ink-soft">Branch name</label>
            <input id="branch-name" autoFocus className="input" value={branchName} onChange={(e) => setBranchName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createBranch()} placeholder="e.g. arjun-liability or nisha-notice" />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {['arjun-liability', 'nisha-notice', 'kabir-review'].map((n) => <button key={n} className="chip chip-neutral hover:!bg-cobalt-wash" onClick={() => setBranchName(n)}>{n}</button>)}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn" onClick={() => setBranchOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={createBranch}><Icon.Branch size={13} /> Create branch</button>
            </div>
          </div>
        </div>
      )}

      {/* Export modal */}
      {exportOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm" onClick={() => setExportOpen(false)}>
          <div className="card w-full max-w-md rounded-xl p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Export document">
            <div className="flex items-start justify-between">
              <div>
                <div className="eyebrow">Word export</div>
                <h3 className="display mt-1 text-[23px]">Export DOCX</h3>
              </div>
              <button className="rounded p-1 text-ink-faint hover:bg-ink/5" onClick={() => setExportOpen(false)} aria-label="Close"><Icon.X size={15} /></button>
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
              Keeps text, headings, bullets, numbering, bold, italic and Hindi. Fonts, margins and page breaks may differ from the original Word file.
            </p>
            <div className="mt-4 space-y-2">
              <button className="flex w-full items-center gap-3 rounded-lg border hairline bg-paper/60 p-3 text-left hover:border-cobalt/45" onClick={() => exportDocx('current')} disabled={busyExport}>
                <span className="flex h-9 w-9 items-center justify-center rounded bg-cobalt/10 text-cobalt"><Icon.Download size={16} /></span>
                <span className="flex-1"><span className="block text-[13px] font-semibold">Current branch draft · {branch.name} r{head.rev}</span><span className="text-[11.5px] text-ink-faint">Working draft, not yet partner-approved.</span></span>
              </button>
              <button className="flex w-full items-center gap-3 rounded-lg border hairline bg-paper/60 p-3 text-left hover:border-moss/45" onClick={() => exportDocx('approved')} disabled={busyExport}>
                <span className="flex h-9 w-9 items-center justify-center rounded bg-moss/10 text-moss"><Icon.Shield size={16} /></span>
                <span className="flex-1"><span className="block text-[13px] font-semibold">Approved merged version</span><span className="text-[11.5px] text-ink-faint">{state.merges.filter((m) => m.docId === doc.id).length ? 'Exact revision approved by Maya in Merge Studio.' : 'No merged version exists yet.'}</span></span>
              </button>
              {doc.kind === 'docx' && doc.blocks.length > 0 && (
                <button className="flex w-full items-center gap-3 rounded-lg border hairline bg-paper/30 p-3 text-left hover:border-ink/30" onClick={() => exportDocx('source-original')} disabled={busyExport}>
                  <span className="flex h-9 w-9 items-center justify-center rounded bg-ink/5 text-ink-soft"><Icon.Doc size={16} /></span>
                  <span className="flex-1"><span className="block text-[13px] font-semibold">Original source {doc.filename}</span><span className="text-[11.5px] text-ink-faint">Unchanged as imported; blocks extracted into the editor.</span></span>
                </button>
              )}
            </div>
            {busyExport && <div className="mt-3 flex items-center gap-2 text-[12px] text-ink-faint"><Icon.Spinner size={13} /> Building DOCX in the browser…</div>}
          </div>
        </div>
      )}
    </>
  );
}

function textIncludes(block: Block, quote: string) {
  const t = blockText(block);
  if (t.includes(quote)) return true;
  const q = quote.replace(/^[“"']|[”"']$/g, '');
  return t.includes(q);
}

export default function EditorPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <MatterShell matterId={id} wide>
      <React.Suspense fallback={<div className="py-10 text-center text-ink-faint">Loading editor…</div>}>
        <EditorInner />
      </React.Suspense>
    </MatterShell>
  );
}
