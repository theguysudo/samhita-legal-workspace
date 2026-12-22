"""Task 01: auth, firms/clients/matters, members, invitations, folders, files, search, preview, download, activity."""
import io
import os
import secrets
import zipfile
from datetime import timedelta

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from . import email_service, services_config
from .config import get_settings
from .db import get_db
from .deps import (
    access, bad_request, caps_for, conflict, doc_access, file_access, forbidden, get_current_user, has_cap,
    log, not_found, require, serialize_user,
)
from .docx_io import docx_from_blocks
from .file_service import UploadError, store_file
from .models import (
    Activity, Branch, Client, Document, Firm, Folder, Invitation, Matter, MatterMembership, ReviewRequest,
    StoredFile, User, utcnow,
)
from .rate_limit import login_account_limiter, login_ip_limiter
from .realtime import hub
from .security import files_dir, issue_token, load_encrypted, new_token, password_hash, token_hash, verify_password

router = APIRouter(prefix="/api")


# ---- auth ------------------------------------------------------------------

@router.post("/auth/login")
def login(body: dict, request: Request, db: Session = Depends(get_db)):
    email = body.get("email") if isinstance(body.get("email"), str) else ""
    email = email.strip().lower()[:254]
    password = body.get("password") if isinstance(body.get("password"), str) else ""
    if len(password) > 1024:
        raise bad_request("INVALID_CREDENTIALS", "Invalid email or password")
    ip = (request.client.host if request.client else "unknown") or "unknown"
    acct_key = f"{ip}|{email}"
    retry = max(login_account_limiter.retry_after(acct_key), login_ip_limiter.retry_after(f"ip|{ip}"))
    if retry:
        raise HTTPException(status_code=429, detail={
            "code": "RATE_LIMITED",
            "message": f"Too many failed sign-in attempts. Try again in {retry} seconds.",
            "retry_after": retry,
        })
    ident = email
    if not ident and isinstance(body.get("username"), str):
        ident = body["username"].strip().lower()[:254]
    user = db.scalar(select(User).where(or_(User.email == ident, User.username == ident)))
    if user is None or not user.active or not verify_password(password, user.password_hash):
        # Count failures per account+IP and per IP; a successful login clears the account bucket.
        login_account_limiter.hit(acct_key)
        login_ip_limiter.hit(f"ip|{ip}")
        raise bad_request("INVALID_CREDENTIALS", "Invalid email or password")
    if getattr(user, "is_admin", False):
        # Administrators use the dedicated admin portal; employee sign-in never issues admin sessions.
        raise bad_request("USE_ADMIN_LOGIN", "Administrator accounts must sign in through the admin portal.")
    login_account_limiter.reset(acct_key)
    token = issue_token(user.id, user.firm_id, user.token_version)
    return {"access_token": token, "token_type": "bearer", "user": serialize_user(user)}


