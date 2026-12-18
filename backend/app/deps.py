"""Request dependencies, the single permission gate, activity logging and idempotency ledger."""
import hashlib
import json
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request, WebSocket
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import (
    Activity, AppliedOp, Branch, Comment, Document, Matter, MatterMembership, Revision, StoredFile, User, utcnow,
)
from .security import decode_token

ROLE_CAPS = {
    "partner": {"view", "comment", "edit", "branch", "request_review", "approve", "merge",
                "manage_members", "manage_files", "ai", "context"},
    "editor": {"view", "comment", "edit", "branch", "request_review",
               "manage_files", "ai", "context"},
    "invited_reviewer": {"view", "comment"},
}


def not_found() -> HTTPException:
    # Generic on purpose: no names, ids or reasons for resources outside the caller's access.
    return HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Resource not found"})


def forbidden(message: str = "You do not have permission to perform this action") -> HTTPException:
    return HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": message})


def conflict(code: str, message: str, **extra) -> HTTPException:
    return HTTPException(status_code=409, detail={"code": code, "message": message, **extra})


def bad_request(code: str, message: str, **extra) -> HTTPException:
    return HTTPException(status_code=400, detail={"code": code, "message": message, **extra})


def _user_from_token(db: Session, token: str) -> User | None:
    try:
        payload = decode_token(token)
    except Exception:
        return None
    user = db.get(User, payload.get("sub"))
    if user is None or not user.active:
        return None
    return user


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    auth = request.headers.get("authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else None
    if not token:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "Login required"})
    user = _user_from_token(db, token)
    if user is None:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "Login required"})
    return user


def ws_user(db: Session, ws: WebSocket) -> User | None:
    token = ws.query_params.get("token") or ws.headers.get("authorization", "").replace("Bearer ", "").strip()
    if not token:
        return None
    return _user_from_token(db, token)


def access(db: Session, user: User, matter_id: str) -> tuple[Matter, MatterMembership]:
    """Firm membership + matter membership, re-read from the DB on every call.

    Deleted membership rows take effect immediately for HTTP, WS and reconnecting clients.
    """
    matter = db.get(Matter, matter_id)
    if matter is None or user.firm_id is None or matter.firm_id != user.firm_id:
        raise not_found()
    m = db.scalar(select(MatterMembership).where(
        MatterMembership.user_id == user.id, MatterMembership.matter_id == matter_id))
    if m is None or m.role not in ROLE_CAPS:
        raise not_found()
    return matter, m


def has_cap(m: MatterMembership | None, cap: str) -> bool:
    return m is not None and cap in ROLE_CAPS.get(m.role, set())


def require(db: Session, user: User, matter_id: str, cap: str) -> tuple[Matter, MatterMembership]:
    matter, m = access(db, user, matter_id)
    if not has_cap(m, cap):
        raise forbidden()
    return matter, m


def _matter_scoped(db: Session, user: User, obj, cap: str):
    """Resolve an object's matter and require `cap` there. Unknown objects are a generic 404."""
    if obj is None:
        raise not_found()
    matter, m = require(db, user, obj.matter_id, cap)
    return matter, m, obj


def file_access(db: Session, user: User, file_id: str, cap: str = "view"):
    return _matter_scoped(db, user, db.get(StoredFile, file_id), cap)


def doc_access(db: Session, user: User, doc_id: str, cap: str = "view"):
    return _matter_scoped(db, user, db.get(Document, doc_id), cap)


def branch_access(db: Session, user: User, branch_id: str, cap: str = "view"):
    b = db.get(Branch, branch_id)
    if b is None:
        raise not_found()
    doc = db.get(Document, b.document_id)
    if doc is None:
        raise not_found()
    matter, m = require(db, user, doc.matter_id, cap)
    return matter, m, doc, b


def revision_access(db: Session, user: User, revision_id: str, cap: str = "view"):
    r = db.get(Revision, revision_id)
    if r is None:
        raise not_found()
    matter, m, doc, b = branch_access(db, user, r.branch_id, cap)
    return matter, m, doc, b, r


def comment_access(db: Session, user: User, comment_id: str, cap: str = "view"):
    c = db.get(Comment, comment_id)
    if c is None:
        raise not_found()
    matter, m, doc, b = branch_access(db, user, c.branch_id, cap)
    return matter, m, doc, b, c


def log(db: Session, matter_id: str, actor_id: str | None, action: str,
        entity_type: str = "", entity_id: str = "", meta: dict | None = None) -> None:
    db.add(Activity(matter_id=matter_id, actor_id=actor_id, action=action,
                    entity_type=entity_type, entity_id=entity_id or "", meta=meta or {}))


def serialize_user(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "firm_id": u.firm_id, "role": u.role}


def caps_for(m: MatterMembership) -> dict:
    return {c: has_cap(m, c) for c in ("view", "comment", "edit", "branch", "request_review", "approve",
                                        "merge", "manage_members", "manage_files", "ai", "context")}


# ---- idempotency ledger ----------------------------------------------------

def request_hash(payload) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()


def idem_lookup(db: Session, op_id: str | None, user: User, kind: str, payload) -> dict | None:
    """If op_id was already applied by this user for the same kind+payload, return the stored response."""
    if not op_id:
        return None
    row = db.get(AppliedOp, op_id)
    if row is None:
        return None
    if row.user_id != user.id or row.kind != kind or row.request_hash != request_hash(payload):
        raise conflict("OP_ID_REUSED", "This operation id was already used for a different request.")
    return row.response


def idem_remember(db: Session, op_id: str | None, user: User, matter_id: str, kind: str, payload, response: dict) -> None:
    if not op_id:
        return
    db.add(AppliedOp(op_id=op_id, user_id=user.id, matter_id=matter_id, kind=kind,
                     request_hash=request_hash(payload), response=response))
    db.flush()
