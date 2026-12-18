"""Core document/branch/revision/comment/merge logic shared by HTTP routes, WS and seed.

All functions are synchronous and expect the caller to commit. Caller already checked permissions.
"""
import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .docx_io import block_text, doc_text, new_block_id, normalize_block
from .merge import apply_resolutions, three_way_merge
from .models import (
    Activity, Approval, Branch, Comment, Document, DocumentSourceLink, EditConflict, MergePreview,
    MergeRecord, ReviewRequest, Revision, StoredFile, utcnow,
)
from .security import content_hash


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def rev_out(r: Revision, branch: Branch | None = None, full: bool = True) -> dict:
    d = {
        "id": r.id, "document_id": r.document_id, "branch_id": r.branch_id,
        "branch_name": branch.name if branch else None,
        "seq": r.seq, "parent_id": r.parent_id, "parent2_id": r.parent2_id,
        "base_revision_id": r.base_revision_id, "merged_from": r.merged_from,
        "merge_record_id": r.merge_record_id, "author_id": r.author_id, "kind": r.kind,
        "note": r.note, "content_hash": r.content_hash, "text": r.plain_text,
        "created_at": r.created_at.isoformat() + "Z",
    }
    if full:
        d["blocks"] = r.blocks
    return d


def get_revision(db: Session, doc_id: str, revision_id: str) -> Revision | None:
    r = db.get(Revision, revision_id)
    if r is None or r.document_id != doc_id:
        return None
    return r


def save_revision(db: Session, branch: Branch, author_id: str, blocks: list, *, kind: str,
                  note: str = "", parent_id: str | None = None, parent2_id: str | None = None,
                  base_revision_id: str | None = None, merged_from: list | None = None) -> Revision:
    """Insert a new immutable revision and advance the branch head. Never mutates old revisions."""
    blocks = [normalize_block(dict(b)) for b in blocks]
    seq = (db.scalar(select(func.max(Revision.seq)).where(Revision.branch_id == branch.id)) or 0) + 1
    r = Revision(
        id=new_id("rev"), document_id=branch.document_id, branch_id=branch.id, seq=seq,
        parent_id=parent_id if parent_id is not None else branch.head_revision_id,
        parent2_id=parent2_id, base_revision_id=base_revision_id, merged_from=merged_from,
        author_id=author_id, kind=kind, note=note, blocks=blocks,
        plain_text=doc_text(blocks), content_hash=content_hash(blocks),
    )
    db.add(r)
    db.flush()
    branch.head_revision_id = r.id
    return r


def create_branch(db: Session, doc: Document, name: str, from_revision_id: str, user_id: str,
                  parent_branch: Branch | None = None) -> Branch:
    src = get_revision(db, doc.id, from_revision_id)
    if src is None:
        raise ValueError("revision not found")
    b = Branch(id=new_id("br"), document_id=doc.id, name=name, base_revision_id=src.id,
               created_by=user_id, head_revision_id=None)
    db.add(b)
    db.flush()
    # New branch gets exactly one starting revision (same text, new id) so every branch head is a real revision.
    head = save_revision(db, b, user_id, [dict(x) for x in src.blocks], kind="branch",
                         note=f"Branched from {src.id}", parent_id=src.id)
    return b


def common_ancestor(db: Session, a: Revision, b: Revision) -> Revision | None:
    """Newest revision reachable from both a and b via parent links (including both inputs of merges)."""
    def ancestors(start: Revision) -> list[Revision]:
        order, seen, stack = [], set(), [start]
        while stack:
            cur = stack.pop(0)
            if cur is None or cur.id in seen:
                continue
            seen.add(cur.id)
            order.append(cur)
            for pid in (cur.parent_id, cur.parent2_id):
                if pid:
                    p = db.get(Revision, pid)
                    if p is not None:
                        stack.append(p)
        return order

    anc_b = {r.id: r for r in ancestors(b)}
    for r in ancestors(a):
        if r.id in anc_b:
            return r
    return None


