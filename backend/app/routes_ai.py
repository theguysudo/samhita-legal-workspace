"""Task 05: AI rewrite requests (demo provider), proposals, accept/reject/undo, feedback, retry, cancel."""
import asyncio

from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

import httpx
from fastapi import HTTPException

from . import ai_providers, ai_service
from .config import get_settings
from .db import SessionLocal, get_db
from .deps import (
    bad_request, branch_access, conflict, doc_access, forbidden, get_current_user, has_cap, log, not_found,
    require,
)
from .doc_service import new_id, rev_out
from .models import AIProposal, AIRequest, Branch, CaseContext, Client, Document, Revision, User
from .realtime import hub

router = APIRouter(prefix="/api")

REQUEST_STATES = ("queued", "running", "failed", "waiting_review", "completed", "cancelled", "stale")


def proposal_out(p: AIProposal) -> dict:
    return {"id": p.id, "request_id": p.request_id, "attempt": p.attempt, "status": p.status,
            "stale_reason": p.stale_reason, "block_id": p.block_id, "start": p.start, "end": p.end,
            "old_text": p.old_text, "proposed_text": p.proposed_text, "input_revision_id": p.input_revision_id,
            "context_snapshot": [{"id": c["id"], "version": c["version"], "title": c["title"], "source": c.get("source")}
                                 for c in (p.context_snapshot or [])],
            "source_refs": p.source_refs or [], "applied_revision_id": p.applied_revision_id,
            "undo_revision_id": p.undo_revision_id, "feedback": p.feedback,
            "created_at": p.created_at.isoformat() + "Z"}


def request_out(req: AIRequest, proposal: AIProposal | None = None, *, include_token: bool = False) -> dict:
    # attempt_token is a callback capability: return it only to the create/retry caller, never on reads.
    out = {"id": req.id, "matter_id": req.matter_id, "document_id": req.document_id, "branch_id": req.branch_id,
           "input_revision_id": req.input_revision_id, "instruction": req.instruction,
           "selection": req.selection, "context_snapshot": req.context_snapshot, "service": req.service,
           "requested_by": req.requested_by, "status": req.status, "attempt": req.attempt,
           "progress": req.progress, "error": req.error, "status_reason": req.status_reason,
           "outcome": req.outcome, "last_late_reply": req.last_late_reply,
           "proposal": proposal_out(proposal) if proposal else None,
           "created_at": req.created_at.isoformat() + "Z"}
    if include_token:
        out["attempt_token"] = req.attempt_token
    return out


def _latest_proposal(db: Session, req: AIRequest) -> AIProposal | None:
    return db.scalar(select(AIProposal).where(AIProposal.request_id == req.id).order_by(AIProposal.created_at.desc()))


def _req_access(db: Session, user, req_id: str, cap: str = "view"):
    req = db.get(AIRequest, req_id)
    if req is None:
        raise not_found()
    matter, m = require(db, user, req.matter_id, cap)
    doc = db.get(Document, req.document_id)
    branch = db.get(Branch, req.branch_id)
    if doc is None or branch is None or doc.matter_id != req.matter_id or branch.document_id != doc.id:
        # Corrupt/cross-matter references are indistinguishable from missing resources.
        raise not_found()
    return matter, m, req


