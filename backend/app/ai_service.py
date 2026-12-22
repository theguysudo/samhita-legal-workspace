"""AI rewrite request state machine. Prepared demo replies only; no model or API key needed.

The prepared reply simulates model output. Permissions, version/selection/context checks, attempt
identity, cancellation and accept/reject/undo are real and run on every delivery and application.
"""
import re
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .doc_service import new_id, rev_out, save_revision
from .deps import access, has_cap
from .models import AIProposal, AIRequest, Branch, CaseContext, Document, Revision, utcnow
from .security import content_hash


# ---- prepared demo rewriter ----------------------------------------------

_RULES = [
    (r"\baggregate liability\b", "total liability"),
    (r"\bshall not exceed\b", "is limited to"),
    (r"\bin the event that\b", "if"),
    (r"\bprior to\b", "before"),
    (r"\bshall\b", "must"),
    (r"\bnotwithstanding\b", "despite"),
    (r"\bwith respect to\b", "for"),
]


def demo_rewrite(text: str, instruction: str = "") -> str:
    """Deterministic 'clearer wording' reply for the demo provider. No network, no model."""
    out = text
    for pat, repl in _RULES:
        new = re.sub(pat, repl, out, flags=re.I)
        if new != out:
            # keep sentence-initial capital on first word
            if new[:1].islower():
                new = new[0].upper() + new[1:]
            out = new
    if out.strip() == text.strip():
        stripped = text.strip()
        out = ("In clearer terms, " + stripped[0].lower() + stripped[1:]) if stripped and not stripped[0].islower() else stripped
    return out


# ---- request creation -----------------------------------------------------

def create_request(db: Session, user, matter_id: str, doc: Document, branch: Branch, *,
                   instruction: str, selection: dict, context_ids: list[str] | None,
                   service: str = "demo", demo_fail: bool = False) -> AIRequest:
    allowed = get_settings().ai_allowed_services
    if service not in allowed:
        raise PermissionError(f"AI service '{service}' is not in the allowlist")
    head = db.get(Revision, branch.head_revision_id) if branch.head_revision_id else None
    if head is None:
        raise ValueError("branch has no saved revision")
    sel = _validate_selection(head, selection)
    snap = []
    for cid in (context_ids or []):
        ctx = db.get(CaseContext, cid)
        if ctx is None or ctx.matter_id != matter_id or ctx.status != "active":
            raise LookupError("context not found in this matter")
        snap.append({"id": ctx.id, "root_id": ctx.root_id, "version": ctx.version, "title": ctx.title,
                     "text": ctx.text, "source": ctx.source_ref})
    req = AIRequest(
        id=new_id("ai"), matter_id=matter_id, document_id=doc.id, branch_id=branch.id,
        input_revision_id=head.id, instruction=instruction, selection=sel, context_snapshot=snap,
        service=service, requested_by=user.id, status="queued", attempt=1,
        attempt_token=uuid.uuid4().hex, progress=0, status_reason="demo_fail" if demo_fail else None,
    )
    db.add(req)
    db.flush()
    return req


def _validate_selection(head: Revision, selection: dict) -> dict:
    if not isinstance(selection, dict):
        raise ValueError("selection must be an object")
    block_id = selection.get("block_id")
    start, end = selection.get("start"), selection.get("end")
    text = selection.get("text")
    blk = next((b for b in head.blocks if b["id"] == block_id), None)
    if blk is None:
        raise ValueError("selection block not found in current revision")
    from .docx_io import block_text

    btxt = block_text(blk)
    if (type(start) is not int or type(end) is not int or not (0 <= start < end <= len(btxt))):
        raise ValueError("selection offsets out of range")
    if text is None:
        text = btxt[start:end]
    if btxt[start:end] != text:
        raise ValueError("selection text does not match the current revision at those offsets")
    return {"block_id": block_id, "start": start, "end": end, "text": text}


def start_running(db: Session, req: AIRequest) -> bool:
    """queued -> running (only the current attempt). Returns False if cancelled/delivered meanwhile."""
    if req.status != "queued":
        return False
    req.status = "running"
    req.progress = 40
    return True


# ---- delivery -------------------------------------------------------------

