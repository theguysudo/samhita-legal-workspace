"""Task 04: review requests, merge previews, conflict resolutions, approval hash binding, atomic merge."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .deps import (
    bad_request, branch_access, conflict, doc_access, forbidden, get_current_user, has_cap, idem_lookup,
    idem_remember, log, not_found, require,
)
from .doc_service import (
    _comment_reanchor, build_merge_preview, comment_out, common_ancestor, new_id, preview_out,
    rev_out, save_revision,
)
from .merge import apply_resolutions, three_way_merge
from .models import (
    Approval, Branch, Comment, Document, MergePreview, MergeRecord, ReviewRequest, Revision, utcnow,
)
from .security import content_hash
from .realtime import hub

router = APIRouter(prefix="/api")

REVIEW_STATES = ("Draft", "In Review", "Changes Requested", "Approved", "Merged")


def rr_out(db: Session, rr: ReviewRequest) -> dict:
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    heads_ok = bool(fb and ib and fb.head_revision_id == rr.source_revision_id and ib.head_revision_id == rr.target_revision_id)
    previews = db.scalars(select(MergePreview).where(MergePreview.review_request_id == rr.id)
                          .order_by(MergePreview.created_at.desc())).all()
    approvals = db.scalars(select(Approval).where(Approval.review_request_id == rr.id)
                           .order_by(Approval.created_at.desc())).all()
    latest_approval = approvals[0] if approvals else None
    state = rr.status
    if state in ("In Review", "Changes Requested") and latest_approval and latest_approval.status == "approved" and heads_ok:
        state = "Approved"
    if rr.status == "Merged":
        state = "Merged"
    return {
        "id": rr.id, "document_id": rr.document_id, "from_branch_id": rr.from_branch_id,
        "into_branch_id": rr.into_branch_id, "from_branch_name": fb.name if fb else None,
        "into_branch_name": ib.name if ib else None, "title": rr.title, "description": rr.description,
        "source_revision_id": rr.source_revision_id, "target_revision_id": rr.target_revision_id,
        "current_from_head": fb.head_revision_id if fb else None, "current_into_head": ib.head_revision_id if ib else None,
        "heads_changed": not heads_ok, "status": state, "stored_status": rr.status,
        "requested_by": rr.requested_by, "decided_by": rr.decided_by,
        "decided_at": rr.decided_at.isoformat() + "Z" if rr.decided_at else None,
        "decision_note": rr.decision_note, "merged_revision_id": rr.merged_revision_id,
        "created_at": rr.created_at.isoformat() + "Z",
        "preview": preview_out(previews[0], db) if previews else None,
        "approvals": [approval_out(a) for a in approvals],
        "latest_approval": approval_out(latest_approval) if latest_approval else None,
    }


def approval_out(a: Approval) -> dict:
    return {"id": a.id, "preview_id": a.preview_id, "review_request_id": a.review_request_id,
            "base_revision_id": a.base_revision_id, "ours_revision_id": a.ours_revision_id,
            "theirs_revision_id": a.theirs_revision_id, "combined_hash": a.combined_hash,
            "approved_by": a.approved_by, "status": a.status, "stale_reason": a.stale_reason,
            "created_at": a.created_at.isoformat() + "Z"}


def _rr_access(db: Session, user, rr_id: str, cap: str):
    rr = db.get(ReviewRequest, rr_id)
    if rr is None:
        raise not_found()
    doc = db.get(Document, rr.document_id)
    if doc is None:
        raise not_found()
    matter, m = require(db, user, doc.matter_id, cap)
    return matter, m, doc, rr


def comments_for_rr(db: Session, rr: ReviewRequest) -> list[dict]:
    rows = db.scalars(select(Comment).where(Comment.document_id == rr.document_id, Comment.root_id.is_(None))
                      .order_by(Comment.created_at)).all()
    return [comment_out(c) for c in rows]


@router.post("/review-requests")
async def create_review_request(body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    doc_id = body.get("document_id")
    matter, m, doc = doc_access(db, user, doc_id, "request_review")
    fb = db.get(Branch, body.get("from_branch_id"))
    ib = db.get(Branch, body.get("into_branch_id"))
    if fb is None or ib is None or fb.document_id != doc.id or ib.document_id != doc.id:
        raise not_found()
    if fb.id == ib.id:
        raise bad_request("SAME_BRANCH", "Choose two different branches to compare")
    if not fb.head_revision_id or not ib.head_revision_id:
        raise bad_request("EMPTY_BRANCH", "Both branches need a saved revision")
    src = body.get("source_revision_id") or fb.head_revision_id
    tgt = body.get("target_revision_id") or ib.head_revision_id
    src_rev, tgt_rev = db.get(Revision, src), db.get(Revision, tgt)
    if (src_rev is None or tgt_rev is None or src_rev.document_id != doc.id or tgt_rev.document_id != doc.id
            or src_rev.branch_id != fb.id or tgt_rev.branch_id != ib.id):
        raise not_found()
    rr = ReviewRequest(id=new_id("rr"), document_id=doc.id, from_branch_id=fb.id, into_branch_id=ib.id,
                       source_revision_id=src, target_revision_id=tgt,
                       title=(body.get("title") or f"Merge {fb.name} into {ib.name}")[:160],
                       description=(body.get("description") or "")[:2000], status="In Review", requested_by=user.id)
    db.add(rr)
    log(db, matter.id, user.id, "review.requested", "review_request", rr.id,
        {"document_id": doc.id, "from_branch_id": fb.id, "into_branch_id": ib.id,
         "source_revision_id": src, "target_revision_id": tgt})
    db.commit()
    out = rr_out(db, rr)
    out["comments"] = comments_for_rr(db, rr)
    await hub.broadcast(ib.id, {"type": "review_requested", "review_request_id": rr.id, "document_id": doc.id})
    return out


@router.get("/documents/{doc_id}/review-requests")
def list_review_requests(doc_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    doc_access(db, user, doc_id, "view")
    rows = db.scalars(select(ReviewRequest).where(ReviewRequest.document_id == doc_id)
                      .order_by(ReviewRequest.created_at.desc())).all()
    return {"review_requests": [rr_out(db, r) for r in rows]}


@router.get("/review-requests/{rr_id}")
def get_review_request(rr_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, doc, rr = _rr_access(db, user, rr_id, "view")
    out = rr_out(db, rr)
    out["comments"] = comments_for_rr(db, rr)
    out["can"] = {"approve": has_cap(m, "approve"), "merge": has_cap(m, "merge"),
                  "edit": has_cap(m, "edit"), "request_changes": has_cap(m, "approve")}
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    out["from_head"] = rev_out(db.get(Revision, fb.head_revision_id), fb) if fb and fb.head_revision_id else None
    out["into_head"] = rev_out(db.get(Revision, ib.head_revision_id), ib) if ib and ib.head_revision_id else None
    if rr.status != "Merged" and fb and ib and fb.head_revision_id and ib.head_revision_id:
        base = common_ancestor(db, db.get(Revision, ib.head_revision_id), db.get(Revision, fb.head_revision_id))
        out["common_ancestor_id"] = base.id if base else None
    return out


@router.post("/review-requests/{rr_id}/comments")
async def comment_on_review_request(rr_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, doc, rr = _rr_access(db, user, rr_id, "comment")
    text = (body.get("body") or "").strip()
    if not text:
        raise bad_request("EMPTY_COMMENT", "Comment text is required")
    fb = db.get(Branch, rr.from_branch_id)
    if fb is None or fb.document_id != doc.id:
        raise not_found()
    c = Comment(id=new_id("cmt"), document_id=doc.id, branch_id=fb.id, origin_revision_id=fb.head_revision_id,
                body=text[:10000], author_id=user.id, location_status="anchored")
    db.add(c)
    log(db, matter.id, user.id, "review.commented", "review_request", rr.id, {"comment_id": c.id})
    db.commit()
    return comment_out(c)


@router.post("/review-requests/{rr_id}/request-changes")
async def request_changes(rr_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Partner asks for changes: In Review/Approved -> Changes Requested, open approvals become stale."""
    matter, m, doc, rr = _rr_access(db, user, rr_id, "approve")
    if rr.status == "Merged":
        raise conflict("ALREADY_MERGED", "Merged reviews cannot be reopened; open a new review request")
    rr.status = "Changes Requested"
    rr.decided_by = user.id
    rr.decided_at = utcnow()
    rr.decision_note = (body.get("note") or "")[:2000]
    for a in db.scalars(select(Approval).where(Approval.review_request_id == rr.id, Approval.status == "approved")).all():
        a.status = "stale"
        a.stale_reason = "Changes requested by partner"
    log(db, matter.id, user.id, "review.changes_requested", "review_request", rr.id)
    db.commit()
    return rr_out(db, rr)


