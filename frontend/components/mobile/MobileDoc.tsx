'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSamhita } from '@/lib/store';
import { Block, BlockType, Comment, SeedFile, USERS, blockText } from '@/lib/demo';
import { exportBlocksAsDocx } from '@/lib/docx';
import { SourceSheet } from '@/components/DocPreview';
import { Selection } from '@/components/AiComposer';
import { Icon } from '@/components/icons';
import { Avatar, Chip } from '@/components/Shell';
import { MobileSheet } from './MobileSheet';
import { SaveChip } from './MobileSync';
import { MobileReview } from './MobileReview';
import { OutboxEntry, outboxFor, queueEdit, readOutbox, reconcileOutbox, removeOutboxEntry } from '@/lib/mobile-outbox';

type SaveState = 'saved' | 'saving' | 'dirty' | 'offline' | 'queued' | 'denied';
type PaneTab = 'read' | 'sources' | 'comments' | 'review';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const TYPE_SHORT: { type: BlockType; label: string }[] = [
  { type: 'paragraph', label: 'P' },
  { type: 'heading', label: 'H' },
  { type: 'bullet', label: '•' },
  { type: 'numbered', label: '1.' },
  { type: 'title', label: 'T' },
];

export function MobileDoc({
  matterId,
  docId,
  branchId,
  selection,
  onPickDoc,
  onBranch,
  onSelect,
  onOpenAi,
  onOpenReview,
  onOpenMerge,
}: {
  matterId: string;
  docId: string;
  branchId: string;
  selection: Selection;
  onPickDoc: (id: string) => void;
  onBranch: (id: string) => void;
  onSelect: (s: Selection) => void;
  onOpenAi: (s: Selection) => void;
  onOpenReview: () => void;
  onOpenMerge: () => void;
}) {
  const { state, user, getDoc, branchHead, saveRevision, updateState, logActivity, toast, roleIn, isMember, getMatter } = useSamhita();
  const matter = getMatter(matterId);
  const role = roleIn(matterId);
  const canEdit = (role === 'partner' || role === 'editor') && isMember(matterId);

  const docs = useMemo(() => state.files.filter((f) => f.matter_id === matterId && f.kind === 'docx' && f.source_id !== 'FOLDER'), [state.files, matterId]);
  const doc = getDoc(docId) || docs[0];
  const docBranches = useMemo(() => state.branches.filter((b) => b.doc_id === doc?.id), [state.branches, doc?.id]);
  const branch = docBranches.find((b) => b.id === branchId) || docBranches.find((b) => b.name === 'main') || docBranches[0];
  const head = branch ? branchHead(branch.id) : undefined;

  const [blocks, setBlocks] = useState<Block[]>([]);
  const [revId, setRevId] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [pane, setPane] = useState<PaneTab>('read');
  const [sheet, setSheet] = useState<null | 'doc' | 'branch' | 'export' | 'history' | 'source' | 'newBranch'>(null);
  const [sourcePreview, setSourcePreview] = useState<{ fileId: string; blockId?: string; quote?: string } | null>(null);
  const [conflict, setConflict] = useState<OutboxEntry | null>(null);
  const [queued, setQueued] = useState(false);
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [branchName, setBranchName] = useState('');
  const [denied, setDenied] = useState(false);

  const blocksRef = useRef<Block[]>([]);
  blocksRef.current = blocks;
  const savedRevRef = useRef('');
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseBlocksRef = useRef<Block[]>([]);
  const prevBranchRef = useRef(branch?.id);

  const myMembership = state.team.find((t) => t.matter_id === matterId && t.user_id === user?.id && t.status === 'Active');
  const isMemberNow = !!myMembership;

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);

  // Load branch head, or a pending offline edit for this branch.
  useEffect(() => {
    if (!branch || !head) return;
    const pending = outboxFor(branch.id);
    if (pending && pending.blocks?.length) {
      setBlocks(clone(pending.blocks));
      blocksRef.current = clone(pending.blocks);
      baseBlocksRef.current = clone(pending.baseBlocks);
      setRevId(pending.baseRevId);
      savedRevRef.current = pending.baseRevId;
      setQueued(true);
      setSaveState(navigator.onLine ? 'dirty' : 'queued');
      return;
    }
    setBlocks(clone(head.blocks));
    blocksRef.current = clone(head.blocks);
    baseBlocksRef.current = clone(head.blocks);
    setRevId(head.id);
    savedRevRef.current = head.id;
    setQueued(false);
    setSaveState('saved');
    setEditingId(null);
  }, [branch?.id, head?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switching branch or doc abandons an open inline editor.
  useEffect(() => {
    if (prevBranchRef.current !== branch?.id) {
      prevBranchRef.current = branch?.id;
      setEditingId(null);
      setPane('read');
    }
  }, [branch?.id]);

  const confirmSave = useCallback(
    (nextBlocks: Block[], note: string, kind?: Parameters<typeof saveRevision>[0]['kind']) => {
      if (!branch || !doc) return false;
      const still = state.team.find((t) => t.matter_id === matterId && t.user_id === user?.id && t.status === 'Active');
      const r = roleIn(matterId);
      if (!still || (r !== 'partner' && r !== 'editor')) {
        setSaveState('denied');
        setDenied(true);
        removeOutboxEntry(`ob-${branch.id}`);
        toast({ tone: 'bad', title: 'Edit not saved', body: still ? 'Your role cannot edit this matter.' : 'Access removed — the server rejected this save. Your unsent text stays in this tab only.' });
        return false;
      }
      setSaveState('saving');
      const rev = saveRevision({ branchId: branch.id, blocks: nextBlocks, note, kind: kind || 'edit' });
      if (!rev) { setSaveState('dirty'); return false; }
      setRevId(rev.id);
      savedRevRef.current = rev.id;
      baseBlocksRef.current = clone(nextBlocks);
      setQueued(false);
      setSaveState('saved');
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [branch?.id, doc?.id, matterId, user?.id],
  );

  const flushOutbox = useCallback(() => {
    if (!branch || !doc || !navigator.onLine) return;
    const pending = outboxFor(branch.id);
    if (!pending) {
      setQueued(false);
      setSaveState('saved');
      return;
    }
    const still = state.team.find((t) => t.matter_id === matterId && t.user_id === user?.id && t.status === 'Active');
    if (!still) { setSaveState('denied'); setDenied(true); return; }
    const headNow = branchHead(branch.id);
    const serverBlocks = headNow?.blocks || [];
    const myBlocks = blocksRef.current;
    if (headNow && headNow.id !== pending.baseRevId) {
      const res = reconcileOutbox(pending.baseBlocks, serverBlocks, myBlocks);
      if (res.conflicts.length) {
        setConflict({ ...pending, baseBlocks: pending.baseBlocks });
        setSaveState('dirty');
        return;
      }
      setBlocks(res.blocks);
      blocksRef.current = res.blocks;
      if (confirmSave(res.blocks, `${pending.note} (merged on reconnect)`)) {
        removeOutboxEntry(pending.id);
        toast({ tone: 'ok', title: 'Offline edit synced', body: 'Non-overlapping changes combined with the newer saved draft.' });
      }
      return;
    }
    if (confirmSave(myBlocks, `${pending.note} (queued offline, synced on reconnect)`)) {
      removeOutboxEntry(pending.id);
      toast({ tone: 'ok', title: 'Offline edit synced', body: 'The queued change was saved as a new revision.' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch?.id, doc?.id, matterId, user?.id, confirmSave]);

  // Reconnect → flush the queued edit.
  useEffect(() => {
    if (online && queued) flushOutbox();
    if (!online && queued) setSaveState('queued');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const scheduleSave = useCallback(
    (nextBlocks: Block[], note: string) => {
      if (!branch || !doc) return;
      if (!canEdit || !isMemberNow) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (!navigator.onLine) {
        queueEdit({
          id: `ob-${branch.id}`,
          matterId,
          docId: doc.id,
          branchId: branch.id,
          baseRevId: savedRevRef.current || head?.id || '',
          baseBlocks: baseBlocksRef.current,
          blocks: nextBlocks,
          note,
          at: Date.now(),
        });
        setQueued(true);
        setSaveState('queued');
        return;
      }
      setSaveState('saving');
      saveTimer.current = setTimeout(() => {
        if (!navigator.onLine) {
          queueEdit({
            id: `ob-${branch.id}`,
            matterId,
            docId: doc.id,
            branchId: branch.id,
            baseRevId: savedRevRef.current || head?.id || '',
            baseBlocks: baseBlocksRef.current,
            blocks: blocksRef.current,
            note,
            at: Date.now(),
          });
          setQueued(true);
          setSaveState('queued');
          return;
        }
        setTimeout(() => {
          confirmSave(blocksRef.current, note);
        }, 220);
      }, 650);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [branch?.id, doc?.id, canEdit, isMemberNow, online],
  );

  useEffect(() => {
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, []);

  const applyEdit = (nextBlocks: Block[], note = 'Autosave') => {
    if (!canEdit || !isMemberNow) {
      if (!isMemberNow) { setDenied(true); setSaveState('denied'); }
      return;
    }
    setBlocks(nextBlocks);
    blocksRef.current = nextBlocks;
    scheduleSave(nextBlocks, note);
  };

  const saveNow = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (!canEdit || !isMemberNow) return;
    if (!navigator.onLine) {
      if (branch && doc) {
        queueEdit({ id: `ob-${branch.id}`, matterId, docId: doc.id, branchId: branch.id, baseRevId: savedRevRef.current || head?.id || '', baseBlocks: baseBlocksRef.current, blocks: blocksRef.current, note: 'Manual save', at: Date.now() });
        setQueued(true); setSaveState('queued');
      }
      return;
    }
    confirmSave(blocksRef.current, 'Manual save');
  };

  const startEdit = (b: Block) => {
    if (!canEdit) return;
    if (!isMemberNow) { setDenied(true); setSaveState('denied'); return; }
    setEditingId(b.id);
    setEditDraft(blockText(b));
  };

  const commitEdit = (b: Block, close = true) => {
    if (!editingId) return;
    const text = editDraft;
    if (text !== blockText(b)) {
      const next = blocksRef.current.map((x) => (x.id === b.id ? { ...x, runs: [{ text }] } : x));
      applyEdit(next, 'Edit');
    }
    if (close) setEditingId(null);
  };

  const changeType = (id: string, type: BlockType) => {
    const next = blocksRef.current.map((x) => (x.id === id ? { ...x, type } : x));
    applyEdit(next, 'Formatting');
  };

  const addBlockAfter = (afterId: string | null) => {
    if (!canEdit) return;
    const id = `b-new-${Date.now().toString(36)}`;
    const arr = [...blocksRef.current];
    const i = afterId ? arr.findIndex((b) => b.id === afterId) : arr.length - 1;
    arr.splice(i + 1, 0, { id, type: 'paragraph', runs: [{ text: '' }] });
    applyEdit(arr, 'Added paragraph');
    setEditingId(id);
    setEditDraft('');
  };

  const deleteBlock = (b: Block) => {
    if (!canEdit) return;
    const next = blocksRef.current.filter((x) => x.id !== b.id);
    applyEdit(next, `Deleted block ${b.id}`);
    const attached = state.comments.filter((c) => c.doc_id === doc?.id && c.block_id === b.id && !c.resolved);
    if (attached.length) {
      updateState((prev) => ({ ...prev, comments: prev.comments.map((c) => (c.block_id === b.id && c.doc_id === doc?.id ? { ...c, location_unresolved: true } : c)) }));
      toast({ tone: 'warn', title: 'Comment kept, location unresolved', body: 'The comment stays in the list and is not reattached to other text.' });
    }
    if (editingId === b.id) setEditingId(null);
  };

  const createBranch = () => {
    if (!canEdit || !doc || !branch || !head || !user) return;
    const name = branchName.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    if (!name) { toast({ tone: 'warn', title: 'Name the branch', body: 'Use a short draft name, e.g. arjun-liability.' }); return; }
    if (docBranches.some((b) => b.name === name)) { toast({ tone: 'bad', title: 'Branch name exists', body: 'Pick a different name.' }); return; }
    const nbId = `br-${doc.id}-${name}-${Date.now().toString(36)}`;
    updateState((prev) => ({
      ...prev,
      branches: [
        ...prev.branches,
        {
          id: nbId, doc_id: doc.id, name, head_rev: head.rev, parent_rev: head.rev, author_id: user.id, state: 'Draft' as const,
          updated: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
          note: `Branched from ${branch.name} at r${head.rev}.`, base_branch: branch.name, head_id: head.id,
        },
      ],
    }));
    logActivity(matterId, 'Branch created', `${name} branched from ${branch.name} at saved revision r${head.rev}.`, 'edit');
    setSheet(null);
    setBranchName('');
    onBranch(nbId);
    toast({ tone: 'ok', title: `Branch “${name}” created`, body: `Starts from saved revision r${head.rev}.` });
  };

  // ---------- Comments ----------
  const docComments = useMemo(() => state.comments.filter((c) => c.doc_id === doc?.id), [state.comments, doc?.id]);
  const openComments = docComments.filter((c) => !c.resolved);

  const submitComment = () => {
    if (!commentFor || !commentText.trim() || !user || !doc) return;
    const blk = blocksRef.current.find((b) => b.id === commentFor) || head?.blocks.find((b) => b.id === commentFor);
    const c: Comment = {
      id: `c-${Date.now()}`,
      doc_id: doc.id,
      block_id: commentFor,
      quote: blk ? blockText(blk).slice(0, 120) : '',
      author: user.name,
      author_id: user.id,
      body: commentText.trim(),
      created: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
      resolved: false,
    };
    updateState((prev) => ({ ...prev, comments: [...prev.comments, c] }));
    logActivity(matterId, 'Comment added', `On block ${commentFor} in ${branch?.name}.`, 'comment');
    setCommentText('');
    setCommentFor(null);
    toast({ tone: 'ok', title: 'Comment added', body: 'Anchored to the block ID and quoted text.' });
  };

  const toggleResolve = (c: Comment) => {
    updateState((prev) => ({ ...prev, comments: prev.comments.map((x) => (x.id === c.id ? { ...x, resolved: !x.resolved } : x)) }));
    logActivity(matterId, c.resolved ? 'Comment reopened' : 'Comment resolved', `On block ${c.block_id || 'unresolved'} in ${branch?.name}.`, 'comment');
  };

  // ---------- Selection capture (native long-press selection in read mode) ----------
  const rootRef = useRef<HTMLDivElement>(null);
  const captureSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (!text) return;
    let node: Node | null = sel.getRangeAt(0).commonAncestorContainer;
    let el: HTMLElement | null = null;
    while (node && node !== rootRef.current) {
      if (node.nodeType === 1 && (node as HTMLElement).dataset.blockId) { el = node as HTMLElement; break; }
      node = node.parentNode;
    }
    if (!el) return;
    const blockId = el.dataset.blockId!;
    const raw = el.textContent || '';
    let start = raw.indexOf(text);
    if (start < 0) start = 0;
    onSelect({ blockId, start, end: start + text.length, text });
  };

  if (!matter || !doc || !branch || !head) {
    return (
      <div className="card rounded-2xl p-6 text-center">
        <Icon.Doc size={22} className="mx-auto text-ink-faint" />
        <h2 className="display mt-3 text-[22px]">No editable agreement here</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-faint">This matter has files and PDFs but no editable draft yet. Open Merge or the desktop Files view.</p>
        <button className="btn btn-primary mt-4" onClick={onOpenMerge}>Open Merge Studio</button>
      </div>
    );
  }

  const sl: Record<SaveState, string> = {
    saved: 'Saved',
    saving: 'Saving…',
    dirty: 'Queued · will sync',
    offline: 'Offline',
    queued: 'Offline · 1 edit queued',
    denied: 'Not saved — access removed',
  };

  const commentBlocks = new Set(blocks.filter((b) => openComments.some((c) => c.block_id === b.id && !c.location_unresolved)).map((b) => b.id));
  const pendingAi = state.ai.filter((r) => r.docId === doc.id && r.branchId === branch.id && ['waiting_review', 'running', 'queued'].includes(r.status)).length;
  const sourceFile = sourcePreview ? state.files.find((f) => f.id === sourcePreview.fileId) : null;
  const matterFiles = state.files.filter((f) => f.matter_id === matterId && f.source_id !== 'FOLDER');
  const reviewerLike = role === 'invited_reviewer';

  return (
    <div className="space-y-3">
      {/* Document + branch picker strip */}
      <div className="m-pill-row justify-between">
        <button className="m-pill-btn min-w-0 flex-1 !justify-start" onClick={() => setSheet('doc')} aria-label="Switch document">
          <Icon.Doc size={14} className="shrink-0 text-cobalt" />
          <span className="truncate">{doc.name}</span>
          <Icon.ChevronDown size={13} className="shrink-0 text-ink-faint" />
        </button>
        <span className="h-6 w-px bg-ink/10" aria-hidden />
        <button className="m-pill-btn shrink-0" onClick={() => setSheet('branch')} aria-label="Switch branch">
          <Icon.Branch size={14} className="text-cobalt" />
          <span className="max-w-[92px] truncate">{branch.name}</span>
          <span className="m-label">r{head.rev}</span>
          <Icon.ChevronDown size={13} className="text-ink-faint" />
        </button>
      </div>

      {/* Sync / save row */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border hairline bg-paper-soft px-3 py-2.5">
        <SaveChip state={saveState} label={sl[saveState]} />
        <Chip tone={branch.state === 'Approved' ? 'moss' : branch.state === 'Merged' ? 'dark' : branch.state === 'In Review' ? 'cobalt' : branch.state === 'Changes Requested' ? 'seal' : 'neutral'}>{branch.state}</Chip>
        <div className="ml-auto flex items-center gap-1.5">
          {queued && online && (
            <button className="btn btn-sm" onClick={flushOutbox}><Icon.Refresh size={13} /> Sync now</button>
          )}
          {saveState !== 'saved' && canEdit && (
            <button className="btn btn-sm" onClick={saveNow} disabled={saveState === 'saving' || saveState === 'denied'}>Save</button>
          )}
          <button className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-soft hover:bg-ink/5" onClick={() => setSheet('export')} aria-label="Export document">
            <Icon.Download size={17} />
          </button>
          <button className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-soft hover:bg-ink/5" onClick={() => setSheet('history')} aria-label="Revision history">
            <Icon.Clock size={17} />
          </button>
        </div>
      </div>

      {!online && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-seal/30 bg-[#1d1d1d] px-3.5 py-3 text-[12.5px] leading-snug text-seal" role="status">
          <Icon.Offline size={16} className="mt-0.5 shrink-0" />
          <span><strong>You are offline.</strong> {queued ? '1 edit is queued in this browser. It syncs and reconciles when the connection returns.' : 'Edits you make are queued locally and sync when the connection returns.'}</span>
        </div>
      )}
      {denied && (
        <div className="flex items-start gap-2.5 rounded-2xl border-2 border-seal/35 bg-[#1d1d1d] px-3.5 py-3 text-[12.5px] leading-snug text-seal" role="alert">
          <Icon.Shield size={16} className="mt-0.5 shrink-0" />
          <span><strong>Access removed — edits are not saved.</strong> New reads, writes and live updates are blocked. Text typed here was kept locally and was not sent.</span>
        </div>
      )}

      {/* Segmented pane pills (Maison Levain pill row) */}
      <div className="m-pill-row !gap-1" role="tablist" aria-label="Document panes">
        {([
          ['read', 'Read', Icon.Edit],
          ['sources', 'Sources', Icon.Link],
          ['comments', `Notes${openComments.length ? ` ${openComments.length}` : ''}`, Icon.Comment],
          ['review', 'Review', Icon.Check],
        ] as [PaneTab, string, React.ComponentType<{ size?: number }>][]).map(([k, label, I]) => (
          <button key={k} role="tab" aria-selected={pane === k} className="m-pill-btn min-w-0 flex-1 !px-2" onClick={() => setPane(k)}>
            <I size={14} /> <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* ---------- READ / EDIT ---------- */}
      {pane === 'read' && (
        <>
          {!canEdit && (
            <div className="flex items-start gap-2 rounded-xl border border-ochre/30 bg-ochre/[0.07] px-3 py-2.5 text-[12px] leading-snug text-[#d7d7d7]">
              <Icon.Eye size={14} className="mt-0.5 shrink-0" />
              {reviewerLike ? 'Invited reviewer: read, select text for AI, comment and resolve. Editing is disabled.' : 'Read-only for your role.'}
            </div>
          )}

          <section className="overflow-hidden rounded-2xl border hairline bg-paper-deep/60 shadow-card">
            <div className="flex items-center justify-between gap-2 border-b hairline bg-paper-soft px-3.5 py-2">
              <span className="m-label truncate">Draft · {doc.filename} · source r{doc.rev}</span>
              <span className="m-label shrink-0">{blocks.length} blocks</span>
            </div>
            <div className="doc-paper px-2.5 py-5 sm:px-4">
              <div ref={rootRef} className="m-mask-in space-y-0.5" onTouchEnd={captureSelection} onMouseUp={captureSelection} aria-label="Draft reader">
                {blocks.map((b, idx) => {
                  const text = blockText(b);
                  const isEditing = editingId === b.id;
                  const isFooter = idx === blocks.length - 1 && b.type === 'paragraph';
                  const isMeta = idx === 0;
                  const hasComment = commentBlocks.has(b.id);
                  const cls =
                    b.type === 'title'
                      ? 'display text-[27px] leading-[1.12] text-ink'
                      : b.type === 'heading'
                        ? 'display text-[19px] leading-snug text-ink'
                        : isMeta
                          ? 'mono text-[10.5px] uppercase tracking-[0.08em] text-ink-faint'
                          : isFooter
                            ? 'text-[13px] italic leading-[1.7] text-ink-faint'
                            : 'text-[15.5px] leading-[1.7] text-ink-soft';
                  const bullets = bulletsFor(blocks, idx, b.type);
                  return (
                    <div key={b.id} id={`mblk-${b.id}`} className="doc-block" data-commented={hasComment || undefined} data-selected={selection?.blockId === b.id || undefined}>
                      {isEditing ? (
                        <div className="space-y-2 py-1">
                          <textarea
                            className="m-inline-edit"
                            autoFocus
                            value={editDraft}
                            rows={Math.max(2, Math.ceil(editDraft.length / 38))}
                            onChange={(e) => setEditDraft(e.target.value)}
                            aria-label={`Edit block ${b.id}`}
                            onFocus={(e) => { const el = e.currentTarget; el.style.height = 'auto'; el.style.height = `${Math.min(260, el.scrollHeight)}px`; }}
                            onInput={(e) => { const el = e.currentTarget; el.style.height = 'auto'; el.style.height = `${Math.min(260, el.scrollHeight)}px`; }}
                          />
                          <div className="flex flex-wrap items-center gap-1.5">
                            {TYPE_SHORT.map((t) => (
                              <button
                                key={t.type}
                                className={`btn btn-sm ${b.type === t.type ? '!border-cobalt !bg-cobalt-wash !text-cobalt-deep' : ''}`}
                                onClick={() => changeType(b.id, t.type)}
                                aria-label={`Set block type ${t.label}`}
                                aria-pressed={b.type === t.type}
                              >
                                {t.label}
                              </button>
                            ))}
                            <button className="btn btn-sm !text-seal" onClick={() => deleteBlock(b)} aria-label="Delete block"><Icon.Trash size={13} /></button>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button className="btn btn-sm btn-primary" onClick={() => commitEdit(b)}><Icon.Check size={13} /> Done</button>
                            <button
                              className="btn btn-sm"
                              onClick={() => { commitEdit(b, false); setEditingId(null); onOpenAi({ blockId: b.id, start: 0, end: editDraft.length, text: editDraft }); }}
                            >
                              <Icon.Sparkle size={13} /> Rewrite with AI
                            </button>
                            <button className="btn btn-sm" onClick={() => { setEditingId(null); }}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2">
                          <div
                            data-block-id={b.id}
                            className={`${cls} min-w-0 flex-1 ${canEdit ? 'cursor-text' : ''}`}
                            onClick={() => { if (canEdit) startEdit(b); }}
                            role={canEdit ? 'button' : undefined}
                            tabIndex={canEdit ? 0 : undefined}
                            onKeyDown={(e) => { if (canEdit && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); startEdit(b); } }}
                            style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                          >
                            {b.type === 'bullet' && <span className="mr-2 inline-block select-none font-bold text-cobalt" aria-hidden>•</span>}
                            {b.type === 'numbered' && <span className="mono mr-2 inline-block select-none text-[13px] font-semibold text-cobalt" aria-hidden>{bullets}.</span>}
                            {b.runs.map((r, ri) => {
                              if (r.italic) return <em key={ri}>{r.text}</em>;
                              if (r.bold) return <strong key={ri} className="font-semibold text-ink">{r.text}</strong>;
                              return <React.Fragment key={ri}>{r.text}</React.Fragment>;
                            })}
                          </div>
                          {canEdit && (
                            <button
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-faint hover:bg-ink/5"
                              onClick={(e) => { e.stopPropagation(); setCommentFor(b.id); setCommentText(''); setPane('comments'); }}
                              aria-label="Comment on this paragraph"
                            >
                              <Icon.Comment size={15} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {canEdit && (
                <button className="btn mt-4 w-full" onClick={() => addBlockAfter(blocks[blocks.length - 1]?.id || null)}>
                  <Icon.Plus size={15} /> Add paragraph
                </button>
              )}
            </div>
          </section>

          {selection && (
            <div className="fade-up sticky bottom-24 z-30 flex items-center gap-2 rounded-2xl border border-cobalt/30 bg-cobalt-wash px-3 py-2.5 shadow-lift">
              <div className="min-w-0 flex-1">
                <div className="m-label !text-cobalt">Selection ready</div>
                <div className="truncate text-[12.5px] font-medium text-cobalt-deep">“{selection.text}”</div>
              </div>
              <button className="btn btn-sm btn-primary shrink-0" onClick={() => onOpenAi(selection)}><Icon.Sparkle size={13} /> Rewrite</button>
              <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-cobalt-deep" onClick={() => onSelect(null)} aria-label="Clear selection"><Icon.X size={16} /></button>
            </div>
          )}

          <div className="card rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="eyebrow">AI composer</div>
                <div className="mt-0.5 text-[12.5px] text-ink-soft">{pendingAi ? `${pendingAi} request${pendingAi > 1 ? 's' : ''} awaiting review` : 'Rewrite a selected paragraph'}</div>
              </div>
              <button className="btn btn-sm" onClick={() => onOpenAi(selection)}><Icon.Sparkle size={13} /> Open AI</button>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-ink-faint">Tap a paragraph to edit, or select text in the reader (long-press) and press Rewrite. Queued → running → proposal → accept/reject states mirror desktop.</p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button className="btn" onClick={onOpenReview}><Icon.Check size={14} /> Review table</button>
            <button className="btn" onClick={onOpenMerge}><Icon.Merge size={14} /> Merge Studio</button>
          </div>
        </>
      )}

      {/* ---------- SOURCES ---------- */}
      {pane === 'sources' && (
        <div className="space-y-3">
          <div className="space-y-2">
            <div className="eyebrow">Evidence beside the draft</div>
            <p className="text-[12px] leading-relaxed text-ink-faint">Open the uploaded source behind any value. Originals are never rewritten; archived files stay reachable and labelled “Older version”.</p>
          </div>
          <div className="m-stagger space-y-2.5">
            {matterFiles.map((f) => {
              const linked = f.id === doc.id || f.source_id === doc.source_id;
              return (
                <button
                  key={f.id}
                  className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${linked ? 'border-cobalt/35 bg-paper-soft' : 'border-ink/10 bg-paper-soft/70'}`}
                  onClick={() => { setSourcePreview({ fileId: f.id }); setSheet('source'); }}
                >
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${f.kind === 'pdf' ? 'bg-seal/10 text-seal' : 'bg-cobalt/10 text-cobalt'}`}><Icon.Doc size={17} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13.5px] font-semibold">{f.name}</span>
                      {f.status !== 'Current' && <Chip tone="ochre">{f.status}</Chip>}
                      {f.id === doc.id && <Chip tone="cobalt">this draft</Chip>}
                    </span>
                    <span className="mt-1 block truncate text-[11.5px] text-ink-faint">{f.folder} · {f.source_id} r{f.rev} · {f.issued}</span>
                    <span className="mt-1 block line-clamp-2 text-[11.5px] leading-snug text-ink-soft">{f.summary}</span>
                  </span>
                  <Icon.Eye size={16} className="mt-2 shrink-0 text-ink-faint" />
                </button>
              );
            })}
          </div>
          <div className="rounded-2xl border hairline bg-paper-soft px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-soft">
            <strong>Hidden when archived:</strong> citations keep opening the original and show <Chip tone="ochre">Older version</Chip>. If it cannot be opened, the citation reads <Chip tone="seal">Source unavailable</Chip> instead of retargeting to a newer draft.
          </div>
        </div>
      )}

      {/* ---------- COMMENTS ---------- */}
      {pane === 'comments' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="eyebrow">Comments on this document</div>
            <span className="m-label">{openComments.length} open · {docComments.filter((c) => c.resolved).length} resolved</span>
          </div>
          {commentFor && (
            <div className="fade-up rounded-2xl border border-cobalt/30 bg-cobalt/[0.045] p-3.5">
              <div className="text-[12.5px] font-semibold text-cobalt-deep">New comment on block <span className="mono">{commentFor}</span></div>
              <textarea className="input mt-2" rows={3} placeholder="Add a note for the team…" value={commentText} onChange={(e) => setCommentText(e.target.value)} aria-label="Comment text" />
              <div className="mt-2 flex items-center gap-2">
                <button className="btn btn-primary btn-sm" onClick={submitComment} disabled={!commentText.trim()}>Post comment</button>
                <button className="btn btn-sm" onClick={() => { setCommentFor(null); setCommentText(''); }}>Cancel</button>
              </div>
            </div>
          )}
          {docComments.length === 0 && (
            <div className="rounded-2xl border border-dashed border-ink/20 px-4 py-8 text-center text-[12.5px] text-ink-faint">
              No comments yet. Tap the note icon beside a paragraph in Reader to anchor one.
            </div>
          )}
          <div className="space-y-2.5">
            {docComments.map((c) => {
              const liveBlock = blocks.find((b) => b.id === c.block_id);
              const unresolvedLoc = c.location_unresolved || (!liveBlock && c.block_id !== '');
              return (
                <article key={c.id} className={`rounded-2xl border p-3.5 ${c.resolved ? 'border-ink/10 bg-paper-soft/60 opacity-75' : unresolvedLoc ? 'border-seal/30 bg-seal/[0.035]' : 'border-ink/12 bg-paper-soft'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Avatar name={c.author} size={26} tone={c.author_id === 'A-PARTNER' ? 'ink' : c.author_id === 'A-REVIEWER' ? 'ochre' : 'cobalt'} />
                      <div>
                        <div className="text-[12.5px] font-semibold leading-tight">{c.author}</div>
                        <div className="text-[10.5px] text-ink-faint">{c.created} · {branch.name}</div>
                      </div>
                    </div>
                    {c.resolved ? <Chip tone="moss">Resolved</Chip> : unresolvedLoc ? <Chip tone="seal">Location unresolved</Chip> : <Chip tone="ochre">Open</Chip>}
                  </div>
                  {c.quote && (
                    <div className={`mt-2 border-l-2 pl-2 text-[11.5px] italic leading-snug ${unresolvedLoc ? 'border-seal/40 text-ink-faint line-through' : 'border-ochre/60 text-ink-faint'}`}>“{c.quote}”</div>
                  )}
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{c.body}</p>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t hairline pt-2">
                    <span className="m-label truncate">{unresolvedLoc ? 'block deleted · kept, not reattached' : `block ${c.block_id}`}</span>
                    <div className="flex gap-1.5">
                      {!unresolvedLoc && (
                        <button className="btn btn-sm" onClick={() => { setPane('read'); setTimeout(() => document.getElementById(`mblk-${c.block_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); }}>Jump</button>
                      )}
                      <button className="btn btn-sm" onClick={() => toggleResolve(c)}>{c.resolved ? 'Reopen' : 'Resolve'}</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* ---------- REVIEW TABLE ---------- */}
      {pane === 'review' && (
        <MobileReview
          matterId={matterId}
          docId={doc.id}
          onOpenSource={(sourceId, blockId, quote) => { setSourcePreview({ fileId: sourceId, blockId, quote }); setSheet('source'); }}
        />
      )}

      {/* ---------- Sheets ---------- */}
      <MobileSheet open={sheet === 'doc'} onClose={() => setSheet(null)} title="Documents" subtitle={`${docs.length} editable drafts in this matter`}>
        <div className="space-y-2.5">
          {docs.map((d) => (
            <button
              key={d.id}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left ${d.id === doc.id ? 'border-cobalt bg-cobalt-wash/60' : 'border-ink/12 bg-paper-soft'}`}
              onClick={() => { onPickDoc(d.id); setSheet(null); }}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-cobalt/10 text-cobalt"><Icon.Doc size={17} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold">{d.name}</span>
                <span className="m-label block truncate">{d.filename} · {d.size}</span>
              </span>
              {d.id === doc.id && <Icon.Check size={17} className="text-cobalt" />}
            </button>
          ))}
          <p className="px-1 text-[11.5px] leading-relaxed text-ink-faint">PDFs and other files live under Sources and the desktop Files view.</p>
        </div>
      </MobileSheet>

      <MobileSheet open={sheet === 'branch'} onClose={() => setSheet(null)} title="Branch" subtitle={`${doc.name} · ${docBranches.length} branch${docBranches.length === 1 ? '' : 'es'}`}>
        <div className="space-y-2.5">
          {docBranches.map((b) => {
            const h = branchHead(b.id);
            return (
              <button
                key={b.id}
                className={`w-full rounded-2xl border p-3.5 text-left ${b.id === branch.id ? 'border-cobalt bg-cobalt-wash/60' : 'border-ink/12 bg-paper-soft'}`}
                onClick={() => { onBranch(b.id); setSheet(null); }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="mono truncate text-[13.5px] font-semibold">{b.name}{b.name === 'main' ? ' (base)' : ''}</span>
                  <Chip tone={b.state === 'Approved' ? 'moss' : b.state === 'Merged' ? 'dark' : b.state === 'In Review' ? 'cobalt' : b.state === 'Changes Requested' ? 'seal' : 'neutral'}>{b.state}</Chip>
                </div>
                <div className="mt-1 text-[11.5px] text-ink-faint">head r{b.head_rev} · base r{b.parent_rev ?? '—'} · saved by {USERS.find((u) => u.id === h?.authorId)?.first || '—'}</div>
                <div className="mt-1 line-clamp-2 text-[12px] text-ink-soft">{b.note}</div>
              </button>
            );
          })}
          {canEdit && (
            <button className="btn btn-primary w-full" onClick={() => { setSheet('newBranch'); setBranchName(''); }}>
              <Icon.Plus size={15} /> Branch from r{head.rev}
            </button>
          )}
          {!canEdit && <div className="rounded-xl bg-ochre/10 px-3 py-2.5 text-[12px] text-[#d7d7d7]">Only a partner or editor can create a branch.</div>}
        </div>
      </MobileSheet>

      <MobileSheet open={sheet === 'newBranch'} onClose={() => setSheet(null)} title="New branch" subtitle={`Starts from saved revision r${head.rev} on ${branch.name}`}>
        <div className="space-y-3">
          <label htmlFor="m-branch-name" className="block text-[12.5px] font-semibold text-ink-soft">Branch name</label>
          <input id="m-branch-name" className="input" value={branchName} onChange={(e) => setBranchName(e.target.value)} placeholder="e.g. arjun-liability" autoCapitalize="none" />
          <p className="text-[12px] leading-relaxed text-ink-faint">Changes on a branch stay separate from main until reviewed, approved (partner) and merged in Merge Studio.</p>
          <button className="btn btn-primary w-full" onClick={createBranch} disabled={!branchName.trim()}><Icon.Branch size={15} /> Create branch</button>
        </div>
      </MobileSheet>

      <MobileSheet open={sheet === 'history'} onClose={() => setSheet(null)} title="History" subtitle={`${branch.name} · immutable revisions`}>
        <ol className="space-y-2.5">
          {state.revisions.filter((r) => r.branchId === branch.id).sort((a, b) => b.rev - a.rev).map((r) => (
            <li key={r.id} className={`rounded-2xl border p-3.5 ${r.id === head.id ? 'border-cobalt/40 bg-cobalt-wash/50' : 'border-ink/12 bg-paper-soft'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="mono text-[12.5px] font-semibold">r{r.rev} · {r.kind}</span>
                {r.id === head.id && <Chip tone="cobalt">head</Chip>}
              </div>
              <div className="mt-1 text-[12.5px] leading-snug text-ink-soft">{r.note}</div>
              <div className="m-label mt-1.5">{USERS.find((u) => u.id === r.authorId)?.name || r.authorId} · {new Date(r.created).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}</div>
            </li>
          ))}
        </ol>
      </MobileSheet>

      <MobileSheet open={sheet === 'export'} onClose={() => setSheet(null)} title="Export" subtitle={doc.name}>
        <div className="space-y-3">
          <button
            className="btn btn-primary w-full"
            onClick={() => {
              exportBlocksAsDocx(blocksRef.current, `${doc.filename.replace('.docx', '')}_${branch.name}_r${head.rev}.docx`, doc.name);
              logActivity(matterId, 'DOCX export', `${doc.filename} exported (current branch).`, 'file');
              toast({ tone: 'ok', title: 'DOCX exported', body: `${blocksRef.current.length} blocks with headings, lists, bold, italic and Hindi.` });
              setSheet(null);
            }}
          >
            <Icon.Download size={15} /> Export current draft (.docx)
          </button>
          <button
            className="btn w-full"
            onClick={() => {
              const merges = state.merges.filter((m) => m.docId === doc.id).sort((a, b) => b.mergedAt - a.mergedAt);
              const last = merges[0];
              if (!last) { toast({ tone: 'warn', title: 'No approved merge yet', body: 'Request review, resolve conflicts, get partner approval and merge first.' }); return; }
              const rev = state.revisions.find((r) => r.id === last.mergedRevId);
              if (!rev) return;
              exportBlocksAsDocx(rev.blocks, `${doc.filename.replace('.docx', '')}_approved_merge_r${rev.rev}.docx`, doc.name);
              logActivity(matterId, 'DOCX export', `${doc.filename} exported (approved merge r${rev.rev}).`, 'file');
              toast({ tone: 'ok', title: `Approved r${rev.rev} exported`, body: 'Exact merged + approved revision from Merge Studio.' });
              setSheet(null);
            }}
          >
            <Icon.Shield size={15} /> Export approved merge (.docx)
          </button>
          <button
            className="btn w-full"
            onClick={() => {
              importBlocksAsDocx(doc, toast);
              setSheet(null);
            }}
          >
            <Icon.Doc size={15} /> Export original source (.docx)
          </button>
        </div>
      </MobileSheet>

      <MobileSheet
        open={sheet === 'source' && !!sourceFile}
        onClose={() => { setSheet(null); setSourcePreview(null); }}
        title={sourceFile?.name || 'Source'}
        subtitle={sourceFile ? `${sourceFile.folder} · ${sourceFile.source_id} r${sourceFile.rev}` : undefined}
        full
      >
        {sourceFile && (
          <div className="space-y-3">
            {sourcePreview?.quote && (
              <div className="rounded-xl border border-ochre/35 bg-[#232323] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#d7d7d7]">
                <div className="m-label !text-ochre">Citation · {sourceFile.source_id} r{sourceFile.rev}</div>
                <div className="mt-1">“{sourcePreview.quote}”</div>
              </div>
            )}
            <SourceSheet file={sourceFile} blocks={sourceFile.blocks} highlightBlockId={sourcePreview?.blockId} highlightQuery={sourcePreview?.quote} />
            <div className="rounded-xl border hairline bg-paper-soft px-3.5 py-3 text-[12px] leading-relaxed text-ink-soft">
              <strong>Original kept unchanged.</strong> {sourceFile.summary}
            </div>
          </div>
        )}
      </MobileSheet>

      {/* Offline reconcile conflict sheet */}
      <MobileSheet
        open={!!conflict}
        onClose={() => { if (conflict) removeOutboxEntry(conflict.id); setConflict(null); setQueued(false); setSaveState('saved'); }}
        title="Offline edit conflicts with a newer draft"
        subtitle={`${branch.name} moved while you were offline`}
      >
        {conflict && (
          <div className="space-y-4">
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              Someone saved a newer revision of this branch. The same paragraph changed on both sides. Nothing was discarded — choose what to keep. Your text was <b>not</b> saved yet.
            </p>
            {reconcileOutbox(conflict.baseBlocks, branchHead(branch.id)?.blocks || [], conflict.blocks).conflicts.map((c) => (
              <div key={c.blockId} className="space-y-2">
                <div className="rounded-xl border border-cobalt/25 bg-cobalt/[0.05] p-3">
                  <div className="m-label !text-cobalt">Saved on server by someone else</div>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{blockText(c.serverBlock)}</p>
                </div>
                <div className="rounded-xl border border-seal/25 bg-seal/[0.04] p-3">
                  <div className="m-label !text-seal">Your offline text (not sent)</div>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{blockText(c.myBlock)}</p>
                </div>
              </div>
            ))}
            <div className="space-y-2">
              <button
                className="btn btn-primary w-full"
                onClick={() => {
                  const resolved = conflict.blocks.map((m) => {
                    const s = (branchHead(branch.id)?.blocks || []).find((x) => x.id === m.id);
                    const b = conflict.baseBlocks.find((x) => x.id === m.id);
                    if (!s || !b) return m;
                    const sCh = blockText(s) !== blockText(b);
                    const mCh = blockText(m) !== blockText(b);
                    if (mCh && !sCh) return m;
                    if (sCh && !mCh) return s;
                    if (sCh && mCh) {
                      if (blockText(s) === blockText(m)) return s;
                      return { ...m, runs: [{ text: `${blockText(s)} ${blockText(m)}` }] };
                    }
                    return s;
                  });
                  setBlocks(resolved); blocksRef.current = resolved;
                  const id = conflict.id;
                  setConflict(null);
                  if (confirmSave(resolved, `${conflict.note} — conflict resolved: kept both texts`)) {
                    removeOutboxEntry(id);
                    toast({ tone: 'ok', title: 'Both edits kept and saved', body: 'A new revision contains both versions.' });
                  }
                }}
              >
                Keep both texts &amp; save
              </button>
              <button
                className="btn w-full"
                onClick={() => {
                  const id = conflict.id;
                  setConflict(null);
                  if (confirmSave(conflict.blocks, `${conflict.note} — conflict resolved: kept my offline text`)) {
                    removeOutboxEntry(id);
                    toast({ tone: 'ok', title: 'Your offline text saved', body: 'The earlier server text stays in branch history.' });
                  }
                }}
              >
                Keep my offline text
              </button>
              <button
                className="btn w-full"
                onClick={() => {
                  removeOutboxEntry(conflict.id);
                  const server = clone(branchHead(branch.id)?.blocks || []);
                  setBlocks(server); blocksRef.current = server;
                  savedRevRef.current = branchHead(branch.id)?.id || '';
                  setConflict(null); setQueued(false); setSaveState('saved');
                  toast({ tone: 'warn', title: 'Kept the newer saved draft', body: 'Your unsent offline text was discarded.' });
                }}
              >
                Discard mine, keep newer draft
              </button>
            </div>
          </div>
        )}
      </MobileSheet>
    </div>
  );
}

function bulletsFor(blocks: Block[], idx: number, type: BlockType) {
  let n = 0;
  for (let i = 0; i <= idx; i++) if (blocks[i].type === 'numbered') n++;
  return type === 'numbered' ? n : 0;
}

function importBlocksAsDocx(doc: SeedFile, toast: ReturnType<typeof useSamhita>['toast']) {
  // Re-export the original uploaded blocks from the seed (never the edited head).
  import('@/lib/docx').then(({ buildDocx, downloadBlob }) => {
    downloadBlob(buildDocx(doc.blocks, doc.name), doc.filename.replace('.docx', '_original.docx'));
    toast({ tone: 'ok', title: 'Original source exported', body: 'Uploaded originals are never rewritten by edits.' });
  });
}
