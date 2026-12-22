'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSamhita, MergePreview, MergeConflict, MergeResolution, Approval, ReviewRequest, BranchRevision } from '@/lib/store';
import { Block, USERS, blockText } from '@/lib/demo';
import { applyResolutions, combinedHash, threeWayMerge } from '@/lib/merge';
import { Icon } from '@/components/icons';
import { Chip } from '@/components/Shell';
import { MobileSheet } from './MobileSheet';

type Res = { choice: 'ours' | 'theirs' | 'both' | 'custom'; custom?: string; reason: string };
type StepState = 'done' | 'current' | 'todo' | 'rejected';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const nowStamp = () => new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

function SourceChip({ kind, name }: { kind: 'BASE' | 'OURS' | 'THEIRS'; name: string }) {
  const c = kind === 'BASE' ? '#f1f1f1' : kind === 'OURS' ? '#c2c2c2' : '#bababa';
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-line bg-paper-soft px-2.5 py-2">
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c }} />
        <span className="m-label">{kind}</span>
      </div>
      <div className="mt-0.5 truncate text-[11.5px] font-semibold text-ink">{name}</div>
    </div>
  );
}

/**
 * Touch Merge Studio: stacked copies (tap to bring a draft forward), bottom-pinned
 * scrub of the combined text (Ember & Bun scrub), conflict resolution, preview,
 * partner approval and atomic merge — same store actions as the desktop page.
 */