def _rebuild_merge(db: Session, rr: ReviewRequest):
    """Recompute three-way merge from the *current* heads right now. Returns (ok, err, base, ours, theirs, res)."""
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    if not fb or not ib or not fb.head_revision_id or not ib.head_revision_id:
        return False, ("MISSING_BRANCH", "Branch or revision no longer exists"), None, None, None, None
    theirs, ours = db.get(Revision, fb.head_revision_id), db.get(Revision, ib.head_revision_id)
    base = common_ancestor(db, ours, theirs)
    if base is None:
        return False, ("NO_COMMON_ANCESTOR", "No shared starting version was found in saved history; merge stopped."), None, ours, theirs, None
    res = three_way_merge(base.blocks, ours.blocks, theirs.blocks, ours_label=ib.name, theirs_label=fb.name)
    return True, None, base, ours, theirs, res


def _validate_resolutions(res, resolutions) -> tuple[bool, str | None, list]:
    by_id = {c["id"]: c for c in res["conflicts"]}
    out = []
    if resolutions is not None and not isinstance(resolutions, list):
        return False, "resolutions must be a list", out
    for r in resolutions or []:
        if not isinstance(r, dict):
            return False, "Each resolution must be an object", out
        cid = r.get("conflict_id")
        if cid not in by_id:
            continue
        if r.get("choice") not in ("ours", "theirs", "custom", "base"):
            return False, f"Resolution for {cid} needs choice ours, theirs, custom or base", out
        if r.get("choice") in ("ours", "theirs") and not str(r.get("reason") or "").strip():
            return False, f"Resolution for {cid} needs a short reason", out
        if r.get("choice") == "custom" and not isinstance(r.get("text"), str):
            return False, f"Resolution for {cid} needs custom text", out
        out.append({"conflict_id": cid, "choice": r["choice"], "text": r.get("text"),
                    "reason": str(r.get("reason") or "").strip()[:500]})
    return True, None, out