def is_ancestor(db: Session, ancestor_id: str, r: Revision) -> bool:
    """True if ancestor_id is r itself or reachable from r through parent links."""
    seen, stack = set(), [r]
    while stack:
        cur = stack.pop()
        if cur is None or cur.id in seen:
            continue
        seen.add(cur.id)
        if cur.id == ancestor_id:
            return True
        for pid in (cur.parent_id, cur.parent2_id):
            if pid:
                p = db.get(Revision, pid)
                if p is not None:
                    stack.append(p)
    return False


def revision_has_ancestor(db: Session, ancestor_id: str, r: Revision) -> bool:
    seen, stack = set(), [r]
    while stack:
        cur = stack.pop()
        if cur is None or cur.id in seen:
            continue
        seen.add(cur.id)
        if cur.id == ancestor_id:
            return True
        for pid in (cur.parent_id, cur.parent2_id):
            if pid:
                p = db.get(Revision, pid)
                if p is not None:
                    stack.append(p)
    return False


def branch_of_revision(db: Session, r: Revision) -> Branch | None:
    return db.get(Branch, r.branch_id)


# ---- comments anchoring ---------------------------------------------------

def _comment_reanchor(db: Session, doc_id: str, branch_id: str, head: Revision, before: Revision | None = None) -> list[dict]:
    """After a new revision is saved, check open comments on this branch.

    - block still exists: keep location; adjust quote offsets to the new block text if quote is still present
      (exact search inside the same block only), else keep offsets and mark location_unresolved.
    - block deleted/missing: mark location_unresolved with reason block_deleted; never reattach to other text.
    """
    from .docx_io import block_text

    blocks = {b["id"]: block_text(b) for b in head.blocks}
    changed = []
    rows = db.scalars(select(Comment).where(Comment.document_id == doc_id, Comment.branch_id == branch_id,
                                             Comment.root_id.is_(None))).all()
    for c in rows:
        if c.block_id is None:
            continue
        if c.block_id in blocks:
            text = blocks[c.block_id]
            if c.quote and c.quote not in text:
                # Paragraph edited so the quoted passage no longer exists -> needs another review, keep original anchor.
                if c.location_status != "location_unresolved":
                    c.location_status = "location_unresolved"
                    c.unresolved_revision_id = head.id
                    c.unresolved_reason = "quote_changed"
                    changed.append({"id": c.id, "location_status": c.location_status})
            else:
                if c.quote:
                    idx = text.find(c.quote)
                    if idx >= 0 and (c.start != idx or c.end != idx + len(c.quote)):
                        c.start, c.end = idx, idx + len(c.quote)
                if c.location_status == "location_unresolved":
                    c.location_status = "anchored"
                    c.unresolved_revision_id = None
                    c.unresolved_reason = None
                changed.append({"id": c.id, "location_status": c.location_status})
        else:
            if c.location_status != "location_unresolved" or c.unresolved_reason != "block_deleted":
                c.location_status = "location_unresolved"
                c.unresolved_revision_id = head.id
                c.unresolved_reason = "block_deleted"
                changed.append({"id": c.id, "location_status": c.location_status})
    return changed


def comment_out(c: Comment, head: Revision | None = None) -> dict:
    from .docx_io import block_text

    d = {
        "id": c.id, "document_id": c.document_id, "branch_id": c.branch_id,
        "origin_revision_id": c.origin_revision_id, "root_id": c.root_id or c.id, "parent_id": c.parent_id,
        "block_id": c.block_id, "start": c.start, "end": c.end, "quote": c.quote, "body": c.body,
        "author_id": c.author_id, "status": c.status, "location_status": c.location_status,
        "unresolved_reason": c.unresolved_reason, "unresolved_revision_id": c.unresolved_revision_id,
        "resolved_by": c.resolved_by, "resolved_at": c.resolved_at.isoformat() + "Z" if c.resolved_at else None,
        "created_at": c.created_at.isoformat() + "Z",
    }
    if head is not None and c.block_id:
        blk = next((b for b in head.blocks if b["id"] == c.block_id), None)
        d["block_text"] = block_text(blk) if blk else None
        d["block_present"] = blk is not None
    return d