export function MobileMerge({
  matterId,
  docId,
  onPickDoc,
  onOpenDoc,
}: {
  matterId: string;
  docId: string;
  onPickDoc: (id: string) => void;
  onOpenDoc: () => void;
}) {
  const { state, user, roleIn, isMember, branchHead, saveRevision, updateState, logActivity, toast, getDoc } = useSamhita();
  const role = roleIn(matterId);
  const isPartner = role === 'partner' && isMember(matterId);
  const canEdit = (role === 'partner' || role === 'editor') && isMember(matterId);

  const docs = state.files.filter((f) => f.matter_id === matterId && f.kind === 'docx' && f.source_id !== 'FOLDER');
  const doc = getDoc(docId) || docs[0];
  const docBranches = state.branches.filter((b) => b.doc_id === doc?.id);

  const [targetId, setTargetId] = useState('br-main');
  const [sourceId, setSourceId] = useState('');
  const [activeReqId, setActiveReqId] = useState<string | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, Res>>({});
  const [customText, setCustomText] = useState<Record<string, string>>({});
  const [reasonDraft, setReasonDraft] = useState<Record<string, string>>({});
  const [activeLayer, setActiveLayer] = useState<'base' | 'ours' | 'theirs'>('theirs');
  const [scrub, setScrub] = useState(100);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeFail, setMergeFail] = useState(false);
  const [curChangedLabel, setCurChangedLabel] = useState<string | null>(null);
  const [newReqOpen, setNewReqOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [changeOpen, setChangeOpen] = useState(false);
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const target = docBranches.find((b) => b.id === targetId) || docBranches.find((b) => b.name === 'main') || docBranches[0];
  const nonMain = docBranches.filter((b) => b.id !== target?.id);
  const source = nonMain.find((b) => b.id === sourceId) || nonMain.find((b) => b.state === 'In Review') || nonMain[0];

  useEffect(() => {
    const bs = state.branches.filter((b) => b.doc_id === doc?.id);
    if (!bs.some((b) => b.id === targetId)) setTargetId((bs.find((b) => b.name === 'main') || bs[0])?.id || '');
    if (sourceId && !bs.some((b) => b.id === sourceId)) setSourceId('');
    setActiveReqId(null);
    setResolutions({});
    setReasonDraft({});
    setCustomText({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id]);

  useEffect(() => () => { if (playRef.current) clearInterval(playRef.current); }, []);

  const oursHead = target ? branchHead(target.id) : undefined;
  const theirsHead = source ? branchHead(source.id) : undefined;

  const pairReqs = state.reviewRequests
    .filter((r) => r.docId === doc?.id && r.targetBranchId === target?.id && r.sourceBranchId === source?.id)
    .sort((a, b) => b.requestedAt - a.requestedAt);
  const req = state.reviewRequests.find((r) => r.id === activeReqId) || pairReqs[0] || null;
  const previews = req ? state.previews.filter((p) => p.reviewRequestId === req.id).sort((a, b) => b.createdAt - a.createdAt) : [];
  const latestPreview = previews[0] || null;
  const approvals = req ? state.approvals.filter((a) => a.reviewRequestId === req.id).sort((a, b) => b.approvedAt - a.approvedAt) : [];
  const activeApproval = approvals.find((a) => a.status === 'active') || null;
  const merges = doc ? state.merges.filter((m) => m.docId === doc.id).sort((a, b) => b.mergedAt - a.mergedAt) : [];
  const lastMerge = merges[0] || null;

  const live = useMemo(() => {
    if (!oursHead || !theirsHead || !source || !target) return null;
    return threeWayMerge(state.revisions, oursHead.id, theirsHead.id);
  }, [oursHead, theirsHead, state.revisions, source, target]);

  if (!user || !isMember(matterId)) return <div className="card rounded-2xl p-6 text-center text-[13px] text-ink-faint">You do not have access to this matter.</div>;
  if (!doc || docBranches.length === 0) {
    return (
      <div className="card rounded-2xl p-6 text-center">
        <Icon.Merge size={22} className="mx-auto text-ink-faint" />
        <h2 className="display mt-3 text-[22px]">No editable agreement to merge</h2>
        <p className="mt-1.5 text-[13px] text-ink-faint">This matter has no editable draft branches yet.</p>
      </div>
    );
  }

  const targetName = target?.name || 'into';
  const sourceName = source?.name || 'from';
  const targetOwner = target ? USERS.find((u) => u.id === target.author_id)?.first || targetName : targetName;
  const sourceOwner = source ? USERS.find((u) => u.id === source.author_id)?.first || sourceName : sourceName;

  // ---------- Derived state ----------
  const previewIsCurrent = !!latestPreview && !!oursHead && !!theirsHead && latestPreview.oursRevId === oursHead.id && latestPreview.theirsRevId === theirsHead.id;
  const previewApproval = latestPreview ? state.approvals.find((a) => a.previewId === latestPreview.id) : undefined;
  const activeApprovalForPreview = previewApproval && previewApproval.status === 'active' ? previewApproval : null;
  const staleApprovalForPreview = previewApproval && (previewApproval.status === 'stale' || (previewApproval.status === 'active' && !previewIsCurrent)) ? previewApproval : null;
  const mergedApprovalForPreview = previewApproval && previewApproval.status === 'merged' ? previewApproval : null;
  const mergedRecord = latestPreview ? state.merges.find((m) => m.previewId === latestPreview.id) : undefined;
  const unresolvedConflicts = live ? live.conflicts.filter((c) => !(resolutions[c.id]?.reason || '').trim() || !resolutions[c.id]?.choice) : [];
  const canGenerate = canEdit && !!live && !live.error && unresolvedConflicts.length === 0 && !busy;

  const focusConflict = live ? live.conflicts.find((c) => !resolutions[c.id]?.choice) || live.conflicts.find((c) => !(resolutions[c.id]?.reason || '').trim()) || live.conflicts[0] || null : null;

  const stepResolve: StepState = live && live.conflicts.length > 0 ? (unresolvedConflicts.length === 0 ? 'done' : 'current') : 'done';
  const stepPreview: StepState = previewIsCurrent && latestPreview ? 'done' : (staleApprovalForPreview || (latestPreview && !previewIsCurrent) ? 'rejected' : unresolvedConflicts.length === 0 ? 'current' : 'todo');
  const stepApprove: StepState = activeApprovalForPreview ? 'done' : mergedApprovalForPreview ? 'done' : staleApprovalForPreview ? 'rejected' : previewIsCurrent && latestPreview ? 'current' : 'todo';
  const stepMerge: StepState = mergedApprovalForPreview ? 'done' : activeApprovalForPreview ? 'current' : 'todo';

  // ---------- Actions (mirror desktop merge page) ----------
  const startPlay = () => {
    if (playing) { if (playRef.current) clearInterval(playRef.current); setPlaying(false); return; }
    setPlaying(true);
    setScrub(15);
    playRef.current = setInterval(() => {
      setScrub((s) => {
        if (s >= 100) { if (playRef.current) clearInterval(playRef.current); setPlaying(false); return 100; }
        return Math.min(100, s + 8);
      });
    }, 180);
  };

  const openRequest = () => {
    if (!target || !source || !oursHead || !theirsHead) return;
    if (!canEdit) { toast({ tone: 'bad', title: 'Not permitted', body: 'Only a partner or editor can request review.' }); return; }
    if (target.id === source.id) { toast({ tone: 'warn', title: 'Pick two different branches', body: 'Review is requested between separate drafts.' }); return; }
    const r: ReviewRequest = {
      id: `rr-${Date.now().toString(36)}`,
      docId: doc.id,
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
    setResolutions({});
    setReasonDraft({});
    setCustomText({});
    setNewReqOpen(false);
    setReqTitle('');
    setReqDesc('');
    toast({ tone: 'ok', title: 'Review requested', body: 'Compare the drafts, resolve conflicts and generate a merge preview.' });
  };

  const computeCombined = (conflicts: MergeConflict[], mergedBlocks: Block[], resMap: Record<string, Res>) => {
    const unresolved = conflicts.filter((c) => !(resMap[c.id] && resMap[c.id].reason.trim()));
    if (unresolved.length) return { error: `${unresolved.length} conflict${unresolved.length > 1 ? 's' : ''} still need a chosen wording and a recorded reason.` };
    const combined = applyResolutions(mergedBlocks, conflicts, resMap);
    const record: MergeResolution[] = conflicts.map((c) => ({ conflictId: c.id, choice: resMap[c.id].choice, custom: resMap[c.id].custom, reason: resMap[c.id].reason.trim(), by: user.name, at: nowStamp() }));
    return { combined, record };
  };

  const generatePreview = () => {
    if (!req || !live || !oursHead || !theirsHead || !target || !source) return;
    if (!canEdit) { toast({ tone: 'bad', title: 'Not permitted', body: 'Only a partner or editor can prepare a preview.' }); return; }
    if (live.error) { toast({ tone: 'bad', title: 'Merge stopped', body: live.error }); return; }
    const out = computeCombined(live.conflicts, live.mergedBlocks, resolutions);
    if ('error' in out) { toast({ tone: 'warn', title: 'Resolve conflicts first', body: out.error }); return; }
    const hash = combinedHash(out.combined, oursHead.id, theirsHead.id);
    const prevOpen = state.previews.filter((p) => p.reviewRequestId === req.id && p.status !== 'merged');
    setBusy('preview');
    setTimeout(() => {
      const p: MergePreview = {
        id: `mp-${Date.now().toString(36)}`,
        docId: doc.id,
        reviewRequestId: req.id,
        targetBranchId: target.id,
        sourceBranchId: source.id,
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
        openComments: state.comments.filter((c) => c.doc_id === doc.id && !c.resolved).map((c) => ({ id: c.id, blockId: c.block_id, quote: c.quote, body: c.body, author: c.author, locationUnresolved: !!c.location_unresolved })),
        createdAt: Date.now(),
        createdBy: user.id,
        status: 'open',
      };
      updateState((prev) => ({
        ...prev,
        previews: [...prev.previews.map((x) => (prevOpen.some((o) => o.id === x.id) ? { ...x, status: 'superseded' as const } : x)), p],
        approvals: prev.approvals.map((a) => (a.reviewRequestId === req.id && a.status === 'active' ? { ...a, status: 'stale' as const, staleReason: 'A newer merge preview was generated; the earlier approval covered different content.' } : a)),
        reviewRequests: prev.reviewRequests.map((r) => (r.id === req.id ? { ...r, previewId: p.id, status: 'In Review' as const } : r)),
        branches: prev.branches.map((b) => (b.id === source.id && b.state === 'Changes Requested' ? { ...b, state: 'In Review' as const } : b)),
      }));
      setCurChangedLabel(null);
      setBusy(null);
      logActivity(matterId, 'Merge preview prepared', `Base r${p.baseRev} · ${target.name} r${p.oursRev} + ${source.name} r${p.theirsRev} · hash ${hash}.`, 'review');
      toast({ tone: 'ok', title: 'Merge preview generated', body: `Hash ${hash}. ${isPartner ? 'Approve this exact preview to lock it.' : 'A partner can approve exactly this preview.'}` });
    }, 380);
  };

  const approve = (p: MergePreview) => {
    if (!isPartner) { toast({ tone: 'bad', title: 'Only a partner may approve', body: 'Approval is partner-only.' }); return; }
    if (!req) return;
    if (p.status !== 'open') { toast({ tone: 'warn', title: 'Preview is no longer open', body: 'Generate a fresh preview before approving.' }); return; }
    const curOurs = branchHead(p.targetBranchId), curTheirs = branchHead(p.sourceBranchId);
    if (!curOurs || !curTheirs || curOurs.id !== p.oursRevId || curTheirs.id !== p.theirsRevId) {
      updateState((prev) => ({ ...prev, previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'superseded' as const } : x)) }));
      toast({ tone: 'bad', title: 'Stale preview', body: 'A branch changed after this preview was generated.' });
      return;
    }
    if (p.combinedHash !== combinedHash(p.mergedBlocks, p.oursRevId, p.theirsRevId)) {
      toast({ tone: 'bad', title: 'Preview integrity check failed', body: 'Combined text no longer matches its hash.' });
      return;
    }
    setBusy('approve');
    setTimeout(() => {
      const ap: Approval = {
        id: `ap-${Date.now().toString(36)}`, previewId: p.id, reviewRequestId: req.id, docId: doc.id,
        targetBranchId: p.targetBranchId, sourceBranchId: p.sourceBranchId, baseRevId: p.baseRevId,
        oursRevId: p.oursRevId, oursRev: p.oursRev, theirsRevId: p.theirsRevId, theirsRev: p.theirsRev,
        combinedHash: p.combinedHash, approvedBy: user.id, approvedAt: Date.now(), status: 'active',
      };
      updateState((prev) => ({
        ...prev,
        approvals: [...prev.approvals.map((a) => (a.reviewRequestId === req.id && a.status === 'active' ? { ...a, status: 'stale' as const, staleReason: 'Superseded by a newer partner approval.' } : a)), ap],
        previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'approved' as const } : x)),
        reviewRequests: prev.reviewRequests.map((r) => (r.id === req.id ? { ...r, status: 'Approved' as const, approvalId: ap.id } : r)),
        branches: prev.branches.map((b) => (b.id === p.sourceBranchId ? { ...b, state: 'Approved' as const } : b)),
      }));
      setBusy(null);
      logActivity(matterId, 'Combined draft approved', `Preview ${p.id} approved: base r${p.baseRev}, ${targetName} r${p.oursRev}, ${sourceName} r${p.theirsRev}, combined hash ${p.combinedHash}.`, 'review');
      toast({ tone: 'ok', title: 'Approved — bound to exact versions', body: `Hash ${p.combinedHash}. Any change to either branch makes this approval stale.` });
    }, 340);
  };

  const rejectRequest = (r: ReviewRequest) => {
    if (!isPartner) return;
    updateState((prev) => ({
      ...prev,
      reviewRequests: prev.reviewRequests.map((x) => (x.id === r.id ? { ...x, status: 'Changes Requested' as const } : x)),
      branches: prev.branches.map((b) => (b.id === r.sourceBranchId ? { ...b, state: 'Changes Requested' as const } : b)),
    }));
    logActivity(matterId, 'Changes requested', `Partner requested changes on ${sourceName}. ${r.title}.`, 'review');
    toast({ tone: 'info', title: 'Changes requested', body: 'Edit the source branch and request review again.' });
  };

  const mergeNow = (p: MergePreview) => {
    if (!isPartner) { toast({ tone: 'bad', title: 'Only a partner may merge', body: 'Approval and merge are partner-only.' }); return; }
    const ap = approvals.find((a) => a.previewId === p.id && a.status === 'active');
    const curOurs = branchHead(p.targetBranchId);
    const curTheirs = branchHead(p.sourceBranchId);
    if (!ap) {
      const stale = approvals.find((a) => a.previewId === p.id && a.status === 'stale');
      if (stale) toast({ tone: 'bad', title: 'Stale approval rejected', body: stale.staleReason || 'Branch or wording changed after approval. Generate a fresh preview.' });
      else toast({ tone: 'warn', title: 'Approval required', body: 'A partner must approve the exact preview before it can be merged.' });
      return;
    }
    if (!curOurs || !curTheirs) { toast({ tone: 'bad', title: 'Merge stopped', body: 'A branch no longer exists.' }); return; }
    let reason = '';
    if (curOurs.id !== ap.oursRevId || curTheirs.id !== ap.theirsRevId) {
      reason = `Branch head changed after approval: approved ${targetName} r${ap.oursRev} + ${sourceName} r${ap.theirsRev}; now ${targetName} r${curOurs.rev} + ${sourceName} r${curTheirs.rev}.`;
    } else {
      const recheck = threeWayMerge(state.revisions, curOurs.id, curTheirs.id);
      if (recheck.error) { toast({ tone: 'bad', title: 'Merge stopped', body: recheck.error }); return; }
      const resMap: Record<string, Res> = {};
      p.resolutions.forEach((res) => { resMap[res.conflictId] = { choice: res.choice, custom: res.custom, reason: res.reason }; });
      const sameConflicts = recheck.conflicts.length === p.conflicts.length && recheck.conflicts.every((c) => p.conflicts.some((x) => x.id === c.id && blockText(x.ours) === blockText(c.ours) && blockText(x.theirs) === blockText(c.theirs)));
      const nowCombined = sameConflicts ? applyResolutions(recheck.mergedBlocks, recheck.conflicts, resMap) : null;
      const nowHash = nowCombined ? combinedHash(nowCombined, curOurs.id, curTheirs.id) : 'mismatch';
      if (!nowCombined || nowHash !== ap.combinedHash) reason = `Combined wording no longer matches the approved text (approved hash ${ap.combinedHash}, current ${nowHash}).`;
    }
    if (reason) {
      updateState((prev) => ({
        ...prev,
        approvals: prev.approvals.map((a) => (a.id === ap.id ? { ...a, status: 'stale' as const, staleReason: reason } : a)),
        previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'superseded' as const } : x)),
        reviewRequests: prev.reviewRequests.map((r) => (r.id === req!.id ? { ...r, status: 'In Review' as const } : r)),
      }));
      setCurChangedLabel(reason);
      logActivity(matterId, 'Stale approval rejected', reason, 'review');
      toast({ tone: 'bad', title: 'Stale approval — fresh preview required', body: reason });
      return;
    }
    setMergeBusy(true);
    setMergeFail(false);
    setTimeout(() => {
      if (mergeFail) {
        setMergeBusy(false);
        toast({ tone: 'bad', title: 'Merge interrupted — nothing was saved', body: 'The save was rolled back: no partial merge exists. Try Merge again.' });
        return;
      }
      setBusy('merge');
      setTimeout(() => {
        const r0 = req!;
        const targetBr = state.branches.find((b) => b.id === p.targetBranchId)!;
        const sourceBr = state.branches.find((b) => b.id === p.sourceBranchId)!;
        const newRevId = `rev-${targetBr.id}-${p.oursRev + 1}-m${Date.now().toString(36)}`;
        const newRev: BranchRevision = {
          id: newRevId, branchId: targetBr.id, docId: doc.id, rev: p.oursRev + 1, authorId: p.createdBy,
          note: `Merge of ${sourceBr.name} r${p.theirsRev} into ${targetBr.name} (base r${p.baseRev}). Approved by ${USERS.find((u) => u.id === ap.approvedBy)?.name}.`,
          parents: [p.oursRevId, p.theirsRevId], blocks: clone(p.mergedBlocks), created: Date.now(), kind: 'merge',
        };
        updateState((prev) => ({
          ...prev,
          revisions: [...prev.revisions, newRev],
          branches: prev.branches.map((b) =>
            b.id === targetBr.id ? { ...b, head_rev: newRev.rev, head_id: newRevId, updated: nowStamp(), note: newRev.note, state: 'Draft' as const }
              : b.id === sourceBr.id ? { ...b, state: 'Merged' as const, merged_from: [targetBr.name], parent_rev: p.theirsRev } : b,
          ),
          approvals: prev.approvals.map((a) => (a.id === ap.id ? { ...a, status: 'merged' as const } : a)),
          previews: prev.previews.map((x) => (x.id === p.id ? { ...x, status: 'merged' as const } : x)),
          reviewRequests: prev.reviewRequests.map((r) => (r.id === r0.id ? { ...r, status: 'Merged' as const, mergedRevId: newRevId, mergedAt: Date.now() } : r)),
          merges: [...prev.merges, {
            id: `mg-${Date.now().toString(36)}`, docId: doc.id, previewId: p.id, approvalId: ap.id,
            targetBranchId: targetBr.id, sourceBranchId: sourceBr.id, mergedRevId: newRevId, mergedRev: newRev.rev,
            parents: { target: { revId: p.oursRevId, rev: p.oursRev }, source: { revId: p.theirsRevId, rev: p.theirsRev } },
            baseRev: p.baseRev, combinedHash: p.combinedHash, mergedBy: user.id, mergedAt: Date.now(),
          }],
        }));
        setBusy(null);
        setMergeBusy(false);
        logActivity(matterId, 'Merge committed', `${sourceBr.name} r${p.theirsRev} merged into ${targetBr.name} as r${newRev.rev} from base r${p.baseRev}.`, 'merge');
        toast({ tone: 'ok', title: `Merged as revision ${newRev.rev}`, body: `${targetBr.name} now has the approved combined text.` });
      }, 520);
    }, 420);
  };

  const simulateBranchEdit = (branchId: string, kind: 'effective' | 'liability') => {
    if (!canEdit) return;
    const b = state.branches.find((x) => x.id === branchId);
    const h = branchHead(branchId);
    if (!b || !h) return;
    const next = clone(h.blocks);
    const stamp = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
    const blk = next.find((x) => x.id === (kind === 'effective' ? 'b-effective' : 'b-liability'));
    if (blk) blk.runs = [{ text: blockText(blk) + (kind === 'effective' ? ` (confirmed ${stamp})` : ` [subject to schedule ${stamp}]`) }];
    else next.push({ id: `b-extra-${Date.now().toString(36)}`, type: 'paragraph', runs: [{ text: kind === 'effective' ? `Effective-date confirmation added ${stamp}.` : `Replacement liability cap paragraph added ${stamp}.` }] });
    setBusy(`edit-${branchId}`);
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
        logActivity(matterId, 'Approval marked stale', `${b.name} changed after approval. Fresh preview required.`, 'review');
        setCurChangedLabel(`${b.name} moved r${h.rev} → r${h.rev + 1} (${kind} clause edited)`);
        toast({ tone: 'warn', title: 'Approval is now stale', body: `${b.name} changed after approval. Generate a fresh preview.` });
      } else {
        toast({ tone: 'ok', title: `${b.name} saved a new revision`, body: 'Any open preview for the old versions is now out of date.' });
      }
      setBusy(null);
    }, 340);
  };

  // ---------- Render helpers ----------
  const resolvedBlocks = live ? applyResolutions(live.mergedBlocks, live.conflicts, resolutions) : [];
  const revealBlocks = previewIsCurrent && latestPreview ? latestPreview.mergedBlocks : resolvedBlocks;

  const layerCards: { key: 'base' | 'ours' | 'theirs'; tag: string; title: string; sub: string; color: string; blocks: Block[] }[] = [
    { key: 'base', tag: 'BASE', title: `Shared base · r${live?.baseRev?.rev ?? '?'}`, sub: 'starting draft both branches share', color: '#999999', blocks: live?.baseRev?.blocks || [] },
    { key: 'ours', tag: 'OURS', title: `${targetName} · r${oursHead?.rev ?? '?'}`, sub: `into target · ${USERS.find((u) => u.id === target?.author_id)?.first || '—'}`, color: '#c2c2c2', blocks: oursHead?.blocks || [] },
    { key: 'theirs', tag: 'THEIRS', title: `${sourceName} · r${theirsHead?.rev ?? '?'}`, sub: `from source · ${USERS.find((u) => u.id === source?.author_id)?.first || '—'}`, color: '#bababa', blocks: theirsHead?.blocks || [] },
  ];
  const activeCard = layerCards.find((c) => c.key === activeLayer) || layerCards[2];
  const activeDiffBlocks = activeLayer === 'base' ? activeCard.blocks : activeCard.blocks.filter((b) => {
    const row = live?.rows.find((r) => (activeLayer === 'ours' ? r.ours?.id === b.id : r.theirs?.id === b.id) && r.blockId === b.id);
    if (!row) return true;
    return row.outcome !== 'unchanged';
  }).slice(0, 8);

  return (
    <div className="space-y-4">
      {/* Header selectors */}
      <div className="m-pill-row justify-between">
        <button className="m-pill-btn min-w-0 flex-1 !justify-start" onClick={() => setNewReqOpen(false)} aria-label="Current agreement">
          <Icon.Doc size={14} className="shrink-0 text-cobalt" />
          <span className="truncate">{doc.name}</span>
        </button>
        {docs.length > 1 && (
          <select
            className="input !h-11 !w-auto max-w-[130px] !rounded-full !border-0 !bg-transparent !px-2 text-[12px] font-semibold"
            value={doc.id}
            onChange={(e) => onPickDoc(e.target.value)}
            aria-label="Agreement to merge"
          >
            {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
      </div>

      <div>
        <div className="m-label !text-cobalt">
          Merge Studio · {previewIsCurrent && latestPreview ? (latestPreview.status === 'merged' ? 'Merged' : activeApprovalForPreview ? 'Approved — ready to merge' : 'Preview ready') : live && live.conflicts.length > 0 ? 'Step 2 of 3 · Resolve conflicts' : 'Step 1 of 3 · Stack drafts'}
        </div>
        <h2 className="display mt-1 text-[26px] leading-[1.08]">Reconcile three versions.</h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">Non-clashing edits combine automatically. A clause changed differently on each side needs a decision with a recorded reason.</p>
      </div>

      {/* Branch pickers: into / from */}
      <div className="space-y-2.5">
        <div className="rounded-2xl border border-mustard/35 bg-mustard/[0.06] p-3">
          <div className="m-label !text-[#d7d7d7]">Into · target (OURS)</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              className="input min-w-0 flex-1 !w-auto text-[14px] font-semibold"
              value={target?.id || ''}
              onChange={(e) => { setTargetId(e.target.value); setActiveReqId(null); setResolutions({}); setReasonDraft({}); setCustomText({}); }}
              aria-label="Target branch (into)"
            >
              {docBranches.map((b) => <option key={b.id} value={b.id}>{b.name} · r{b.head_rev}</option>)}
            </select>
            <Chip tone={target?.state === 'Approved' ? 'moss' : 'neutral'}>{target?.state}</Chip>
          </div>
          {target && canEdit && (
            <button className="btn btn-sm mt-2" onClick={() => simulateBranchEdit(target.id, 'liability')} disabled={!!busy}>
              <Icon.Edit size={13} /> Bump {targetName} (liability) to test stale approval
            </button>
          )}
        </div>
        <div className="rounded-2xl border border-cobalt/30 bg-cobalt/[0.045] p-3">
          <div className="m-label !text-cobalt">From · source (THEIRS)</div>
          {source ? (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  className="input min-w-0 flex-1 !w-auto text-[14px] font-semibold"
                  value={source.id}
                  onChange={(e) => { setSourceId(e.target.value); setActiveReqId(null); setResolutions({}); setReasonDraft({}); setCustomText({}); }}
                  aria-label="Source branch (from)"
                >
                  {nonMain.map((b) => <option key={b.id} value={b.id}>{b.name} · r{b.head_rev}</option>)}
                </select>
                <Chip tone={source.state === 'Approved' ? 'moss' : source.state === 'In Review' ? 'cobalt' : source.state === 'Changes Requested' ? 'seal' : source.state === 'Merged' ? 'dark' : 'neutral'}>{source.state}</Chip>
              </div>
              {canEdit && (
                <button className="btn btn-sm mt-2" onClick={() => simulateBranchEdit(source.id, 'effective')} disabled={!!busy}>
                  <Icon.Edit size={13} /> Bump {sourceName} (effective date) to test stale approval
                </button>
              )}
            </>
          ) : (
            <div className="mt-2 rounded-xl border border-dashed border-cobalt/35 px-3 py-3 text-[12.5px] leading-relaxed text-ink-faint">
              No second branch yet. Open the <button className="font-semibold text-cobalt underline" onClick={onOpenDoc}>Reader</button> and use the branch picker → “Branch from r{oursHead?.rev ?? 1}”, e.g. <span className="mono">arjun-liability</span>, then edit the same clause on each branch.
            </div>
          )}
        </div>
      </div>

      {/* Request review + request chips */}
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <button
            className="btn btn-primary btn-sm"
            onClick={() => { setNewReqOpen(true); setReqTitle(`${sourceName} → ${targetName}`); setReqDesc(`Merge ${sourceName} r${theirsHead?.rev ?? '?'} into ${targetName} r${oursHead?.rev ?? '?'}.`); }}
            disabled={!source || !target || source.id === target.id}
          >
            <Icon.Send size={14} /> Request review
          </button>
        ) : (
          <Chip tone="ochre">Approval &amp; merge: partner only</Chip>
        )}
        {pairReqs.map((r) => (
          <button
            key={r.id}
            onClick={() => { setActiveReqId(r.id); setResolutions({}); setReasonDraft({}); setCustomText({}); }}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition ${req?.id === r.id ? 'border-ink bg-ink text-paper-soft' : 'border-line bg-paper-soft text-ink-soft'}`}
          >
            <span className="max-w-[150px] truncate">{r.title}</span>
            <span className="opacity-70">· {r.status}</span>
          </button>
        ))}
      </div>

      {source && target && live && live.error && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-seal/30 bg-seal/[0.05] px-4 py-3 text-[12.5px] text-seal" role="alert">
          <Icon.Alert size={16} className="mt-0.5 shrink-0" />
          <div><strong>Merge stopped.</strong> {live.error} Both drafts stay separate and unchanged.</div>
        </div>
      )}

      {source && target && live && !live.error && (
        <>
          <div className="flex gap-2">
            <SourceChip kind="BASE" name={`v1 · r${live.baseRev?.rev ?? '?'} · shared`} />
            <SourceChip kind="OURS" name={`${targetName} · r${target.head_rev}`} />
            <SourceChip kind="THEIRS" name={`${sourceName} · r${source.head_rev}`} />
          </div>

          {/* ---------- Stacked copies: tap a layer ---------- */}
          <section className="m-stack p-3">
            <div className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(rgba(20, 20, 20, 0.06) 0.7px, transparent 0.8px)', backgroundSize: '7px 7px' }} />
            <div className="relative flex items-center justify-between gap-2">
              <div>
                <div className="m-label">Stacked copies</div>
                <div className="mt-0.5 text-[11px] leading-snug text-ink-faint">Each saved revision is its own layer. Tap a layer to bring it forward.</div>
              </div>
              <span className="m-label shrink-0">{live.rows.length} clauses</span>
            </div>

            {/* Layer deck (tap targets) */}
            <div className="relative mt-3 flex flex-col gap-2" role="tablist" aria-label="Draft layers">
              {layerCards.map((c, i) => {
                const on = activeLayer === c.key;
                const changed = live.rows.filter((r) => r.outcome !== 'unchanged').length;
                return (
                  <button
                    key={c.key}
                    role="tab"
                    aria-selected={on}
                    data-active={on}
                    onClick={() => setActiveLayer(c.key)}
                    className="m-stack-card w-full px-3 py-2.5 text-left"
                    style={{ marginLeft: i * 8, width: `calc(100% - ${i * 8}px)`, borderTop: `3px solid ${c.color}`, zIndex: on ? 30 : 10 + i, background: on ? '#161616' : '#1c1c1c' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="m-label" style={{ color: c.color }}>{c.tag} · LEAD-0{i + 1}</span>
                      <span className="rounded-full px-2 py-[3px] text-[9.5px] font-semibold uppercase tracking-[0.06em]" style={{ background: c.key === 'base' ? 'rgba(255, 255, 255, 0.08)' : c.key === 'ours' ? 'rgba(161, 161, 161, 0.28)' : 'rgba(164, 164, 164, 0.16)', color: c.key === 'theirs' ? '#bababa' : c.key === 'ours' ? '#d7d7d7' : '#999999' }}>
                        {c.key === 'base' ? 'saved' : `rev ${c.blocks.length ? (c.key === 'ours' ? oursHead?.rev : theirsHead?.rev) : '?'}`}
                      </span>
                    </div>
                    <div className="display mt-1 truncate text-[17px] leading-tight text-ink">{c.title}</div>
                    <div className="m-label mt-0.5 truncate">{c.sub}</div>
                    {on && (
                      <div className="mt-2 space-y-1 border-t border-ink/10 pt-2">
                        {activeDiffBlocks.length === 0 && <div className="text-[11.5px] italic text-ink-faint">No changed clauses in this layer.</div>}
                        {activeDiffBlocks.map((b) => (
                          <div key={b.id} className="flex items-start gap-1.5 text-[11.5px] leading-snug text-ink-soft">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full" style={{ background: c.color }} />
                            <span className="line-clamp-2">{blockText(b)}</span>
                          </div>
                        ))}
                        {activeLayer !== 'base' && changed > 0 && <div className="m-label">{changed} clause{changed === 1 ? '' : 's'} differ from base</div>}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* ---------- Bottom-pinned scrub: combined text reveal ---------- */}
          <section className="rounded-2xl border border-line bg-paper-soft p-3.5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="m-label !text-cobalt">Combined text · scrub</div>
                <div className="display mt-0.5 text-[19px] leading-tight">{previewIsCurrent && latestPreview ? (latestPreview.status === 'merged' ? 'Merged text (committed)' : latestPreview.status === 'approved' ? 'Approved combined text' : 'Preview combined text') : 'Live combined text'}</div>
              </div>
              <button className="btn btn-sm" onClick={startPlay}>{playing ? <><Icon.Stop size={12} /> Pause</> : <><Icon.Play size={12} /> Play</>}</button>
            </div>

            <div className="m-reveal mt-3 max-h-[250px] overflow-y-auto thin-scroll p-3">
              <div className="space-y-1.5">
                {revealBlocks.map((b, i) => (
                  <div key={b.id + i} className={`rounded-md px-2.5 py-1.5 text-[13px] leading-relaxed ${b.type === 'heading' || b.type === 'title' ? 'display bg-paper-soft text-[14.5px] text-ink' : 'bg-paper/70 text-ink-soft'}`}>
                    {blockText(b)}
                    {live.conflicts.some((c) => c.blockId === b.id) && !resolutions[live.conflicts.find((c) => c.blockId === b.id)!.id]?.choice && (
                      <span className="ml-1 rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-semibold text-seal">unresolved</span>
                    )}
                  </div>
                ))}
                {revealBlocks.length === 0 && <div className="text-[12px] text-ink-faint">No combined text yet.</div>}
              </div>
              <div className="m-reveal-overlay" style={{ opacity: 1 - scrub / 100 }} aria-hidden />
            </div>

            {/* Bottom control bar styled as a pill */}
            <div className="m-pill-row mt-3 !border-ink/10 !bg-paper">
              <div className="m-scrub-wrap min-w-0 flex-1 px-1">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={scrub}
                  onChange={(e) => setScrub(Number(e.target.value))}
                  className="m-scrub"
                  style={{ ['--pct' as string]: `${scrub}%` }}
                  aria-label="Scrub combined text reveal"
                />
              </div>
              <span className="m-label m-scrub-pct pr-3">{scrub}%</span>
            </div>
            <div className="mt-1.5 px-1 text-[11px] leading-snug text-ink-faint">
              {previewIsCurrent && latestPreview ? `Preview ${latestPreview.id} · hash ${latestPreview.combinedHash}` : 'Live combination of the current heads. Generate a preview to lock text + hash.'}
            </div>
          </section>

          {/* ---------- Decision panel: conflict → preview → approved → stale → merged ---------- */}
          <section className="rounded-2xl border-[1.5px] border-ink bg-paper-soft p-4 shadow-card">
            {mergedApprovalForPreview ? (
              <>
                <div className="m-label !text-moss">Merged · commit {mergedRecord?.id || '—'} · revision r{mergedRecord?.mergedRev ?? '?'}</div>
                <h3 className="display mt-2 text-[24px] leading-tight">Merged into {targetName}</h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">The approved combined text was committed atomically with its merge record. Both drafts, the approval and the base stay linked in history.</p>
                <div className="mt-3 rounded-xl border border-line bg-paper p-3 text-[12px]">
                  <div className="grid grid-cols-[86px_1fr] gap-y-1.5">
                    <span className="m-label">APPROVER</span><span className="font-semibold">{USERS.find((u) => u.id === mergedApprovalForPreview.approvedBy)?.name}</span>
                    <span className="m-label">OURS</span><span className="mono text-[11px] break-all">{targetName} · r{mergedApprovalForPreview.oursRev}</span>
                    <span className="m-label">THEIRS</span><span className="mono text-[11px] break-all">{sourceName} · r{mergedApprovalForPreview.theirsRev}</span>
                    <span className="m-label">HASH</span><span className="mono text-[11px] break-all">{mergedApprovalForPreview.combinedHash} · base r{mergedRecord?.baseRev ?? live.baseRev?.rev}</span>
                  </div>
                </div>
                <div className="mt-3.5 grid grid-cols-2 gap-2">
                  <button className="btn btn-primary" onClick={onOpenDoc}><Icon.Doc size={14} /> Open draft</button>
                  <button className="btn" onClick={onOpenDoc}><Icon.Download size={14} /> Export in Reader</button>
                </div>
              </>
            ) : staleApprovalForPreview && latestPreview && latestPreview.status !== 'merged' ? (
              (() => {
                const ap = staleApprovalForPreview;
                const changedBranch = curChangedLabel || (ap && oursHead && oursHead.id !== ap.oursRevId ? `${targetName} moved r${ap.oursRev} → r${oursHead.rev}` : ap && theirsHead && theirsHead.id !== ap.theirsRevId ? `${sourceName} moved r${ap.theirsRev} → r${theirsHead.rev}` : 'combined wording changed');
                let currentHash = '—';
                try { currentHash = previewIsCurrent && latestPreview ? latestPreview.combinedHash : combinedHash(applyResolutions(live.mergedBlocks, live.conflicts, resolutions), oursHead!.id, theirsHead!.id); } catch { /* unresolved */ }
                return (
                  <>
                    <div className="m-label !text-seal">Stale approval · fresh preview required</div>
                    <h3 className="display mt-2 text-[24px] leading-tight">The approval no longer matches.</h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">A partner approved a specific combined text for specific branch revisions. {ap?.staleReason || 'A branch or the combined wording changed afterwards.'} The old approval stays in history but cannot merge this result.</p>
                    <div className="mt-3 rounded-xl border border-line bg-paper p-3">
                      <div className="m-label">Approved earlier · now stale</div>
                      <div className="mono mt-1 break-all text-[11px] text-ink-faint line-through decoration-seal/70 decoration-2">{targetName} r{ap?.oursRev} + {sourceName} r{ap?.theirsRev} · {ap?.combinedHash}</div>
                      <div className="my-2.5 h-px bg-line" />
                      <div className="m-label">Current heads</div>
                      <div className="mono mt-1 break-all text-[11px] font-medium text-ink">{targetName} r{oursHead?.rev} + {sourceName} r{theirsHead?.rev} · {currentHash}</div>
                      <div className="mt-1.5 text-[11.5px] font-semibold text-seal">Δ {changedBranch}</div>
                    </div>
                    <div className="m-label mt-3.5">Next, in order</div>
                    <ol className="mt-2 space-y-2.5">
                      {[
                        ['Re-stack the current heads', `Compare ${targetName} r${oursHead?.rev} with ${sourceName} r${theirsHead?.rev} against base r${live.baseRev?.rev}.`],
                        ['Resolve any clash again', 'A changed clause needs a fresh choice and reason.'],
                        ['Generate a fresh preview and get new partner approval', 'Approval binds to the new revisions and hash.'],
                      ].map(([t, d], i) => (
                        <li key={i} className="flex gap-2.5">
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ink" />
                          <div><div className="text-[12.5px] font-semibold text-ink">{t}</div><div className="text-[11.5px] leading-snug text-ink-faint">{d}</div></div>
                        </li>
                      ))}
                    </ol>
                    <div className="mt-3.5 space-y-2">
                      {canEdit && live.conflicts.length === 0 && (
                        <button className="btn btn-primary w-full" onClick={() => { setResolutions({}); setReasonDraft({}); generatePreview(); }} disabled={!!busy || !canGenerate}>
                          {busy === 'preview' ? <Icon.Spinner size={14} /> : <Icon.Refresh size={14} />} Generate fresh preview
                        </button>
                      )}
                      {canEdit && live.conflicts.length > 0 && (
                        <div className="rounded-xl bg-ochre/10 px-3 py-2.5 text-[12px] leading-snug text-[#d7d7d7]">
                          Resolve the {live.conflicts.length} clash{live.conflicts.length > 1 ? 'es' : ''} above with a reason, then generate a fresh preview.
                        </div>
                      )}
                      <button className="btn btn-danger w-full" onClick={() => mergeNow(latestPreview)}><Icon.Stop size={14} /> Retry old merge (rejected)</button>
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-ink-faint">Retrying the old approval is rejected by the same check that runs on every merge: approval revisions and combined hash must equal the current heads and re-derived text.</p>
                  </>
                );
              })()
            ) : focusConflict ? (
              (() => {
                const c = focusConflict;
                const r = resolutions[c.id];
                const idx = live.conflicts.indexOf(c) + 1;
                const oTxt = c.ours ? blockText(c.ours) : 'Deleted in target';
                const tTxt = c.theirs ? blockText(c.theirs) : 'Deleted in source';
                const setChoice = (choice: 'ours' | 'theirs' | 'both' | 'custom') => {
                  setResolutions((prev) => {
                    const cur = prev[c.id] || { choice, reason: reasonDraft[c.id] || '' };
                    return { ...prev, [c.id]: { ...cur, choice, custom: choice === 'custom' ? (customText[c.id] || cur.custom || oTxt) : undefined } };
                  });
                  if (choice === 'custom' && !customText[c.id]) setCustomText((p) => ({ ...p, [c.id]: oTxt }));
                };
                const setReason = (v: string) => {
                  setReasonDraft((p) => ({ ...p, [c.id]: v }));
                  setResolutions((p) => ({ ...p, [c.id]: { ...(p[c.id] || { choice: 'theirs' as const }), reason: v } }));
                };
                return (
                  <>
                    <div className="m-label !text-seal">Conflict · clause {String(idx).padStart(2, '0')} · {c.clauseLabel}</div>
                    <h3 className="display mt-2 text-[24px] leading-tight">Choose the figure to keep.</h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">Both proposals stay in history. Pick one, keep both, or write combined wording — the reason is stored with the choice.</p>

                    {c.base && <div className="mt-3 rounded-xl bg-paper px-3 py-2 text-[11.5px] leading-snug text-ink-faint"><span className="m-label mr-1.5">Start</span>{blockText(c.base)}</div>}

                    <div className="mt-3 space-y-2" role="radiogroup" aria-label={`Resolution for ${c.clauseLabel}`}>
                      {[
                        { key: 'ours' as const, title: `${targetOwner}’s draft · target`, value: oTxt, tone: '#c2c2c2', color: '#d7d7d7' },
                        { key: 'theirs' as const, title: `${sourceOwner}’s draft · source`, value: tTxt, tone: '#bababa', color: '#bababa' },
                      ].map((o) => {
                        const selected = r?.choice === o.key;
                        return (
                          <button
                            key={o.key}
                            role="radio"
                            aria-checked={selected}
                            onClick={() => canEdit && setChoice(o.key)}
                            disabled={!canEdit}
                            className={`flex w-full items-start gap-3 rounded-xl border-2 px-3 py-3 text-left transition ${selected ? 'border-cobalt bg-cobalt-wash/70' : 'border-line bg-paper-soft'}`}
                          >
                            <span className={`mt-1 flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-cobalt' : 'border-ink-faint'}`}>
                              {selected && <span className="h-2.5 w-2.5 rounded-full bg-cobalt" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="m-label block">{o.title}</span>
                              <span className="mt-1 block text-[13.5px] leading-snug text-ink">{o.value}</span>
                            </span>
                            <span className="mono shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.06em]" style={{ background: `${o.tone}22`, color: o.color }}>{o.key === 'ours' ? 'target' : 'source'}</span>
                          </button>
                        );
                      })}
                    </div>

                    {canEdit && (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button onClick={() => setChoice('custom')} className={`btn btn-sm ${r?.choice === 'custom' ? '!border-cobalt !bg-cobalt !text-white' : ''}`} aria-pressed={r?.choice === 'custom'}>Write combined wording</button>
                        <button onClick={() => setChoice('both')} className={`btn btn-sm ${r?.choice === 'both' ? '!border-seal !bg-seal !text-white' : ''}`} aria-pressed={r?.choice === 'both'}>Keep both texts</button>
                      </div>
                    )}

                    {r?.choice === 'custom' && canEdit && (
                      <textarea
                        className="input mt-2"
                        rows={3}
                        value={customText[c.id] ?? r.custom ?? ''}
                        onChange={(e) => { const v = e.target.value; setCustomText((p) => ({ ...p, [c.id]: v })); setResolutions((p) => ({ ...p, [c.id]: { ...(p[c.id] || { choice: 'custom' as const, reason: '' }), choice: 'custom' as const, custom: v } })); }}
                        aria-label={`Combined wording for ${c.clauseLabel}`}
                        placeholder="Write the agreed wording…"
                      />
                    )}

                    <label htmlFor={`m-reason-${c.id}`} className="m-label mt-3.5 block">Reason for the resolution · required</label>
                    <input
                      id={`m-reason-${c.id}`}
                      className={`input mt-1.5 ${r && r.choice && !(reasonDraft[c.id] ?? r.reason ?? '').trim() ? '!border-seal' : ''}`}
                      placeholder="e.g. aligns with the 21 June replacement source — confirm with client"
                      value={reasonDraft[c.id] ?? r?.reason ?? ''}
                      onChange={(e) => { if (r?.choice || reasonDraft[c.id] !== undefined) setReason(e.target.value); else { setReasonDraft((p) => ({ ...p, [c.id]: e.target.value })); setResolutions((p) => ({ ...p, [c.id]: { ...(p[c.id] || { choice: 'theirs' as const, reason: '' }), reason: e.target.value } })); } }}
                      disabled={!canEdit}
                      aria-label={`Reason for resolving ${c.clauseLabel}`}
                    />

                    {live.conflicts.length > 1 && (
                      <div className="mt-3.5 border-t border-line pt-3">
                        <div className="m-label">All clashes in this merge</div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {live.conflicts.map((x, i) => {
                            const okRes = !!(resolutions[x.id]?.choice && (resolutions[x.id]?.reason || '').trim());
                            return <span key={x.id} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-medium ${okRes ? 'border-moss/35 bg-moss/10 text-[#d0d0d0]' : 'border-seal/35 bg-seal/[0.06] text-seal'}`}>{String(i + 1).padStart(2, '0')} {x.clauseLabel} · {okRes ? resolutions[x.id].choice : 'open'}</span>;
                          })}
                        </div>
                      </div>
                    )}

                    <div className="mt-3.5 grid grid-cols-2 gap-2">
                      <button className="btn" onClick={() => setChangeOpen(true)}><Icon.List size={14} /> Changes ({live.rows.filter((r) => r.outcome !== 'unchanged').length})</button>
                      <button className="btn btn-primary" onClick={generatePreview} disabled={!canGenerate}>
                        {busy === 'preview' ? <Icon.Spinner size={14} /> : <Icon.Merge size={14} />} Preview
                      </button>
                    </div>
                    {unresolvedConflicts.length > 0 && (
                      <p className="mt-2 text-[11.5px] font-medium leading-snug text-seal">{unresolvedConflicts.length} clash{unresolvedConflicts.length > 1 ? 'es' : ''} still need a chosen wording and a recorded reason before a preview can be generated.</p>
                    )}
                  </>
                );
              })()
            ) : latestPreview && previewIsCurrent && activeApprovalForPreview ? (
              (() => {
                const ap = activeApprovalForPreview;
                return (
                  <>
                    <div className="m-label !text-moss">Approved · exact preview · ready to merge</div>
                    <h3 className="display mt-2 text-[24px] leading-tight">Approval receipt.</h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">This approval covers only these two saved branch revisions and the combined text. Change either draft or the wording and it goes stale.</p>
                    <div className="mt-3 rounded-xl border border-line bg-paper p-3">
                      <div className="grid grid-cols-[92px_1fr] gap-y-2 text-[12px]">
                        {[
                          ['APPROVER', USERS.find((u) => u.id === ap.approvedBy)?.name || ap.approvedBy],
                          ['APPROVED AT', new Date(ap.approvedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })],
                          ['OURS', `${targetName} · r${ap.oursRev} (${oursHead?.id.slice(-6)})`],
                          ['THEIRS', `${sourceName} · r${ap.theirsRev} (${theirsHead?.id.slice(-6)})`],
                          ['HASH', `${ap.combinedHash} · base r${latestPreview.baseRev}`],
                        ].map(([k, v]) => (
                          <React.Fragment key={k}>
                            <span className="m-label self-center">{k}</span>
                            <span className={`${['OURS', 'THEIRS', 'HASH'].includes(k) ? 'mono text-[11px] break-all' : 'font-semibold'} text-ink`}>{v}</span>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                    <div className="m-label mt-3.5">Checks before merge</div>
                    <ul className="mt-2 space-y-2.5">
                      {[
                        ['Partner with current case access', `${user.name} · ${role}`],
                        ['Both branch heads match the approval', `${targetName} r${oursHead?.rev} + ${sourceName} r${theirsHead?.rev}`],
                        ['Combined text matches approved hash', `${ap.combinedHash}`],
                        ['One atomic commit with idempotent retry', 'Merged revision, head, approval and merge record save together or not at all'],
                      ].map(([t, d]) => (
                        <li key={t} className="flex gap-2.5">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-moss text-white"><Icon.Check size={11} /></span>
                          <div><div className="text-[12.5px] font-semibold text-ink">{t}</div><div className="text-[11px] leading-snug break-words text-ink-faint">{d}</div></div>
                        </li>
                      ))}
                    </ul>
                    {isPartner ? (
                      <>
                        <button className="btn btn-primary mt-4 w-full" onClick={() => mergeNow(latestPreview)} disabled={mergeBusy || !!busy}>
                          {mergeBusy || busy === 'merge' ? <Icon.Spinner size={15} /> : <Icon.Merge size={15} />} {mergeBusy ? 'Saving merge…' : `Merge into ${targetName}`}
                        </button>
                        <label className="mt-3 flex items-start gap-2 text-[11.5px] leading-snug text-ink-faint">
                          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-seal" checked={mergeFail} onChange={(e) => setMergeFail(e.target.checked)} />
                          <span><strong className="text-ink-soft">Simulate server stop at commit.</strong> All-or-nothing: either everything commits together, or the previous intact state remains.</span>
                        </label>
                      </>
                    ) : (
                      <div className="mt-4 rounded-xl bg-ink/[0.05] px-3 py-2.5 text-[12px] leading-snug text-ink-soft"><strong>Only a partner may merge.</strong> Sign in as Maya on either device — or bump a branch above to see the approval go stale.</div>
                    )}
                  </>
                );
              })()
            ) : (
              (() => {
                const pp = latestPreview && previewIsCurrent ? latestPreview : null;
                return (
                  <>
                    <div className="m-label !text-cobalt">{pp ? 'Preview generated · awaiting partner approval' : 'No preview generated yet'}</div>
                    <h3 className="display mt-2 text-[24px] leading-tight">{pp ? 'Lock the combined text.' : 'Prepare the merge preview.'}</h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
                      {pp
                        ? <>Preview <span className="mono text-[11px]">{pp.id}</span> combines {targetName} r{pp.oursRev} + {sourceName} r{pp.theirsRev} from base r{pp.baseRev}. {isPartner ? 'Approving binds your name to these exact revisions and the combined hash.' : 'Ask Maya (partner) to sign in and approve — editors can prepare and resolve, but cannot approve.'}</>
                        : live.conflicts.length > 0 ? 'Resolve every conflict with a recorded reason, then generate a preview to lock the combined text and hash.' : 'No clashes found. Generate a preview to lock the combined text and hash for partner approval.'}
                    </p>
                    {pp && (
                      <div className="mt-3 rounded-xl border border-line bg-paper p-3">
                        <div className="grid grid-cols-[78px_1fr] gap-y-1.5 text-[12px]">
                          <span className="m-label">BASE</span><span className="mono text-[11px]">r{pp.baseRev} · shared</span>
                          <span className="m-label">OURS</span><span className="mono text-[11px]">{targetName} · r{pp.oursRev}</span>
                          <span className="m-label">THEIRS</span><span className="mono text-[11px]">{sourceName} · r{pp.theirsRev}</span>
                          <span className="m-label">HASH</span><span className="mono text-[11px] break-all">{pp.combinedHash}</span>
                          <span className="m-label">DECISIONS</span><span className="text-[11.5px] leading-snug">{pp.resolutions.length ? pp.resolutions.map((rr) => `${rr.choice} — ${rr.reason}`).join(' · ') : 'No conflicts to resolve'}</span>
                        </div>
                      </div>
                    )}
                    <div className="mt-3.5 space-y-2">
                      {canEdit && (
                        <button className="btn btn-primary w-full" onClick={generatePreview} disabled={!canGenerate}>
                          {busy === 'preview' ? <Icon.Spinner size={14} /> : <Icon.Merge size={14} />} {latestPreview ? 'Generate fresh preview' : 'Generate merge preview'}
                        </button>
                      )}
                      {isPartner && pp && (
                        <button className="btn btn-primary w-full" onClick={() => approve(pp)} disabled={!!busy}><Icon.Shield size={14} /> Approve exact preview as Maya</button>
                      )}
                      {!isPartner && pp && <span className="block rounded-xl bg-ochre/15 px-3 py-2.5 text-[12px] font-medium text-[#d7d7d7]">Partner approval required — sign in as Maya to approve and merge.</span>}
                    </div>
                    {unresolvedConflicts.length > 0 && <p className="mt-2 text-[11.5px] font-medium text-seal">{unresolvedConflicts.length} clash{unresolvedConflicts.length > 1 ? 'es' : ''} still need a chosen wording and reason.</p>}
                  </>
                );
              })()
            )}
          </section>

          {/* Resolve path timeline */}
          <section className="rounded-2xl border border-line bg-paper p-3.5">
            <div className="m-label">Resolve path</div>
            <ol className="mt-3 space-y-3.5">
              {([
                { n: '00', text: 'Conflict resolved by lawyer', state: live.conflicts.length === 0 ? 'done' as StepState : stepResolve, sub: live.conflicts.length ? `${live.conflicts.filter((c) => resolutions[c.id]?.choice && (resolutions[c.id]?.reason || '').trim()).length} of ${live.conflicts.length} decided` : undefined },
                { n: '01', text: 'Fresh preview generated', state: stepPreview, sub: latestPreview && previewIsCurrent ? `hash ${latestPreview.combinedHash}` : undefined },
                { n: '02', text: 'Maya approves exact hash', state: stepApprove, sub: activeApprovalForPreview ? `approved ${new Date(activeApprovalForPreview.approvedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })}` : undefined },
                { n: '03', text: 'Atomic merge into main', state: stepMerge },
              ]).map((s, i, arr) => (
                <li key={s.n} className="relative flex gap-3">
                  {i < arr.length - 1 && <span className="absolute left-[8px] top-[20px] h-[calc(100%+4px)] w-[1.5px] bg-line" aria-hidden />}
                  <span className={`relative z-10 mt-1 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border-2 ${s.state === 'done' ? 'border-cobalt bg-cobalt' : s.state === 'current' ? 'border-cobalt bg-paper' : s.state === 'rejected' ? 'border-seal bg-seal/15' : 'border-line-strong bg-paper-soft'}`}>
                    {s.state === 'done' && <span className="h-1.5 w-1.5 rounded-full bg-paper-soft" />}
                    {s.state === 'current' && <span className="h-2 w-2 rounded-full bg-cobalt" />}
                    {s.state === 'rejected' && <Icon.X size={9} className="text-seal" />}
                  </span>
                  <div className="min-w-0">
                    <div className={`m-label ${s.state === 'rejected' ? '!text-seal' : s.state === 'todo' ? '' : '!text-cobalt'}`}>{s.n}</div>
                    <div className={`mt-0.5 text-[13px] font-semibold leading-snug ${s.state === 'todo' ? 'text-ink-faint' : s.state === 'rejected' ? 'text-seal' : 'text-ink'}`}>{s.text}</div>
                    {s.sub && <div className="mono mt-0.5 break-all text-[10px] text-ink-faint">{s.sub}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* Approval + merge history */}
          <section className="card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Approval history</div>
              <span className="m-label">{approvals.length} record{approvals.length === 1 ? '' : 's'}</span>
            </div>
            <div className="mt-3 space-y-2">
              {approvals.length === 0 && <div className="text-[12px] text-ink-faint">No approvals yet. {isPartner ? 'Approve an exact preview to create one.' : 'Only a partner can approve.'}</div>}
              {approvals.map((a) => (
                <div key={a.id} className={`rounded-xl border px-3 py-2.5 text-[12px] ${a.status === 'active' ? 'border-moss/30 bg-moss/[0.04]' : a.status === 'stale' ? 'border-seal/30 bg-seal/[0.035]' : 'border-line bg-paper/50'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold">{USERS.find((u) => u.id === a.approvedBy)?.name} approved</span>
                    <Chip tone={a.status === 'active' ? 'moss' : a.status === 'stale' ? 'seal' : 'dark'}>{a.status === 'stale' ? 'Stale — rejected' : a.status}</Chip>
                  </div>
                  <div className="mono mt-1 break-all text-[10.5px] text-ink-soft">ours r{a.oursRev} + theirs r{a.theirsRev} · base r{state.revisions.find((r) => r.id === a.baseRevId)?.rev ?? '?'} · {a.combinedHash}</div>
                  <div className="mt-0.5 text-[10.5px] text-ink-faint">{new Date(a.approvedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}</div>
                  {a.staleReason && <div className="mt-1 text-[11px] leading-snug text-seal">{a.staleReason}</div>}
                </div>
              ))}
            </div>
          </section>

          <section className="card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="eyebrow">Merge history</div>
              <span className="m-label">{merges.length} commit{merges.length === 1 ? '' : 's'}</span>
            </div>
            <div className="mt-3 space-y-2.5">
              {merges.length === 0 && <div className="text-[12px] leading-snug text-ink-faint">No completed merge yet. Each merge records both parents, shared base, approval, combined hash and actor.</div>}
              {merges.map((m) => (
                <div key={m.id} className="rounded-xl border border-moss/25 bg-moss/[0.035] px-3 py-2.5 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-ink"><Icon.Merge size={13} className="text-moss" /> {state.branches.find((b) => b.id === m.targetBranchId)?.name} ← {state.branches.find((b) => b.id === m.sourceBranchId)?.name}</span>
                    <Chip tone="moss">r{m.mergedRev}</Chip>
                  </div>
                  <div className="mono mt-1 break-all text-[10.5px] text-ink-soft">parents: ours r{m.parents.target.rev} + theirs r{m.parents.source.rev} · base r{m.baseRev}</div>
                  <div className="mt-0.5 break-all text-[10.5px] text-ink-faint">by {USERS.find((u) => u.id === m.mergedBy)?.name} · {new Date(m.mergedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} · {m.combinedHash}</div>
                </div>
              ))}
              {lastMerge && <button className="btn btn-sm w-full" onClick={onOpenDoc}><Icon.Doc size={13} /> Open merged draft in Reader</button>}
            </div>
          </section>

          {req && (
            <div className="rounded-2xl border border-line bg-paper-soft px-3.5 py-3 text-[11.5px] leading-snug text-ink-faint">
              <div>Review request <strong className="text-ink-soft">{req.title}</strong> · state <strong className="text-ink-soft">{req.status}</strong> · Draft → In Review → Approved → Merged</div>
              {isPartner && ['In Review', 'Changes Requested'].includes(req.status) && !activeApprovalForPreview && (
                <button className="btn btn-sm btn-danger mt-2.5 w-full" onClick={() => rejectRequest(req)}><Icon.X size={13} /> Request changes on {sourceName}</button>
              )}
            </div>
          )}
        </>
      )}

      {/* Request review sheet */}
      <MobileSheet open={newReqOpen} onClose={() => setNewReqOpen(false)} title="Request review" subtitle={`${sourceName} → ${targetName}`}>
        <div className="space-y-3">
          <p className="text-[12.5px] leading-relaxed text-ink-soft">Asks a partner to review merging <strong>{sourceName} r{theirsHead?.rev}</strong> into <strong>{targetName} r{oursHead?.rev}</strong>. Both drafts stay untouched until an approved merge is committed.</p>
          <div>
            <label htmlFor="m-rr-title" className="mb-1.5 block text-[12px] font-semibold text-ink-soft">Title</label>
            <input id="m-rr-title" className="input" value={reqTitle} onChange={(e) => setReqTitle(e.target.value)} />
          </div>
          <div>
            <label htmlFor="m-rr-desc" className="mb-1.5 block text-[12px] font-semibold text-ink-soft">Note for the reviewer</label>
            <textarea id="m-rr-desc" className="input" rows={3} value={reqDesc} onChange={(e) => setReqDesc(e.target.value)} />
          </div>
          <button className="btn btn-primary w-full" onClick={openRequest}><Icon.Send size={15} /> Send review request</button>
        </div>
      </MobileSheet>

      {/* Changes list sheet */}
      <MobileSheet open={changeOpen && !!live && !live.error} onClose={() => setChangeOpen(false)} title="What changes" subtitle="Non-clashing edits combine automatically" full>
        <div className="space-y-2.5">
          {(live?.rows || []).filter((r) => r.outcome !== 'unchanged').map((r) => {
            const cf = live?.conflicts.find((c) => c.blockId === r.blockId);
            const isConflict = r.outcome === 'conflict';
            const outcomeLabel =
              isConflict ? (resolutions[cf?.id || '']?.choice ? `Resolved · ${resolutions[cf!.id].choice === 'ours' ? 'kept target' : resolutions[cf!.id].choice === 'theirs' ? 'kept source' : resolutions[cf!.id].choice === 'both' ? 'kept both' : 'custom wording'}` : 'Conflict — resolve above')
                : r.outcome === 'ours' ? `Keep ${targetOwner}’s draft`
                  : r.outcome === 'theirs' ? `Keep ${sourceOwner}’s draft`
                    : r.outcome === 'deleted-ours' ? `Removed in ${targetOwner}`
                      : r.outcome === 'deleted-theirs' ? `Removed in ${sourceOwner}` : 'Combined';
            return (
              <div key={r.blockId} className={`rounded-xl border p-3 ${isConflict ? 'border-seal/35 bg-seal/[0.04]' : 'border-ink/12 bg-paper-soft'}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink">{r.clauseLabel}</span>
                  <span className={`shrink-0 text-right text-[11px] font-semibold ${isConflict ? 'text-seal' : r.outcome === 'ours' ? 'text-cobalt-deep' : r.outcome === 'theirs' ? 'text-[#d0d0d0]' : 'text-ink-faint'}`}>{outcomeLabel}</span>
                </div>
                <div className="mt-2 space-y-1.5 text-[12px] leading-snug">
                  <div className="rounded-lg bg-ink/[0.035] px-2.5 py-1.5 text-ink-faint"><span className="m-label mr-1.5">Start</span>{r.base ? blockText(r.base) : '—'}</div>
                  <div className="rounded-lg border border-mustard/30 bg-mustard/[0.06] px-2.5 py-1.5 text-ink-soft"><span className="m-label mr-1.5 !text-[#d7d7d7]">{targetName}</span>{r.ours ? blockText(r.ours) : 'Removed'}</div>
                  <div className="rounded-lg border border-cobalt/25 bg-cobalt/[0.045] px-2.5 py-1.5 text-ink-soft"><span className="m-label mr-1.5 !text-cobalt">{sourceName}</span>{r.theirs ? blockText(r.theirs) : 'Removed'}</div>
                </div>
              </div>
            );
          })}
          {(live?.rows || []).every((r) => r.outcome === 'unchanged') && <div className="rounded-xl border border-dashed border-ink/20 px-4 py-6 text-center text-[12.5px] text-ink-faint">Both branches match the shared base — no clause changes.</div>}
        </div>
      </MobileSheet>
    </div>
  );
}