def deliver(db: Session, req: AIRequest, *, attempt: int | None = None, token: str | None = None,
            mode: str = "ok", proposed_text: str | None = None, error_text: str | None = None) -> dict:
    """Deliver a (prepared/simulated) reply for the request.

    - Replies for an older attempt, or after cancel/complete, are recorded as last_late_reply and ignored.
    - A reply whose input revision, selection or context no longer matches is stored as a *stale* proposal:
      visible to the reviewer, never applicable. Nothing touches the draft.
    """
    db.refresh(req)
    existing = db.scalar(select(AIProposal).where(AIProposal.request_id == req.id, AIProposal.attempt == req.attempt))
    if req.status in ("cancelled", "stale", "completed"):
        # After a retry the request is queued again; a late reply for an old attempt must still report stale_attempt.
        reason = "stale_attempt" if (attempt is not None and attempt != req.attempt) else f"request_{req.status}"
        req.last_late_reply = {"attempt": attempt if attempt is not None else req.attempt, "mode": mode,
                               "at": utcnow().isoformat(), "reason": reason}
        return {"applied": False, "reason": reason, "request": req,
                "proposal": existing if req.status == "completed" else None}
    if attempt is not None and attempt != req.attempt:
        req.last_late_reply = {"attempt": attempt, "mode": mode, "at": utcnow().isoformat(), "reason": "stale_attempt"}
        return {"applied": False, "reason": "stale_attempt", "request": req, "proposal": existing}
    if token is not None and token != req.attempt_token:
        req.last_late_reply = {"attempt": attempt if attempt is not None else req.attempt, "mode": mode,
                               "at": utcnow().isoformat(), "reason": "stale_attempt_token"}
        return {"applied": False, "reason": "stale_attempt", "request": req, "proposal": existing}
    # Duplicate delivery of an already-delivered reply (same current attempt): return the existing proposal once.
    if existing is not None:
        return {"applied": False, "reason": "duplicate_reply", "request": req, "proposal": existing}
    if req.status == "queued":
        req.status = "running"
    if mode == "error" or (mode == "ok" and req.status_reason == "demo_fail"):
        req.status = "failed"
        req.error = error_text or "The rewrite provider did not return a result."
        req.progress = 0
        req.status_reason = "provider_error"
        return {"applied": False, "reason": "failed", "request": req, "proposal": None}
    if mode == "fail":
        req.status = "failed"
        req.error = error_text or "Simulated provider error."
        req.progress = 0
        req.status_reason = "provider_error"
        return {"applied": False, "reason": "failed", "request": req, "proposal": None}

    sel = req.selection
    proposed = proposed_text.strip() if isinstance(proposed_text, str) and proposed_text.strip() else demo_rewrite(sel["text"], req.instruction)
    reason = _staleness(db, req, req.requested_by)
    proposal = AIProposal(
        id=new_id("prop"), request_id=req.id, attempt=req.attempt,
        status="proposed" if reason is None else "stale", block_id=sel["block_id"],
        start=sel["start"], end=sel["end"], old_text=sel["text"], proposed_text=proposed,
        input_revision_id=req.input_revision_id, context_snapshot=req.context_snapshot,
        source_refs=[{"type": "selection", "block_id": sel["block_id"], "start": sel["start"],
                      "end": sel["end"], "revision_id": req.input_revision_id}]
        + [{"type": "context", "id": c["id"], "version": c["version"], "title": c["title"],
            "source": c.get("source", "")} for c in req.context_snapshot],
        stale_reason=reason,
    )
    db.add(proposal)
    req.progress = 100
    if reason is None:
        req.status = "waiting_review"
        req.status_reason = None
    else:
        req.status = "stale"
        req.status_reason = reason
    db.flush()
    return {"applied": reason is None, "reason": reason, "request": req, "proposal": proposal}