# ---- realtime edit with idempotency and 3-way merge -----------------------

def apply_edit(db: Session, branch: Branch, author_id: str, base_revision_id: str | None, blocks: list,
               note: str = "", allow_conflict: bool = True) -> dict:
    """Apply a full-block snapshot edit relative to base_revision_id.

    - base == head: fast-forward, new revision.
    - base is an ancestor of head: three-way merge (base, head, incoming). No conflicts -> new revision;
      conflicts -> saved in edit_conflicts, head unchanged, caller shows both for resolution.
    - base not an ancestor (unknown/foreign): ValueError("unknown_base").
    """
    head = db.get(Revision, branch.head_revision_id) if branch.head_revision_id else None
    if head is None:
        raise ValueError("branch has no head")
    if base_revision_id is None:
        base_revision_id = head.id
    base = db.get(Revision, base_revision_id)
    if base is None or base.document_id != branch.document_id:
        raise ValueError("unknown_base")
    if base.id == head.id:
        r = save_revision(db, branch, author_id, blocks, kind="edit", note=note, parent_id=head.id)
        anchored = _comment_reanchor(db, branch.document_id, branch.id, r)
        return {"status": "saved", "revision": r, "conflict": None, "anchored_changes": anchored}
    if not revision_has_ancestor(db, base.id, head):
        raise ValueError("unknown_base")
    res = three_way_merge(base.blocks, head.blocks, blocks, ours_label="current draft", theirs_label="your edit")
    if res["conflicts"]:
        if not allow_conflict:
            return {"status": "conflict", "revision": None, "conflict": None, "merge": res}
        c = EditConflict(
            id=new_id("ec"), document_id=branch.document_id, branch_id=branch.id, base_revision_id=base.id,
            head_revision_id=head.id, author_id=author_id, draft_blocks=res["blocks"],
            incoming_blocks=blocks, conflicts=res["conflicts"],
        )
        db.add(c)
        db.flush()
        return {"status": "conflict", "revision": None, "conflict": c, "merge": res}
    r = save_revision(db, branch, author_id, res["blocks"], kind="merged_edit", note=note or "Merged offline edit",
                      parent_id=head.id)
    anchored = _comment_reanchor(db, branch.document_id, branch.id, r)
    return {"status": "saved", "revision": r, "conflict": None, "anchored_changes": anchored, "auto_merged": True}


# ---- merge previews, approvals, merges ------------------------------------