@router.post("/ai/requests")
async def create_ai_request(body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Start a selected-text rewrite. Records case, branch, input revision, selection, instruction and context snapshot.

    Optional body fields for the demo driver:
      auto: "complete" (default) | "running" | "manual" — how far the demo provider runs immediately
      demo_mode: "ok" | "fail" — deliver an error instead of a proposal
      deliver_delay_ms: delay before the immediate delivery (for timing demos)
    """
    doc_id = body.get("document_id")
    matter, m, doc = doc_access(db, user, doc_id, "ai")
    branch_id = body.get("branch_id")
    if branch_id:
        b = db.get(Branch, branch_id)
        if b is None or b.document_id != doc.id:
            raise not_found()
    else:
        b = db.scalar(select(Branch).where(Branch.document_id == doc.id, Branch.is_default.is_(True)))
        if b is None:
            raise bad_request("NO_BRANCH", "Document has no branch")
    auto = body.get("auto", "complete")
    if auto not in ("complete", "running", "manual"):
        raise bad_request("INVALID_AUTO", "auto must be complete, running or manual")
    try:
        delay_ms = int(body.get("deliver_delay_ms") or 0)
    except (TypeError, ValueError):
        raise bad_request("INVALID_DELAY", "deliver_delay_ms must be an integer")
    if delay_ms < 0 or delay_ms > 30000:
        raise bad_request("INVALID_DELAY", "deliver_delay_ms must be between 0 and 30000")
    instruction = body.get("instruction")
    if instruction is not None and not isinstance(instruction, str):
        raise bad_request("INVALID_INSTRUCTION", "instruction must be a string")
    context_ids = body.get("context_ids") or []
    if not isinstance(context_ids, list) or not all(isinstance(c, str) for c in context_ids):
        raise bad_request("CONTEXT_INVALID", "A requested context item is not an active context of this case")
    try:
        req = ai_service.create_request(db, user, matter.id, doc, b,
                                        instruction=(instruction or "Make this clause clearer without changing its meaning.")[:1000],
                                        selection=body.get("selection") or {}, context_ids=context_ids,
                                        service=body.get("service") or "demo", demo_fail=(body.get("demo_mode") == "fail"))
    except PermissionError as exc:
        raise forbidden(str(exc))
    except LookupError:
        raise bad_request("CONTEXT_INVALID", "A requested context item is not an active context of this case")
    except ValueError as exc:
        raise bad_request("INVALID_SELECTION", str(exc))
    log(db, matter.id, user.id, "ai.requested", "ai_request", req.id,
        {"document_id": doc.id, "branch_id": b.id, "input_revision_id": req.input_revision_id,
         "attempt": req.attempt, "service": req.service})
    db.commit()
    if auto == "running":
        db.refresh(req)
        req.status = "running"
        req.progress = 40
        db.commit()
    elif auto == "complete":
        await drive_demo(db, req.id, delay_ms=delay_ms)
        db.expire_all()
        req = db.get(AIRequest, req.id)
    db.refresh(req)
    return request_out(req, _latest_proposal(db, req), include_token=True)


async def drive_demo(db: Session, req_id: str, delay_ms: int = 0) -> None:
    """Provider driver: queued -> running (progress) -> reply delivered (or failed)."""
    req = db.get(AIRequest, req_id)
    if req is None:
        return
    attempt, token = req.attempt, req.attempt_token
    service = req.service
    selection = dict(req.selection or {})
    instruction = req.instruction
    matter_id = req.matter_id
    context_items = [{"title": c.get("title", ""), "text": c.get("text", "")} for c in (req.context_snapshot or [])]
    if req.status == "queued":
        req.status = "running"
        req.progress = 40
        db.commit()
        await hub.broadcast_matter(req.matter_id, {"type": "ai_status", "request_id": req.id, "status": "running", "progress": 40})
    if delay_ms:
        await asyncio.sleep(delay_ms / 1000)
        db.expire_all()
    req = db.get(AIRequest, req_id)
    if req is None:
        return
    # Always deliver with the attempt/token captured at start, so a cancel/retry during the sleep is respected.
    proposed_text: str | None = None
    error_text: str | None = None
    if service in ("nvidia", "groq"):
        try:
            proposed_text = await asyncio.to_thread(
                ai_providers.rewrite, service, selection.get("text", ""), instruction, context_items
            )
        except ai_providers.ProviderError as exc:
            error_text = f"{ai_providers.PROVIDERS[service]['label']}: {exc.message}"
        except Exception:
            error_text = f"{ai_providers.PROVIDERS[service]['label']}: unexpected provider failure."
    res = ai_service.deliver(db, req, attempt=attempt, token=token,
                             mode="ok" if proposed_text is not None or service == "demo" else "error",
                             proposed_text=proposed_text, error_text=error_text)
    db.commit()
    await hub.broadcast_matter(req.matter_id, {"type": "ai_status", "request_id": req.id, "status": req.status,
                                               "progress": req.progress, "proposal_id": res["proposal"].id if res.get("proposal") else None,
                                               "reason": res.get("reason")})


@router.get("/ai/requests")
def list_ai_requests(branch_id: str | None = None, document_id: str | None = None,
                     user=Depends(get_current_user), db: Session = Depends(get_db)):
    if branch_id:
        matter, m, doc, b = branch_access(db, user, branch_id, "view")
        rows = db.scalars(select(AIRequest).where(AIRequest.branch_id == branch_id)
                          .order_by(AIRequest.created_at.desc())).all()
    elif document_id:
        matter, m, doc = doc_access(db, user, document_id, "view")
        rows = db.scalars(select(AIRequest).where(AIRequest.document_id == document_id)
                          .order_by(AIRequest.created_at.desc())).all()
    else:
        raise bad_request("SCOPE_REQUIRED", "Pass branch_id or document_id")
    return {"requests": [request_out(r, _latest_proposal(db, r)) for r in rows]}


@router.get("/ai/requests/{req_id}")
def get_ai_request(req_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, req = _req_access(db, user, req_id, "view")
    return request_out(req, _latest_proposal(db, req))


@router.post("/ai/requests/{req_id}/run")
async def run_ai_request(req_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Advance the demo provider one step: queued->running (step=start) or deliver reply (step=deliver)."""
    matter, m, req = _req_access(db, user, req_id, "ai")
    db.refresh(req)
    step = (body or {}).get("step", "deliver")
    attempt, token = req.attempt, req.attempt_token
    if step == "start":
        ok = ai_service.start_running(db, req)
        db.commit()
        await hub.broadcast_matter(matter.id, {"type": "ai_status", "request_id": req.id, "status": req.status, "progress": req.progress})
        if not ok:
            raise conflict("BAD_STATE", f"Cannot start a request in state '{req.status}'")
        return request_out(req, _latest_proposal(db, req))
    mode = (body or {}).get("mode", "ok")
    if mode not in ("ok", "fail", "error"):
        mode = "ok"
    res = ai_service.deliver(db, req, attempt=attempt, token=token, mode=mode)
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "ai_status", "request_id": req.id, "status": req.status,
                                           "progress": req.progress, "reason": res.get("reason")})
    out = request_out(req, _latest_proposal(db, req))
    out["delivery"] = {"applied": res["applied"], "reason": res.get("reason")}
    return out