def _staleness(db: Session, req: AIRequest, user_id: str) -> str | None:
    """Re-check everything that could have changed since the request was created. None = still valid."""
    from .models import User
    from .docx_io import block_text

    user = db.get(User, user_id)
    if user is None or not user.active:
        return "access_removed"
    try:
        _, m = access(db, user, req.matter_id)
    except Exception:
        return "access_removed"
    if not has_cap(m, "edit"):
        return "access_removed"
    branch = db.get(Branch, req.branch_id)
    if branch is None:
        return "branch_missing"
    doc = db.get(Document, req.document_id)
    if doc is None or doc.matter_id != req.matter_id or branch.document_id != doc.id or branch.head_revision_id != req.input_revision_id:
        return "input_version_changed"
    head = db.get(Revision, branch.head_revision_id)
    sel = req.selection
    blk = next((b for b in head.blocks if b["id"] == sel["block_id"]), None)
    if blk is None:
        return "selection_changed"
    btxt = block_text(blk)
    if sel["end"] > len(btxt) or btxt[sel["start"]:sel["end"]] != sel["text"]:
        return "selection_changed"
    for snap in req.context_snapshot:
        ctx = db.get(CaseContext, snap["id"])
        if ctx is None or ctx.matter_id != req.matter_id or ctx.status != "active" or ctx.version != snap["version"]:
            return "context_changed"
        if content_hash([{"runs": [{"text": ctx.text}]}]) != content_hash([{"runs": [{"text": snap["text"]}]}]):
            return "context_changed"
    return None


# ---- actions --------------------------------------------------------------

def cancel(db: Session, req: AIRequest) -> dict:
    if req.status in ("completed", "cancelled"):
        return {"ok": False, "code": "ALREADY_FINISHED"}
    if req.status == "failed":
        return {"ok": False, "code": "ALREADY_FINISHED"}
    req.status = "cancelled"
    req.status_reason = "cancelled_by_user"
    for prop in db.scalars(select(AIProposal).where(AIProposal.request_id == req.id)).all():
        if prop.status == "proposed":
            prop.status = "stale"
            prop.stale_reason = "request_cancelled"
    return {"ok": True}


def retry(db: Session, req: AIRequest) -> dict:
    if req.status not in ("failed", "cancelled", "stale"):
        return {"ok": False, "code": "NOT_RETRYABLE"}
    req.attempt += 1
    req.attempt_token = uuid.uuid4().hex
    req.status = "queued"
    req.progress = 0
    req.error = None
    req.status_reason = None
    req.outcome = None
    req.last_late_reply = None
    return {"ok": True}


def accept(db: Session, req: AIRequest, proposal: AIProposal, user) -> dict:
    """Apply the proposal as a normal revision. Returns {"ok": True, "revision"} or {"ok": False, "code", ...}."""
    db.refresh(req)
    db.refresh(proposal)
    if proposal.status == "accepted":
        return {"ok": False, "code": "PROPOSAL_ALREADY_APPLIED", "revision_id": proposal.applied_revision_id,
                "message": "This proposal was already accepted; no second revision was created."}
    if proposal.status != "proposed":
        return {"ok": False, "code": "PROPOSAL_NOT_AVAILABLE", "message": f"Proposal is {proposal.status}."}
    if req.status != "waiting_review" or proposal.attempt != req.attempt:
        return {"ok": False, "code": "PROPOSAL_NOT_CURRENT", "message": "This proposal is not the current attempt."}
    reason = _staleness(db, req, user.id)
    if reason is not None:
        proposal.status = "stale"
        proposal.stale_reason = reason
        req.status = "stale"
        req.status_reason = reason
        return {"ok": False, "code": "PROPOSAL_STALE", "reason": reason,
                "message": f"Proposal cannot be applied: {reason.replace('_', ' ')}."}
    branch = db.get(Branch, req.branch_id)
    head = db.get(Revision, branch.head_revision_id)
    sel = proposal  # block_id/start/end/old_text/proposed_text
    new_blocks, found = [], False
    for b in head.blocks:
        if b["id"] == sel.block_id:
            found = True
            new_blocks.append(_replace_in_block(b, sel.start, sel.end, sel.proposed_text))
        else:
            new_blocks.append(b)
    if not found:
        proposal.status = "stale"
        proposal.stale_reason = "selection_changed"
        req.status = "stale"
        req.status_reason = "selection_changed"
        return {"ok": False, "code": "PROPOSAL_STALE", "reason": "selection_changed",
                "message": "Proposal cannot be applied: selection changed."}
    rev = save_revision(db, branch, user.id, new_blocks, kind="ai_accept",
                        note=f"Accepted AI rewrite {req.id} (attempt {proposal.attempt})", parent_id=head.id)
    proposal.status = "accepted"
    proposal.applied_revision_id = rev.id
    req.status = "completed"
    req.outcome = "accepted"
    req.progress = 100
    from .doc_service import _comment_reanchor
    _comment_reanchor(db, branch.document_id, branch.id, rev)
    return {"ok": True, "revision": rev}