@router.post("/review-requests/{rr_id}/preview")
async def create_preview(rr_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Prepare a fresh merge preview from the current heads, optionally applying conflict resolutions."""
    matter, m, doc, rr = _rr_access(db, user, rr_id, "edit")
    if rr.status == "Merged":
        raise conflict("ALREADY_MERGED", "This review request has already been merged")
    body = body or {}
    ok, err, base, ours, theirs, res = _rebuild_merge(db, rr)
    if not ok:
        raise conflict(err[0], err[1])
    if base.id == theirs.id:
        raise conflict("ALREADY_MERGED", "The source branch has no changes relative to the shared starting version; there is nothing new to merge.")
    v_ok, v_err, resolutions = _validate_resolutions(res, body.get("resolutions") or [])
    if not v_ok:
        raise bad_request("INVALID_RESOLUTION", v_err)
    built = build_merge_preview(db, rr, user.id, resolutions)
    if "error" in built:
        raise conflict(built["error"], built["message"])
    p = built["preview"]
    # Keep the review request's recorded head pair in step with the previewed heads.
    rr.source_revision_id, rr.target_revision_id = theirs.id, ours.id
    if rr.status in ("In Review", "Changes Requested", "Approved"):
        rr.status = "In Review"
    log(db, matter.id, user.id, "merge.preview_created", "merge_preview", p.id,
        {"review_request_id": rr.id, "base_revision_id": base.id, "ours_revision_id": ours.id,
         "theirs_revision_id": theirs.id, "unresolved": len(p.conflicts), "combined_hash": p.combined_hash})
    db.commit()
    return preview_out(p, db) | {"ready_for_approval": len(p.conflicts) == 0, "current_heads": True}


@router.post("/previews/{preview_id}/resolve")
async def resolve_preview_conflicts(preview_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Apply lawyer resolutions to an open preview (before approval). Changes the combined wording and hash."""
    p = db.get(MergePreview, preview_id)
    if p is None:
        raise not_found()
    matter, m, doc, rr = _rr_access(db, user, p.review_request_id, "edit")
    if p.status in ("merged", "superseded"):
        raise conflict("PREVIEW_CLOSED", "This preview is closed; create a fresh preview")
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    if not fb or not ib or fb.head_revision_id != p.theirs_revision_id or ib.head_revision_id != p.ours_revision_id:
        raise conflict("STALE_PREVIEW", "A branch changed since this preview was made. Create a fresh preview.")
    res = {"blocks": p.raw_blocks, "conflicts": p.all_conflicts}
    v_ok, v_err, resolutions = _validate_resolutions(res, body.get("resolutions") or [])
    if not v_ok:
        raise bad_request("INVALID_RESOLUTION", v_err)
    ap = apply_resolutions(res, [{**r, "by": user.id, "at": utcnow().isoformat() + "Z"} for r in resolutions])
    p.blocks = ap["blocks"]
    p.conflicts = ap["conflicts"]
    p.resolutions = ap["resolved"]
    p.combined_hash = content_hash(ap["blocks"])
    p.status = "open"
    # Wording changed -> any approval for this preview is no longer valid.
    for a in db.scalars(select(Approval).where(Approval.preview_id == p.id, Approval.status == "approved")).all():
        a.status = "stale"
        a.stale_reason = "Combined wording changed after approval"
    if rr.status == "Approved":
        rr.status = "In Review"
        rr.decided_by = None
        rr.decided_at = None
    # Re-resolving after approval must not leave an older still-'approved' approval on another preview.
    for old in db.scalars(select(Approval).where(Approval.review_request_id == rr.id, Approval.status == "approved")).all():
        if old.preview_id != p.id:
            old.status = "stale"
            old.stale_reason = "Combined wording changed after approval"
    log(db, matter.id, user.id, "merge.conflicts_resolved", "merge_preview", p.id,
        {"resolved": [{"choice": x["choice"]} for x in ap["resolved"]],
         "unresolved": len(ap["conflicts"]), "combined_hash": p.combined_hash})
    db.commit()
    return preview_out(p, db) | {"ready_for_approval": len(p.conflicts) == 0}


@router.get("/previews/{preview_id}")
def get_preview(preview_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    p = db.get(MergePreview, preview_id)
    if p is None:
        raise not_found()
    _rr_access(db, user, p.review_request_id, "view")
    return preview_out(p, db)


@router.post("/previews/{preview_id}/approve")
async def approve_preview(preview_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Partner approves exactly: both saved branch head revisions + the combined text hash she reviewed."""
    p = db.get(MergePreview, preview_id)
    if p is None:
        raise not_found()
    matter, m, doc, rr = _rr_access(db, user, p.review_request_id, "approve")  # partner only, current access
    if rr.status == "Merged":
        raise conflict("ALREADY_MERGED", "Review already merged")
    if p.status in ("merged", "superseded"):
        raise conflict("STALE_PREVIEW", "This preview is no longer current. Create a fresh preview from the current branches.")
    if p.conflicts:
        raise conflict("CONFLICTS_UNRESOLVED", "Resolve every conflict before approval.", unresolved=[c["id"] for c in p.conflicts])
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    if not fb or not ib or fb.head_revision_id != p.theirs_revision_id or ib.head_revision_id != p.ours_revision_id:
        p.status = "superseded"
        db.commit()
        raise conflict("STALE_APPROVAL", "A branch changed after this preview was prepared. The old preview cannot be approved; create a fresh preview.")
    # Recompute from saved history to prove the hash still matches the exact wording shown.
    ok, err, base, ours, theirs, res = _rebuild_merge(db, rr)
    if not ok:
        raise conflict(err[0], err[1])
    by_id = {c["id"]: c for c in res["conflicts"]}
    res_ok, res_err, resolutions = _validate_resolutions(res, p.resolutions or [])
    if not res_ok or len(resolutions) < len(res["conflicts"]):
        raise conflict("STALE_APPROVAL", "The combined draft would now differ from the preview. Create a fresh preview.")
    # Resolutions reference ids generated deterministically from block order; map by conflict id.
    ap = apply_resolutions(res, resolutions)
    if ap["conflicts"] or content_hash(ap["blocks"]) != p.combined_hash:
        raise conflict("STALE_APPROVAL", "The combined wording changed since this preview. Create a fresh preview.")
    if base.id != p.base_revision_id:
        raise conflict("STALE_APPROVAL", "The shared starting version changed since this preview. Create a fresh preview.")
    # Replaying the exact same approval (double click/retry) is idempotent, checked only AFTER validity above.
    existing = db.scalar(select(Approval).where(Approval.preview_id == p.id).order_by(Approval.created_at.desc()))
    if (existing is not None and existing.status == "approved" and existing.combined_hash == p.combined_hash
            and existing.ours_revision_id == ours.id and existing.theirs_revision_id == theirs.id
            and existing.base_revision_id == base.id):
        return approval_out(existing) | {"idempotent_replay": True}
    # Approving replaces any earlier approval for this review request, including one on an older preview.
    for old in db.scalars(select(Approval).where(Approval.review_request_id == rr.id, Approval.status == "approved")).all():
        old.status = "stale"
        old.stale_reason = "Superseded by a newer approval"
    for old in db.scalars(select(MergePreview).where(MergePreview.review_request_id == rr.id, MergePreview.status == "approved",
                                                      MergePreview.id != p.id)).all():
        old.status = "superseded"
    a = Approval(id=new_id("apr"), preview_id=p.id, review_request_id=rr.id, base_revision_id=base.id,
                 ours_revision_id=ours.id, theirs_revision_id=theirs.id, combined_hash=p.combined_hash,
                 approved_by=user.id, status="approved")
    db.add(a)
    p.status = "approved"
    rr.status = "Approved"
    rr.decided_by = user.id
    rr.decided_at = utcnow()
    note = (body or {}).get("note")
    rr.decision_note = note[:2000] if isinstance(note, str) else ""
    log(db, matter.id, user.id, "merge.approved", "approval", a.id,
        {"preview_id": p.id, "review_request_id": rr.id, "base_revision_id": base.id,
         "ours_revision_id": ours.id, "theirs_revision_id": theirs.id, "combined_hash": p.combined_hash})
    db.commit()
    return approval_out(a) | {"idempotent_replay": False}


@router.post("/previews/{preview_id}/merge")
async def merge_preview(preview_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Merge the approved preview into the target branch, all-or-nothing in one SQLite transaction."""
    body = body or {}
    client_request_id = body.get("client_request_id")
    if client_request_id is not None:
        if not isinstance(client_request_id, str) or not client_request_id.strip() or len(client_request_id) > 128:
            raise bad_request("INVALID_REQUEST_ID", "client_request_id must be a non-empty string (max 128 chars)")
        client_request_id = client_request_id.strip()
    p = db.get(MergePreview, preview_id)
    if p is None:
        raise not_found()
    matter, m, doc, rr = _rr_access(db, user, p.review_request_id, "merge")  # partner with current access
    # Idempotent replay of the exact same merge request -> return the existing merge, do it once.
    if client_request_id:
        prior = db.scalar(select(MergeRecord).where(MergeRecord.client_request_id == client_request_id))
        if prior is not None:
            # Same id is only a replay for the same preview; any other use is an id collision, not a silent leak.
            if prior.document_id != doc.id or prior.preview_id != p.id:
                raise conflict("REQUEST_ID_REUSED", "client_request_id was already used for another merge")
            return _merged_response(db, prior) | {"idempotent_replay": True}
    if p.status == "merged" or rr.status == "Merged":
        rec = db.scalar(select(MergeRecord).where(MergeRecord.preview_id == p.id))
        if rec is not None:
            return _merged_response(db, rec) | {"idempotent_replay": True}
        raise conflict("ALREADY_MERGED", "Review already merged")

    ap = db.scalar(select(Approval).where(Approval.preview_id == p.id).order_by(Approval.created_at.desc()))
    if ap is None:
        raise conflict("APPROVAL_REQUIRED", "A partner must approve a preview before it can be merged.")
    if ap.status != "approved":
        raise conflict("STALE_APPROVAL", f"Approval is {ap.status}: {ap.stale_reason or 'it can no longer be used'}. Create a fresh preview and get approval again.",
                       approval_id=ap.id, approval_status=ap.status)

    # ---- re-verify everything against current saved state (approval hash binding) ----
    fb, ib = db.get(Branch, rr.from_branch_id), db.get(Branch, rr.into_branch_id)
    stale_reason = None
    if not fb or not ib or fb.head_revision_id != p.theirs_revision_id or ib.head_revision_id != p.ours_revision_id:
        stale_reason = "A branch changed after this preview was approved"
    if stale_reason is None and (ap.ours_revision_id != p.ours_revision_id or ap.theirs_revision_id != p.theirs_revision_id
                                 or ap.combined_hash != p.combined_hash):
        stale_reason = "Approval does not match this preview"
    res = None
    if stale_reason is None:
        ok, err, base, ours, theirs, res = _rebuild_merge(db, rr)
        if not ok:
            raise conflict(err[0], err[1])
        if base.id != ap.base_revision_id or base.id != p.base_revision_id:
            stale_reason = "The shared starting version changed"
        else:
            res_ok, res_err, resolutions = _validate_resolutions(res, p.resolutions or [])
            if not res_ok or len(resolutions) < len(res["conflicts"]):
                stale_reason = "Conflict resolutions are no longer valid for the current branches"
            else:
                ap_blocks = apply_resolutions(res, resolutions)
                if ap_blocks["conflicts"] or content_hash(ap_blocks["blocks"]) != ap.combined_hash or content_hash(ap_blocks["blocks"]) != p.combined_hash:
                    stale_reason = "Combined wording no longer matches the approved hash"
                else:
                    merged_blocks = ap_blocks["blocks"]
    if stale_reason:
        ap.status = "stale"
        ap.stale_reason = stale_reason
        p.status = "superseded"
        rr.status = "In Review"
        rr.decided_by = None
        rr.decided_at = None
        log(db, matter.id, user.id, "merge.rejected_stale", "approval", ap.id, {"preview_id": p.id, "reason": stale_reason})
        db.commit()
        raise conflict("STALE_APPROVAL", f"{stale_reason}. Approval {ap.id} is kept in history as stale. Create a fresh preview and get approval again.",
                       approval_id=ap.id, approval_status="stale", stale_reason=stale_reason)

    # ---- atomic section: everything below commits together or not at all ----
    # The checks above and all writes below share ONE SQLite transaction (WAL). If the process stops
    # before COMMIT, SQLite rolls the whole transaction back: no revision, no head move, approval
    # still 'approved', review still 'Approved'. Unique constraints on merge_records.preview_id and
    # client_request_id stop a retry from merging twice. One uvicorn worker = no interleaving here.
    try:
        head = db.get(Revision, ib.head_revision_id)
        # Re-check the target head inside the same write transaction before mutating anything.
        if head is None or ib.head_revision_id != p.ours_revision_id:
            raise conflict("STALE_APPROVAL", "The target branch changed while merging. Nothing was changed; create a fresh preview.")
        rev = save_revision(db, ib, user.id, merged_blocks, kind="merge",
                            note=f"Merged branch '{fb.name}' into '{ib.name}' (approved by {ap.approved_by})",
                            parent_id=head.id, parent2_id=p.theirs_revision_id, base_revision_id=p.base_revision_id,
                            merged_from=[p.ours_revision_id, p.theirs_revision_id])
        rec = MergeRecord(id=new_id("mrg"), document_id=doc.id, review_request_id=rr.id, preview_id=p.id,
                          approval_id=ap.id, base_revision_id=p.base_revision_id, ours_revision_id=p.ours_revision_id,
                          theirs_revision_id=p.theirs_revision_id, merged_revision_id=rev.id,
                          resolutions=p.resolutions or [], merged_by=user.id, client_request_id=client_request_id)
        db.add(rec)
        db.flush()
        rev.merge_record_id = rec.id
        ap.status = "used"
        p.status = "merged"
        rr.status = "Merged"
        rr.merged_revision_id = rev.id
        rr.decided_by = user.id
        rr.decided_at = utcnow()
        _comment_reanchor(db, doc.id, ib.id, rev)
        log(db, matter.id, user.id, "merge.completed", "merge_record", rec.id,
            {"revision_id": rev.id, "review_request_id": rr.id, "preview_id": p.id, "approval_id": ap.id,
             "base_revision_id": p.base_revision_id, "ours_revision_id": p.ours_revision_id,
             "theirs_revision_id": p.theirs_revision_id, "target_branch_id": ib.id})
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        if client_request_id:
            rec = db.scalar(select(MergeRecord).where(MergeRecord.client_request_id == client_request_id))
            if rec is not None and rec.document_id == doc.id and rec.preview_id == p.id:
                return _merged_response(db, rec) | {"idempotent_replay": True}
        rec = db.scalar(select(MergeRecord).where(MergeRecord.preview_id == p.id))
        if rec is not None:
            return _merged_response(db, rec) | {"idempotent_replay": True}
        raise conflict("MERGE_CONFLICT", "Merge could not be saved; nothing was changed. Reload and try again.")
    except Exception:
        db.rollback()
        raise
    out = _merged_response(db, rec)
    await hub.broadcast(ib.id, {"type": "revision_saved", "branch_id": ib.id, "revision_id": rev.id,
                                "revision": rev_out(rev, ib), "author_id": user.id, "editor_id": None,
                                "merged": True})
    await hub.broadcast(fb.id, {"type": "branch_merged", "review_request_id": rr.id, "merged_revision_id": rev.id})
    return out


def _merged_response(db: Session, rec: MergeRecord) -> dict:
    rev = db.get(Revision, rec.merged_revision_id)
    ib = db.get(Branch, rev.branch_id) if rev else None
    return {
        "status": "merged", "merge_record_id": rec.id, "revision": rev_out(rev, ib) if rev else None,
        "merged_revision_id": rec.merged_revision_id, "preview_id": rec.preview_id, "approval_id": rec.approval_id,
        "base_revision_id": rec.base_revision_id, "ours_revision_id": rec.ours_revision_id,
        "theirs_revision_id": rec.theirs_revision_id, "resolutions": rec.resolutions,
        "merged_by": rec.merged_by, "created_at": rec.created_at.isoformat() + "Z",
        "review_request_id": rec.review_request_id, "document_id": rec.document_id,
        "idempotent_replay": False,
    }


@router.get("/documents/{doc_id}/merges")
def list_merges(doc_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    doc_access(db, user, doc_id, "view")
    recs = db.scalars(select(MergeRecord).where(MergeRecord.document_id == doc_id)
                      .order_by(MergeRecord.created_at.desc())).all()
    return {"merges": [_merged_response(db, r) | {"idempotent_replay": None} for r in recs]}


@router.get("/approvals/{approval_id}")
def get_approval(approval_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    a = db.get(Approval, approval_id)
    if a is None:
        raise not_found()
    _rr_access(db, user, a.review_request_id, "view")
    return approval_out(a)