@router.post("/ai/requests/{req_id}/deliver")
def deliver_late_reply(req_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Simulate an external/delayed provider callback carrying the request_id, attempt and attempt token.

    Models a reply that arrives late: after cancel, after retry started a new attempt, or after edits.
    Only the attempt/token current at delivery time can become the current proposal; older ones are ignored.
    Requires case access (the callback is authenticated as a case member in this local demo).
    """
    matter, m, req = _req_access(db, user, req_id, "ai")
    db.refresh(req)
    body = body or {}
    # An external callback would carry the ids it was issued with; accept explicit attempt/token to test late replies.
    attempt = body.get("attempt")
    if attempt is not None and not isinstance(attempt, int):
        raise bad_request("INVALID_ATTEMPT", "attempt must be an integer")
    token = body.get("attempt_token")
    if token is not None and not isinstance(token, str):
        raise bad_request("INVALID_ATTEMPT_TOKEN", "attempt_token must be a string")
    mode = body.get("mode", "ok")
    if mode not in ("ok", "fail", "error"):
        mode = "ok"
    res = ai_service.deliver(db, req, attempt=attempt, token=token, mode=mode)
    log(db, matter.id, user.id, "ai.reply_delivered", "ai_request", req.id,
        {"attempt": body.get("attempt"), "applied": res["applied"], "reason": res.get("reason")})
    db.commit()
    out = request_out(req, _latest_proposal(db, req))
    out["delivery"] = {"applied": res["applied"], "reason": res.get("reason")}
    return out


@router.post("/ai/requests/{req_id}/cancel")
async def cancel_ai_request(req_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, req = _req_access(db, user, req_id, "ai")
    db.refresh(req)
    if req.requested_by != user.id and not has_cap(m, "approve"):
        raise forbidden("Only the requester or a partner may cancel this request")
    res = ai_service.cancel(db, req)
    if not res["ok"]:
        raise conflict(res["code"], f"Request is already {req.status}")
    log(db, matter.id, user.id, "ai.cancelled", "ai_request", req.id, {"attempt": req.attempt})
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "ai_status", "request_id": req.id, "status": req.status})
    return request_out(req, _latest_proposal(db, req))


@router.post("/ai/requests/{req_id}/retry")
async def retry_ai_request(req_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, req = _req_access(db, user, req_id, "ai")
    db.refresh(req)
    if req.requested_by != user.id and not has_cap(m, "approve"):
        raise forbidden("Only the requester or a partner may retry this request")
    res = ai_service.retry(db, req)
    if not res["ok"]:
        raise conflict(res["code"], f"Request in state '{req.status}' cannot be retried")
    log(db, matter.id, user.id, "ai.retried", "ai_request", req.id, {"attempt": req.attempt})
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "ai_status", "request_id": req.id, "status": req.status, "attempt": req.attempt})
    return request_out(req, _latest_proposal(db, req), include_token=True)


def _proposal_access(db: Session, user, proposal_id: str, cap: str):
    p = db.get(AIProposal, proposal_id)
    if p is None:
        raise not_found()
    req = db.get(AIRequest, p.request_id)
    if req is None:
        raise not_found()
    matter, m = require(db, user, req.matter_id, cap)
    return matter, m, req, p


@router.post("/ai/proposals/{proposal_id}/accept")
async def accept_proposal(proposal_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Accept creates ONE normal revision on the selected branch after fresh permission/version checks."""
    matter, m, req, prop = _proposal_access(db, user, proposal_id, "edit")
    db.refresh(req)
    db.refresh(prop)
    res = ai_service.accept(db, req, prop, user)
    if not res["ok"]:
        # persist staleness state changes so the UI shows why it cannot be applied
        db.commit()
        code = res["code"]
        if code == "PROPOSAL_ALREADY_APPLIED":
            raise conflict(code, res["message"], revision_id=res.get("revision_id"))
        if code == "PROPOSAL_STALE":
            await hub.broadcast_matter(matter.id, {"type": "ai_status", "request_id": req.id, "status": req.status, "reason": res.get("reason")})
            raise conflict(code, res["message"], reason=res.get("reason"))
        raise conflict(code, res["message"])
    rev = res["revision"]
    b = db.get(Branch, req.branch_id)
    log(db, matter.id, user.id, "ai.accepted", "proposal", prop.id,
        {"request_id": req.id, "revision_id": rev.id, "branch_id": req.branch_id, "attempt": prop.attempt})
    db.commit()
    db.expire_all()
    prop = db.get(AIProposal, prop.id)
    req = db.get(AIRequest, req.id)
    b = db.get(Branch, req.branch_id)
    rev = db.get(Revision, rev.id)
    out_prop, out_rev, out_req = proposal_out(prop), rev_out(rev, b), request_out(req, prop)
    await hub.broadcast(req.branch_id, {"type": "revision_saved", "branch_id": req.branch_id, "revision_id": rev.id,
                                        "revision": out_rev, "author_id": user.id, "editor_id": None, "ai": True})
    return {"ok": True, "proposal": out_prop, "revision": out_rev, "request": out_req, "applied_revision_id": rev.id}


@router.post("/ai/proposals/{proposal_id}/reject")
def reject_proposal(proposal_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, req, prop = _proposal_access(db, user, proposal_id, "edit")
    db.refresh(req)
    db.refresh(prop)
    if prop.status not in ("proposed",):
        raise conflict("PROPOSAL_NOT_AVAILABLE", f"Proposal is already {prop.status}")
    if req.status != "waiting_review" or prop.attempt != req.attempt:
        raise conflict("PROPOSAL_NOT_CURRENT", "This proposal is not the current attempt.")
    fb = (body or {}).get("feedback")
    prop.status = "rejected"
    prop.feedback = fb.strip()[:2000] if isinstance(fb, str) else None
    req.status = "completed"
    req.outcome = "rejected"
    log(db, matter.id, user.id, "ai.rejected", "proposal", prop.id, {"request_id": req.id})
    db.commit()
    return {"ok": True, "proposal": proposal_out(prop), "request": request_out(req, prop)}


@router.post("/ai/proposals/{proposal_id}/undo")
async def undo_proposal(proposal_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, req, prop = _proposal_access(db, user, proposal_id, "edit")
    db.refresh(req)
    db.refresh(prop)
    res = ai_service.undo(db, req, prop, user)
    if not res["ok"]:
        raise conflict(res["code"], res.get("message", "Cannot undo"), **({"revision_id": res["revision_id"]} if res.get("revision_id") else {}))
    rev = res["revision"]
    b = db.get(Branch, req.branch_id)
    log(db, matter.id, user.id, "ai.undone", "proposal", prop.id, {"request_id": req.id, "revision_id": rev.id})
    db.commit()
    prop = db.get(AIProposal, prop.id)
    req = db.get(AIRequest, req.id)
    rev = db.get(Revision, rev.id)
    b = db.get(Branch, req.branch_id)
    out_prop, out_rev = proposal_out(prop), rev_out(rev, b)
    await hub.broadcast(req.branch_id, {"type": "revision_saved", "branch_id": req.branch_id, "revision_id": rev.id,
                                        "revision": out_rev, "author_id": user.id, "editor_id": None, "ai_undo": True})
    return {"ok": True, "proposal": out_prop, "revision": out_rev}


@router.post("/ai/proposals/{proposal_id}/feedback")
def proposal_feedback(proposal_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    # Feedback mutates a shared record; read-only viewers get the same permission rule as other writes.
    matter, m, req, prop = _proposal_access(db, user, proposal_id, "comment")
    fb = body.get("feedback")
    prop.feedback = fb.strip()[:2000] if isinstance(fb, str) else ""
    log(db, matter.id, user.id, "ai.feedback", "proposal", prop.id)
    db.commit()
    return {"ok": True, "proposal": proposal_out(prop)}


@router.get("/ai/services")
def ai_services(user=Depends(get_current_user)):
    s = get_settings()
    return {"allowed_services": s.ai_allowed_services,
            "default": "demo", "providers": ai_providers.catalog(s),
            "note": "Only allowlisted services may receive case text. Demo mode uses prepared local replies; NVIDIA and Groq are used when their API keys are configured."}


@router.get("/ai/providers")
def ai_provider_list(user=Depends(get_current_user)):
    s = get_settings()
    active = next((p["id"] for p in ai_providers.catalog(s) if p["configured"] and p["allowed"] and p["id"] != "demo"), "demo")
    return {"providers": ai_providers.catalog(s), "default": active}


@router.post("/ai/assist")
def ai_assist(body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Ask Samhita Assist a question about a matter (CoWork AI panel / workspace assistant).

    Body: {matter_id, provider?, messages:[{role,content}], selection?, room_id?, room_context?}
    Falls back to the local demo engine when the chosen external provider has no key or fails.
    """
    from .rate_limit import ai_assist_limiter

    matter_id = body.get("matter_id")
    if not isinstance(matter_id, str) or not matter_id:
        raise bad_request("MATTER_REQUIRED", "matter_id is required")
    provider = body.get("provider") or "demo"
    if not isinstance(provider, str) or provider not in ai_providers.PROVIDERS:
        raise bad_request("PROVIDER_INVALID", "Unknown AI provider")
    retry = ai_assist_limiter.retry_after(user.id)
    if retry:
        raise HTTPException(status_code=429, detail={"code": "RATE_LIMITED",
                            "message": f"Too many AI requests. Try again in {retry} seconds.", "retry_after": retry})
    raw = body.get("messages")
    if not isinstance(raw, list) or not raw:
        raise bad_request("MESSAGES_REQUIRED", "messages must be a non-empty list")
    history: list[dict[str, str]] = []
    for item in raw[-12:]:
        if not isinstance(item, dict):
            raise bad_request("MESSAGES_INVALID", "Each message must be an object")
        role = item.get("role")
        content = item.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str):
            raise bad_request("MESSAGES_INVALID", "Each message needs role user|assistant and string content")
        c = content.strip()
        if c:
            history.append({"role": role, "content": c[:4000]})
    if not history or history[-1]["role"] != "user":
        raise bad_request("MESSAGES_INVALID", "The last message must be from the user")
    selection = body.get("selection")
    if selection is not None and not isinstance(selection, str):
        raise bad_request("SELECTION_INVALID", "selection must be a string")
    if isinstance(selection, str) and len(selection) > 4000:
        raise bad_request("SELECTION_INVALID", "selection is too long")
    matter, m = require(db, user, matter_id, "view")
    room_context = body.get("room_context")
    if isinstance(room_context, str):
        room_context = room_context[:3000]
    else:
        room_context = ""
    ctx_items = [{"title": c.title, "text": c.text} for c in
                 db.scalars(select(CaseContext).where(CaseContext.matter_id == matter.id,
                                                      CaseContext.status == "active")).all()]
    client = db.get(Client, matter.client_id)
    ai_assist_limiter.hit(user.id)
    try:
        result = ai_providers.assist(
            provider=provider, matter_name=matter.name, client_name=client.name if client else "",
            role=m.role, context_items=ctx_items, selection=selection or "",
            history=history, extra_room=room_context,
        )
    except ai_providers.ProviderError as exc:
        raise bad_request(exc.code, exc.message)
    log(db, matter.id, user.id, "ai.assist", "matter", matter.id,
        {"provider": result["provider"], "model": result["model"], "fallback": result["fallback"]})
    db.commit()
    return result