def _replace_in_block(block: dict, start: int, end: int, new_text: str) -> dict:
    """Replace a character range inside a block, preserving run formatting around the edit."""
    runs = list(block.get("runs", []))
    pos, out, inserted = 0, [], False
    for r in runs:
        text = r.get("text", "")
        rs, re_ = pos, pos + len(text)
        pos = re_
        if re_ <= start:
            out.append(dict(r))
            continue
        if rs >= end:
            if not inserted:
                out.append({"text": new_text, "bold": r.get("bold", False), "italic": r.get("italic", False)})
                inserted = True
            out.append(dict(r))
            continue
        # run overlaps [start, end)
        before = text[: max(0, start - rs)]
        after = text[max(0, end - rs):] if re_ > end else ""
        if before:
            out.append({**r, "text": before})
        if not inserted:
            out.append({"text": new_text, "bold": r.get("bold", False), "italic": r.get("italic", False)})
            inserted = True
        if after:
            out.append({**r, "text": after})
    if not inserted:
        fmt = {"bold": False, "italic": False}
        out.append({"text": new_text, **fmt})
    merged = []
    for r in out:
        if not r.get("text"):
            continue
        if merged and merged[-1].get("bold") == r.get("bold") and merged[-1].get("italic") == r.get("italic"):
            merged[-1] = {**merged[-1], "text": merged[-1]["text"] + r["text"]}
        else:
            merged.append(dict(r))
    return {**block, "runs": merged}


def undo(db: Session, req: AIRequest, proposal: AIProposal, user) -> dict:
    if proposal.status != "accepted":
        return {"ok": False, "code": "NOT_ACCEPTED", "message": "Only an accepted proposal can be undone."}
    if proposal.undo_revision_id:
        return {"ok": False, "code": "ALREADY_UNDONE", "revision_id": proposal.undo_revision_id}
    branch = db.get(Branch, req.branch_id)
    head = db.get(Revision, branch.head_revision_id)
    if head.id != proposal.applied_revision_id:
        return {"ok": False, "code": "UNDO_CONFLICT",
                "message": "The branch has newer revisions after this proposal. Revert it as a new edit instead."}
    new_blocks, found = [], False
    for b in head.blocks:
        if b["id"] == proposal.block_id:
            found = True
            new_blocks.append(_replace_in_block(b, proposal.start, proposal.start + len(proposal.proposed_text),
                                                proposal.old_text))
        else:
            new_blocks.append(b)
    if not found:
        return {"ok": False, "code": "UNDO_CONFLICT", "message": "The edited paragraph no longer exists."}
    rev = save_revision(db, branch, user.id, new_blocks, kind="ai_undo",
                        note=f"Undid AI rewrite {req.id}", parent_id=head.id)
    proposal.status = "undone"
    proposal.undo_revision_id = rev.id
    req.outcome = "undone"
    return {"ok": True, "revision": rev}


def update_context(db: Session, ctx: CaseContext, *, text: str | None, title: str | None,
                   source_ref: str | None, user_id: str) -> CaseContext:
    """Correction creates a new version row and supersedes the old one (history stays)."""
    new = CaseContext(
        id=new_id("ctx"), matter_id=ctx.matter_id, root_id=ctx.root_id, version=ctx.version + 1,
        title=title if title is not None else ctx.title, text=text if text is not None else ctx.text,
        source_ref=source_ref if source_ref is not None else ctx.source_ref, status="active",
        created_by=user_id,
    )
    ctx.status = "superseded"
    ctx.updated_at = utcnow()
    db.add(new)
    db.flush()
    return new