def build_merge_preview(db: Session, rr: ReviewRequest, user_id: str, resolutions: list | None = None) -> dict:
    """Build (or rebuild) a preview from current branch heads. Returns dict; doesn't commit.

    If the starting revision is unclear, returns {"error": code, "message": ...} and creates nothing.
    """
    doc = db.get(Document, rr.document_id)
    from_b = db.get(Branch, rr.from_branch_id)
    into_b = db.get(Branch, rr.into_branch_id)
    if not (doc and from_b and into_b and from_b.head_revision_id and into_b.head_revision_id):
        return {"error": "MISSING_BRANCH", "message": "Document or branch no longer exists"}
    theirs = db.get(Revision, from_b.head_revision_id)
    ours = db.get(Revision, into_b.head_revision_id)
    base = common_ancestor(db, ours, theirs)
    if base is None:
        return {"error": "NO_COMMON_ANCESTOR", "message": "No shared starting version was found in saved history; cannot merge safely."}
    if base.id == theirs.id:
        return {"error": "ALREADY_MERGED", "message": "The source branch makes no changes relative to the shared starting version (already merged or unchanged)."}
    res = three_way_merge(base.blocks, ours.blocks, theirs.blocks, ours_label=into_b.name, theirs_label=from_b.name,
                          align_by_text=False)
    resolved = []
    blocks = res["blocks"]
    remaining = res["conflicts"]
    if resolutions:
        ap = apply_resolutions(res, resolutions)
        blocks, remaining, resolved = ap["blocks"], ap["conflicts"], ap["resolved"]
    h = content_hash(blocks)
    # supersede older open previews for this review request
    for old in db.scalars(select(MergePreview).where(MergePreview.review_request_id == rr.id,
                                                      MergePreview.status == "open")).all():
        old.status = "superseded"
    p = MergePreview(
        id=new_id("mp"), review_request_id=rr.id, document_id=doc.id, base_revision_id=base.id,
        ours_revision_id=ours.id, theirs_revision_id=theirs.id, draft_blocks=res["draft_blocks"],
        raw_blocks=res["blocks"], all_conflicts=res["conflicts"], conflicts=remaining,
        resolutions=resolved, blocks=blocks, combined_hash=h, created_by=user_id,
    )
    open_comments = db.scalars(select(Comment).where(Comment.document_id == doc.id,
                                                     Comment.branch_id == from_b.id,
                                                     Comment.root_id.is_(None), Comment.status == "open")).all()
    p.open_comments = [{"id": c.id, "block_id": c.block_id, "quote": c.quote, "body": c.body,
                        "author_id": c.author_id, "location_status": c.location_status} for c in open_comments]
    db.add(p)
    db.flush()
    # A newer preview makes any earlier approval for this review request stale (content changed after approval).
    for ap_row in db.scalars(select(Approval).where(Approval.review_request_id == rr.id,
                                                     Approval.status == "approved")).all():
        if ap_row.preview_id != p.id:
            ap_row.status = "stale"
            ap_row.stale_reason = "A newer preview was generated after this approval"
    return {"preview": p, "base": base, "ours": ours, "theirs": theirs}


def preview_out(p: MergePreview, db: Session | None = None) -> dict:
    approver = None
    status = p.status
    if db is not None:
        ap = db.scalar(select(Approval).where(Approval.preview_id == p.id).order_by(Approval.created_at.desc()))
        if ap is not None:
            approver = {"id": ap.id, "approved_by": ap.approved_by, "status": ap.status,
                        "stale_reason": ap.stale_reason, "created_at": ap.created_at.isoformat() + "Z"}
    return {
        "id": p.id, "review_request_id": p.review_request_id, "document_id": p.document_id,
        "base_revision_id": p.base_revision_id, "ours_revision_id": p.ours_revision_id,
        "theirs_revision_id": p.theirs_revision_id, "blocks": p.blocks, "draft_blocks": p.draft_blocks,
        "raw_blocks": p.raw_blocks,
        "all_conflicts": [{k: v for k, v in c.items() if k not in ("ours_blocks", "theirs_blocks", "ours", "theirs")}
                          for c in (p.all_conflicts or [])],
        "conflicts": p.conflicts, "resolutions": p.resolutions, "combined_hash": p.combined_hash,
        "text": doc_text(p.blocks), "draft_text": doc_text(p.draft_blocks),
        "open_comments": p.open_comments, "status": status,
        "approval": approver, "created_by": p.created_by, "created_at": p.created_at.isoformat() + "Z",
    }


def current_heads_match(db: Session, p: MergePreview) -> tuple[bool, str | None]:
    rr = db.get(ReviewRequest, p.review_request_id)
    if rr is None:
        return False, "Review request no longer exists"
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    if fb is None or ib is None:
        return False, "A branch no longer exists"
    if fb.head_revision_id != p.theirs_revision_id:
        return False, "Source branch changed after this preview/approval"
    if ib.head_revision_id != p.ours_revision_id:
        return False, "Target branch changed after this preview/approval"
    return True, None


def recompute_hash(db: Session, p: MergePreview) -> str:
    """Hash the combined text implied by the preview's stored blocks (the exact wording reviewed)."""
    return content_hash(p.blocks)