@router.get("/auth/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    firm = db.get(Firm, user.firm_id) if user.firm_id else None
    matters = db.scalars(select(MatterMembership).where(MatterMembership.user_id == user.id)).all()
    matter_rows = []
    for m in matters:
        mt = db.get(Matter, m.matter_id)
        matter_rows.append({"id": m.matter_id, "role": m.role, "name": mt.name if mt else m.matter_id})
    return {"user": serialize_user(user), "firm": {"id": firm.id, "name": firm.name} if firm else None,
            "matters": matter_rows,
            "workspace": services_config.get_workspace_config(db)}


@router.post("/auth/change-password")
async def change_password(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.get("current_password") or "", user.password_hash):
        raise bad_request("INVALID_CREDENTIALS", "Current password is incorrect")
    new = body.get("new_password") or ""
    if not isinstance(new, str) or len(new) < 8 or len(new) > 256:
        raise bad_request("WEAK_PASSWORD", "New password must be at least 8 characters")
    user.password_hash = password_hash(new)
    user.token_version = (user.token_version or 0) + 1  # revokes all existing sessions
    db.commit()
    await hub.revoke_tokens(user.id, reason="password_changed")
    return {"ok": True}


@router.post("/auth/logout")
async def logout(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.token_version = (user.token_version or 0) + 1
    db.commit()
    await hub.revoke_tokens(user.id, reason="logged_out")
    return {"ok": True}


# ---- firm-scoped lookups -----------------------------------------------------

@router.get("/firm")
def firm_overview(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.firm_id:
        return {"firm": None, "clients": [], "matters": []}
    firm = db.get(Firm, user.firm_id)
    clients = db.scalars(select(Client).where(Client.firm_id == user.firm_id)).all()
    member_ids = {m.matter_id for m in db.scalars(select(MatterMembership).where(MatterMembership.user_id == user.id)).all()}
    matters = []
    for mt in db.scalars(select(Matter).where(Matter.firm_id == user.firm_id)).all():
        if mt.id not in member_ids:
            continue  # only matters the caller belongs to; others are invisible
        matters.append({
            "id": mt.id, "name": mt.name, "firm_id": mt.firm_id, "client_id": mt.client_id,
            "client_name": db.get(Client, mt.client_id).name,
            "role": next(m.role for m in db.scalars(select(MatterMembership).where(
                MatterMembership.user_id == user.id, MatterMembership.matter_id == mt.id)).all()),
            "created_at": mt.created_at.isoformat() + "Z",
        })
    return {"firm": {"id": firm.id, "name": firm.name},
            "clients": [{"id": c.id, "name": c.name} for c in clients], "matters": matters}


def _matter_review_requests(db: Session, matter_id: str) -> list[dict]:
    from .routes_merge import rr_out

    ids = select(Document.id).where(Document.matter_id == matter_id)
    rows = db.scalars(select(ReviewRequest).where(ReviewRequest.document_id.in_(ids))
                      .order_by(ReviewRequest.created_at.desc())).all()
    return [rr_out(db, r) for r in rows]


def matter_out(db: Session, user: User, mt: Matter, m: MatterMembership) -> dict:
    return {
        "id": mt.id, "name": mt.name, "firm_id": mt.firm_id, "client_id": mt.client_id,
        "client_name": db.get(Client, mt.client_id).name, "role": m.role, "capabilities": caps_for(m),
        "documents": [{"id": d.id, "title": d.title, "file_id": d.file_id,
                       "archived": d.archived} for d in db.scalars(select(Document).where(Document.matter_id == mt.id)).all()],
        "members": member_list(db, mt.id),
        "branches_count": len([b for b in db.scalars(select(Branch).where(Branch.document_id.in_(
            select(Document.id).where(Document.matter_id == mt.id)))).all()]),
        "review_requests": _matter_review_requests(db, mt.id),
        "recent_activity": [activity_out(a) for a in db.scalars(
            select(Activity).where(Activity.matter_id == mt.id).order_by(Activity.id.desc()).limit(25)).all()],
    }


def member_list(db: Session, matter_id: str) -> list[dict]:
    out = []
    for m in db.scalars(select(MatterMembership).where(MatterMembership.matter_id == matter_id)).all():
        u = db.get(User, m.user_id)
        out.append({"user_id": m.user_id, "name": u.name if u else None, "email": u.email if u else None,
                    "role": m.role, "added_by": m.added_by, "since": m.created_at.isoformat() + "Z"})
    return out


def activity_out(a: Activity) -> dict:
    return {"id": a.id, "actor_id": a.actor_id, "action": a.action, "entity_type": a.entity_type,
            "entity_id": a.entity_id, "meta": a.meta, "created_at": a.created_at.isoformat() + "Z"}


@router.get("/matters/{matter_id}")
def get_matter(matter_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mt, m = require(db, user, matter_id, "view")
    return matter_out(db, user, mt, m)


@router.get("/matters/{matter_id}/activity")
def get_activity(matter_id: str, limit: int = Query(100, le=500), user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    rows = db.scalars(select(Activity).where(Activity.matter_id == matter_id)
                      .order_by(Activity.id.desc()).limit(limit)).all()
    return {"activity": [activity_out(a) for a in rows]}


@router.get("/matters/{matter_id}/members")
def get_members(matter_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    return {"members": member_list(db, matter_id)}


@router.patch("/matters/{matter_id}/members/{user_id}")
async def change_member_role(matter_id: str, user_id: str, body: dict, user: User = Depends(get_current_user),
                             db: Session = Depends(get_db)):
    mt, actor_m = require(db, user, matter_id, "manage_members")
    role = body.get("role")
    if role not in ("partner", "editor", "invited_reviewer"):
        raise bad_request("INVALID_ROLE", "Role must be partner, editor or invited_reviewer")
    target = db.scalar(select(MatterMembership).where(MatterMembership.user_id == user_id,
                                                      MatterMembership.matter_id == matter_id))
    target_user = db.get(User, user_id)
    if target_user is None or target_user.firm_id != mt.firm_id or not target_user.active:
        # A removed/unknown user from another firm must not be distinguishable from a non-existent one.
        raise not_found()
    if target is None:
        # Explicit (re-)add of a firm colleague by a partner. Access never comes back on its own.
        db.add(MatterMembership(user_id=user_id, matter_id=matter_id, role=role, added_by=user.id))
        log(db, matter_id, user.id, "member.added", "membership", user_id, {"new_role": role})
        db.commit()
        await hub.revoke(matter_id, user_id=user_id, role_changed=True)
        return {"ok": True, "member": {"user_id": user_id, "role": role}, "added": True}
    if target.user_id == user.id and role != "partner":
        # Avoid locking the matter out of approval by demoting the last partner.
        partners = [x for x in db.scalars(select(MatterMembership).where(MatterMembership.matter_id == matter_id)).all()
                    if x.role == "partner"]
        if len(partners) <= 1:
            raise conflict("LAST_PARTNER", "A matter needs at least one partner")
    old = target.role
    target.role = role
    log(db, matter_id, user.id, "member.role_changed", "membership", user_id, {"old_role": old, "new_role": role})
    db.commit()
    # Role changes apply to open tabs: they are told to refresh; capabilities are re-checked server-side anyway.
    await hub.revoke(matter_id, user_id=user_id, role_changed=True)
    return {"ok": True, "member": {"user_id": user_id, "role": role}}


@router.delete("/matters/{matter_id}/members/{user_id}")
async def remove_member(matter_id: str, user_id: str, user: User = Depends(get_current_user),
                        db: Session = Depends(get_db)):
    require(db, user, matter_id, "manage_members")
    target = db.scalar(select(MatterMembership).where(MatterMembership.user_id == user_id,
                                                      MatterMembership.matter_id == matter_id))
    if target is None:
        raise not_found()
    if target.role == "partner":
        partners = [x for x in db.scalars(select(MatterMembership).where(MatterMembership.matter_id == matter_id)).all()
                    if x.role == "partner"]
        if len(partners) <= 1:
            raise conflict("LAST_PARTNER", "A matter needs at least one partner")
    db.delete(target)
    log(db, matter_id, user.id, "member.removed", "membership", user_id, {"old_role": target.role})
    db.commit()
    # Close open sockets and notify tabs; old tokens now fail the membership gate on every request.
    await hub.revoke(matter_id, user_id=user_id, role_changed=False)
    return {"ok": True, "removed": user_id, "note": "Removal blocks new reads, writes and live updates. It cannot erase files already downloaded."}


# ---- invitations -------------------------------------------------------------

def invitation_out(inv: Invitation, token: str | None = None) -> dict:
    d = {"id": inv.id, "matter_id": inv.matter_id, "email": inv.email, "role": inv.role,
         "created_by": inv.created_by, "expires_at": inv.expires_at.isoformat() + "Z",
         "used_at": inv.used_at.isoformat() + "Z" if inv.used_at else None,
         "used_by": inv.used_by, "revoked_at": inv.revoked_at.isoformat() + "Z" if inv.revoked_at else None,
         "created_at": inv.created_at.isoformat() + "Z",
         "status": inv_status(inv)}
    if token is not None:
        d["token"] = token
        d["link"] = f"/invite/{token}"
    return d


def inv_status(inv: Invitation) -> str:
    if inv.revoked_at:
        return "revoked"
    if inv.used_at:
        return "used"
    if inv.expires_at <= utcnow():
        return "expired"
    return "pending"


@router.post("/matters/{matter_id}/invitations")
def create_invitation(matter_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mt, _ = require(db, user, matter_id, "manage_members")
    email = body.get("email").strip().lower() if isinstance(body.get("email"), str) else ""
    role = body.get("role") or "invited_reviewer"
    if "@" not in email or len(email) > 254:
        raise bad_request("INVALID_EMAIL", "A valid email is required")
    if role not in ("editor", "invited_reviewer"):
        raise bad_request("INVALID_ROLE", "Invitations may grant editor or invited_reviewer only")
    settings = get_settings()
    ttl_h = body.get("ttl_hours", settings.invitation_ttl_hours)
    if type(ttl_h) not in (int, float) or not (0 < ttl_h <= 24 * 30):
        raise bad_request("INVALID_TTL", "ttl_hours must be between 0 and 720")
    token = new_token()
    inv = Invitation(id="inv_" + secrets.token_hex(6), matter_id=matter_id, firm_id=mt.firm_id, email=email,
                     role=role, token_hash=token_hash(token), created_by=user.id,
                     expires_at=utcnow() + timedelta(hours=ttl_h))
    db.add(inv)
    log(db, matter_id, user.id, "invitation.created", "invitation", inv.id, {"role": role, "expires_at": inv.expires_at.isoformat() + "Z"})
    db.commit()
    # Deliver the single-use link by email when a provider is configured; always return the link
    # to the partner so the demo stays usable offline or before email is connected.
    settings = get_settings()
    absolute_link = f"{settings.public_base_url.rstrip('/')}/invite/{token}"
    try:
        delivery = email_service.send_invitation_email(
            email, link=absolute_link, role=role,
            expires_at=inv.expires_at.isoformat() + "Z", db=db,
        )
    except Exception:
        delivery = {"sent": False, "status": "failed", "provider": settings.email_provider,
                    "message": "Invitation email could not be sent."}
    out = invitation_out(inv, token=token)
    out["invite_url"] = absolute_link
    out["email_delivery"] = {
        "sent": bool(delivery.get("sent")),
        "status": delivery.get("status"),
        "provider": delivery.get("provider"),
        "message": delivery.get("message"),
    }
    return out


@router.get("/matters/{matter_id}/invitations")
def list_invitations(matter_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "manage_members")
    invs = db.scalars(select(Invitation).where(Invitation.matter_id == matter_id)
                      .order_by(Invitation.created_at.desc())).all()
    return {"invitations": [invitation_out(i) for i in invs]}


@router.delete("/matters/{matter_id}/invitations/{inv_id}")
def revoke_invitation(matter_id: str, inv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "manage_members")
    inv = db.get(Invitation, inv_id)
    if inv is None or inv.matter_id != matter_id:
        raise not_found()
    if inv.used_at:
        raise conflict("ALREADY_USED", "Invitation was already used")
    inv.revoked_at = utcnow()
    db.commit()
    return invitation_out(inv)


@router.get("/invitations/{token}")
def peek_invitation(token: str, db: Session = Depends(get_db)):
    """Public peek used by the accept page before login. Never reveals matter or firm names."""
    inv = _find_inv(db, token)
    if inv is None:
        raise bad_request("INVITATION_INVALID", "This invitation link is invalid, expired, or already used")
    return {"valid": True, "email": inv.email, "role": inv.role, "expires_at": inv.expires_at.isoformat() + "Z"}


def _find_inv(db: Session, token: str) -> Invitation | None:
    inv = db.scalar(select(Invitation).where(Invitation.token_hash == token_hash(token)))
    if inv is None or inv.used_at or inv.revoked_at or inv.expires_at <= utcnow():
        return None
    return inv


@router.post("/invitations/{token}/accept")
def accept_invitation(token: str, body: dict, db: Session = Depends(get_db)):
    """Accept a single-use invitation. Logged-in invitee (email must match) or new account signup."""
    inv = _find_inv(db, token)
    if inv is None:
        raise bad_request("INVITATION_INVALID", "This invitation link is invalid, expired, or already used")
    auth = body.get("access_token")
    user = None
    if auth:
        from .deps import _user_from_token
        user = _user_from_token(db, auth)
        if user is None:
            raise bad_request("INVALID_CREDENTIALS", "Session is not valid")
        if user.email.lower() != inv.email:
            raise forbidden("This invitation was issued to a different email address")
    else:
        name = body.get("name").strip() if isinstance(body.get("name"), str) else ""
        if not name or len(name) > 200:
            raise bad_request("NAME_REQUIRED", "Your name is required (max 200 chars)")
        password = body.get("password") if isinstance(body.get("password"), str) else ""
        user = db.scalar(select(User).where(User.email == inv.email))
        if user is None:
            if len(password) < 8:
                raise bad_request("WEAK_PASSWORD", "Password must be at least 8 characters")
            user = User(id="u_" + secrets.token_hex(5), firm_id=inv.firm_id, name=name, email=inv.email,
                        role=inv.role, password_hash=password_hash(password), token_version=0)
            db.add(user)
            db.flush()
        elif user.firm_id != inv.firm_id:
            # Same generic answer as an unknown link, so invitations cannot reveal firm membership.
            raise bad_request("INVITATION_INVALID", "This invitation link is invalid, expired, or already used")
        elif not user.active:
            raise bad_request("INVITATION_INVALID", "This invitation link is invalid, expired, or already used")
        elif not verify_password(password, user.password_hash):
            raise bad_request("INVALID_CREDENTIALS", "Invalid email or password")
    # Atomic single-use claim: UPDATE ... WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now.
    from sqlalchemy import update
    res = db.execute(
        update(Invitation).where(Invitation.id == inv.id, Invitation.used_at.is_(None),
                                 Invitation.revoked_at.is_(None), Invitation.expires_at > utcnow())
        .values(used_at=utcnow(), used_by=user.id)
    )
    if res.rowcount != 1:
        db.rollback()
        raise bad_request("INVITATION_INVALID", "This invitation link is invalid, expired, or already used")
    existing = db.scalar(select(MatterMembership).where(MatterMembership.user_id == user.id,
                                                         MatterMembership.matter_id == inv.matter_id))
    if existing is None:
        db.add(MatterMembership(user_id=user.id, matter_id=inv.matter_id, role=inv.role, added_by=inv.created_by))
    elif existing.role not in ("partner", "editor") or (existing.role == "invited_reviewer" and inv.role == "editor"):
        # Invitations may never silently downgrade an existing higher role (e.g. partner).
        existing.role = inv.role
    log(db, inv.matter_id, user.id, "invitation.accepted", "invitation", inv.id, {"role": inv.role})
    db.commit()
    access_token = issue_token(user.id, user.firm_id, user.token_version)
    return {"ok": True, "matter_id": inv.matter_id, "role": inv.role, "user": serialize_user(user),
            "access_token": access_token, "token_type": "bearer"}


# ---- folders -----------------------------------------------------------------

def _folder_out(db: Session, f: Folder) -> dict:
    return {"id": f.id, "matter_id": f.matter_id, "parent_id": f.parent_id, "name": f.name,
            "created_by": f.created_by, "created_at": f.created_at.isoformat() + "Z"}


@router.get("/matters/{matter_id}/folders")
def list_folders(matter_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    rows = db.scalars(select(Folder).where(Folder.matter_id == matter_id).order_by(Folder.name)).all()
    return {"folders": [_folder_out(db, f) for f in rows]}


@router.post("/matters/{matter_id}/folders")
def create_folder(matter_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "manage_files")
    name = (body.get("name") or "").strip()
    if not name or len(name) > 120 or "/" in name or "\\" in name:
        raise bad_request("INVALID_NAME", "Folder name is required (max 120 chars, no slashes)")
    parent_id = body.get("parent_id")
    if parent_id:
        parent = db.get(Folder, parent_id)
        if parent is None or parent.matter_id != matter_id:
            raise not_found()
    f = Folder(id="fld_" + secrets.token_hex(6), matter_id=matter_id, parent_id=parent_id, name=name, created_by=user.id)
    db.add(f)
    log(db, matter_id, user.id, "folder.created", "folder", f.id)
    db.commit()
    return _folder_out(db, f)


def _need_folder(db: Session, matter_id: str, folder_id: str | None) -> Folder | None:
    if not folder_id:
        return None
    f = db.get(Folder, folder_id)
    if f is None or f.matter_id != matter_id:
        raise not_found()
    return f


@router.patch("/folders/{folder_id}")
def rename_folder(folder_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = db.get(Folder, folder_id)
    if f is None:
        raise not_found()
    require(db, user, f.matter_id, "manage_files")
    name = (body.get("name") or "").strip()
    if not name or len(name) > 120 or "/" in name or "\\" in name:
        raise bad_request("INVALID_NAME", "Folder name is required (max 120 chars, no slashes)")
    f.name = name
    db.commit()
    return _folder_out(db, f)


def _is_descendant(db: Session, folder: Folder, candidate_parent_id: str | None) -> bool:
    cur = candidate_parent_id
    while cur:
        if cur == folder.id:
            return True
        parent = db.get(Folder, cur)
        cur = parent.parent_id if parent else None
    return False


@router.post("/folders/{folder_id}/move")
def move_folder(folder_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = db.get(Folder, folder_id)
    if f is None:
        raise not_found()
    require(db, user, f.matter_id, "manage_files")
    new_parent_id = body.get("parent_id")
    parent = _need_folder(db, f.matter_id, new_parent_id)
    if parent is not None and _is_descendant(db, f, parent.id):
        raise bad_request("FOLDER_CYCLE", "A folder cannot be moved inside itself or its own subfolder")
    f.parent_id = parent.id if parent else None
    log(db, f.matter_id, user.id, "folder.moved", "folder", f.id)
    db.commit()
    return _folder_out(db, f)


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = db.get(Folder, folder_id)
    if f is None:
        raise not_found()
    require(db, user, f.matter_id, "manage_files")
    children = db.scalars(select(Folder).where(Folder.parent_id == f.id)).all()
    files = db.scalars(select(StoredFile).where(StoredFile.folder_id == f.id)).all()
    if children or files:
        raise conflict("FOLDER_NOT_EMPTY", "Move or remove the folder's contents first")
    db.delete(f)
    db.commit()
    return {"ok": True}


# ---- files ---------------------------------------------------------------

def file_out(f: StoredFile, docs: list[Document] | None = None, user=None) -> dict:
    doc = next((d for d in (docs or []) if d.file_id == f.id), None)
    return {
        "id": f.id, "matter_id": f.matter_id, "folder_id": f.folder_id, "name": f.name,
        "original_name": f.original_name, "mime": f.mime, "kind": f.kind, "size": f.size,
        "sha256": f.sha256, "source_id": f.source_id, "source_revision": f.source_revision,
        "replaces_file_id": f.replaces_file_id, "archived": f.archived, "uploaded_by": f.uploaded_by,
        "created_at": f.created_at.isoformat() + "Z",
        "document_id": doc.id if doc else None, "document_title": doc.title if doc else None,
        "label": "Older version" if f.archived else "Current version",
        "pages": len(f.pages) if f.pages else None,
        "preview_url": f"/api/files/{f.id}/preview", "download_url": f"/api/files/{f.id}/download",
    }


@router.get("/matters/{matter_id}/files")
def list_files(matter_id: str, folder_id: str | None = None, include_archived: bool = True,
               user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    q = select(StoredFile).where(StoredFile.matter_id == matter_id)
    if not include_archived:
        q = q.where(StoredFile.archived.is_(False))
    if folder_id == "root":
        q = q.where(StoredFile.folder_id.is_(None))
    elif folder_id:
        _need_folder(db, matter_id, folder_id)
        q = q.where(StoredFile.folder_id == folder_id)
    docs = db.scalars(select(Document).where(Document.matter_id == matter_id)).all()
    rows = db.scalars(q.order_by(StoredFile.created_at)).all()
    return {"files": [file_out(f, docs) for f in rows]}


@router.get("/matters/{matter_id}/tree")
def folder_tree(matter_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Folder-inside-folder view: nested folders with their files."""
    require(db, user, matter_id, "view")
    folders = db.scalars(select(Folder).where(Folder.matter_id == matter_id)).all()
    docs = db.scalars(select(Document).where(Document.matter_id == matter_id)).all()
    files = db.scalars(select(StoredFile).where(StoredFile.matter_id == matter_id).order_by(StoredFile.created_at)).all()
    nodes = {f.id: {**_folder_out(db, f), "folders": [], "files": []} for f in folders}
    roots = []
    for f in folders:
        node = nodes[f.id]
        if f.parent_id and f.parent_id in nodes:
            nodes[f.parent_id]["folders"].append(node)
        else:
            roots.append(node)
    for fl in files:
        fo = file_out(fl, docs)
        if fl.folder_id and fl.folder_id in nodes:
            nodes[fl.folder_id]["files"].append(fo)
        else:
            roots.append({"kind": "file", **fo})
    return {"matter_id": matter_id, "tree": roots}


@router.post("/matters/{matter_id}/files")
async def upload_file(matter_id: str, file: UploadFile = File(...), folder_id: str | None = Form(None),
                      name: str | None = Form(None), source_id: str | None = Form(None),
                      source_revision: int | None = Form(None), replaces_file_id: str | None = Form(None),
                      import_document: bool = Form(False),
                      user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "manage_files")
    _need_folder(db, matter_id, folder_id)
    if replaces_file_id:
        old = db.get(StoredFile, replaces_file_id)
        if old is None or old.matter_id != matter_id:
            raise not_found()
    if source_revision is not None and (source_revision < 1 or source_revision > 100000):
        raise bad_request("UPLOAD_REJECTED", "source_revision must be positive")
    data = await file.read(get_settings().max_upload_bytes + 1)
    stored_path = None
    try:
        f = store_file(db, matter_id, file.filename or "upload", data, user.id, display_name=name,
                       folder_id=folder_id, source_id=source_id, source_revision=source_revision,
                       replaces_file_id=replaces_file_id)
        stored_path = f.enc_path
        doc = None
        if import_document and f.kind == "docx":
            from .file_service import create_document_from_file
            doc = create_document_from_file(db, f, os.path.splitext(f.name)[0], user.id,
                                            relation="replacement" if replaces_file_id else "initial")
        log(db, matter_id, user.id, "file.uploaded", "file", f.id,
            {"kind": f.kind, "size": f.size, "source_revision": f.source_revision, "document_id": doc.id if doc else None})
        db.commit()
    except UploadError as exc:
        db.rollback()
        raise bad_request("UPLOAD_REJECTED", str(exc))
    except Exception:
        db.rollback()
        if stored_path:
            try:
                (files_dir() / stored_path).unlink()
            except OSError:
                pass
        raise
    return {"file": file_out(f, [doc] if doc else []), "document": {"id": doc.id, "title": doc.title} if doc else None}


@router.get("/files/{file_id}/meta")
def file_meta(file_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "view")
    docs = db.scalars(select(Document).where(Document.file_id == f.id)).all()
    return file_out(f, docs)


@router.patch("/files/{file_id}")
def rename_file(file_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "manage_files")
    name = (body.get("name") or "").strip()
    if not name or len(name) > 200 or "/" in name or "\\" in name:
        raise bad_request("INVALID_NAME", "A file name is required (max 200 chars, no slashes)")
    for d in db.scalars(select(Document).where(Document.file_id == f.id)).all():
        d.title = os.path.splitext(name)[0]
    f.name = name  # synced on flush; Documents were mutated first above
    log(db, f.matter_id, user.id, "file.renamed", "file", f.id)
    db.commit()
    return file_out(f)


@router.post("/files/{file_id}/move")
def move_file(file_id: str, body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "manage_files")
    folder = _need_folder(db, f.matter_id, body.get("folder_id"))
    f.folder_id = folder.id if folder else None
    log(db, f.matter_id, user.id, "file.moved", "file", f.id)
    db.commit()
    return file_out(f)


@router.post("/files/{file_id}/archive")
def archive_file(file_id: str, body: dict | None = None, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "manage_files")
    f.archived = bool((body or {}).get("archived", True))
    log(db, f.matter_id, user.id, "file.archived" if f.archived else "file.unarchived", "file", f.id)
    db.commit()
    return file_out(f)


def _file_bytes(f: StoredFile) -> bytes:
    try:
        data = load_encrypted(f.enc_path)
    except FileNotFoundError:
        raise conflict("SOURCE_UNAVAILABLE", "Source unavailable: the stored file is missing")
    except ValueError:
        raise conflict("SOURCE_UNAVAILABLE", "Source unavailable: the stored file cannot be decrypted")
    return data


@router.get("/files/{file_id}/preview")
def preview_file(file_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "view")
    data = _file_bytes(f)
    if f.kind == "pdf":
        # Inline PDFs are same-origin active content: frame-ancestors/Sandbox stop them scripting the app origin.
        return Response(content=data, media_type="application/pdf",
                        headers={"Content-Disposition": f'inline; filename="{f.id}.pdf"',
                                 "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                                 "Content-Security-Policy": "default-src 'none'; frame-ancestors 'self'; sandbox"})
    # DOCX has no browser-native preview: return extracted blocks + text as JSON for the in-app paper preview.
    return {"file_id": f.id, "kind": f.kind, "label": "Older version" if f.archived else "Current version",
            "blocks": f.extracted_blocks or [], "text": f.extracted_text,
            "source_id": f.source_id, "source_revision": f.source_revision}


@router.get("/files/{file_id}/text")
def file_text(file_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "view")
    return {"file_id": f.id, "text": f.extracted_text, "pages": f.pages or [],
            "source_status": "ok" if not f.archived else "older_version"}


@router.get("/files/{file_id}/download")
def download_file(file_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, _, f = file_access(db, user, file_id, "view")
    data = _file_bytes(f)
    log(db, f.matter_id, user.id, "file.downloaded", "file", f.id)
    db.commit()
    from urllib.parse import quote
    safe = quote(f.original_name, safe="")
    return Response(content=data, media_type=f.mime,
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{safe}",
                             "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/files/{file_id}/anchor")
def file_anchor(file_id: str, block_id: str | None = None, sentence: str | None = None,
                user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Resolve a review-table anchor to the exact stored passage in this immutable source version."""
    _, _, f = file_access(db, user, file_id, "view")
    from .docx_io import block_text
    blocks = f.extracted_blocks or []
    blk = next((b for b in blocks if b["id"] == block_id), None) if block_id else None
    status = "ok"
    if blk is None:
        status = "source_unavailable" if not blocks else "anchor_missing"
    return {"file_id": f.id, "file_name": f.name, "original_name": f.original_name,
            "source_id": f.source_id, "source_revision": f.source_revision,
            "label": "Older version" if f.archived else "Current version", "archived": f.archived,
            "source_status": status, "block_id": block_id,
            "block_text": block_text(blk) if blk else None, "sentence": sentence,
            "page": blk.get("page") if blk else (1 if sentence and f.pages else None),
            "preview_url": f"/api/files/{f.id}/preview", "download_url": f"/api/files/{f.id}/download"}


# ---- case-scoped search ------------------------------------------------------

def _snippet(text: str, needle: str, width: int = 80) -> str:
    i = text.lower().find(needle.lower())
    if i < 0:
        return ""
    return text[max(0, i - width // 2): i + len(needle) + width // 2].replace("\n", " ")


@router.get("/matters/{matter_id}/search")
def search_matter(matter_id: str, q: str = Query("", min_length=0), user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    """Search only inside one matter the caller can access. Other matters are never searched, so nothing leaks."""
    require(db, user, matter_id, "view")
    term = (q or "").strip()
    if not term:
        return {"matter_id": matter_id, "query": term, "results": []}
    needle = term.lower()
    results = []
    docs = db.scalars(select(Document).where(Document.matter_id == matter_id)).all()
    doc_by_file = {d.file_id: d for d in docs if d.file_id}
    for f in db.scalars(select(StoredFile).where(StoredFile.matter_id == matter_id)).all():
        hits = []
        for b in (f.extracted_blocks or []):
            txt = "".join(r.get("text", "") for r in b.get("runs", []))
            if needle in txt.lower():
                hits.append({"block_id": b.get("id"), "page": b.get("page"), "snippet": _snippet(txt, term)})
        if needle in f.name.lower() or needle in f.original_name.lower() or hits:
            results.append({"type": "file", "file_id": f.id, "name": f.name, "kind": f.kind,
                            "archived": f.archived, "label": "Older version" if f.archived else "Current version",
                            "document_id": doc_by_file[f.id].id if f.id in doc_by_file else None,
                            "hits": hits[:5]})
    # Editable documents: search latest revision of every branch, plus titles.
    for d in docs:
        branches = db.scalars(select(Branch).where(Branch.document_id == d.id)).all()
        b_hits = []
        for br in branches:
            if not br.head_revision_id:
                continue
            from .models import Revision
            rev = db.get(Revision, br.head_revision_id)
            for b in (rev.blocks if rev else []):
                txt = "".join(r.get("text", "") for r in b.get("runs", []))
                if needle in txt.lower():
                    b_hits.append({"branch_id": br.id, "branch_name": br.name, "revision_id": rev.id,
                                   "block_id": b.get("id"), "snippet": _snippet(txt, term)})
        if needle in d.title.lower() or b_hits:
            results.append({"type": "document", "document_id": d.id, "title": d.title,
                            "archived": d.archived, "hits": b_hits[:8]})
    return {"matter_id": matter_id, "query": term, "results": results}
