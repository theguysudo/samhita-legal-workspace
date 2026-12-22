"""Admin panel API: users & credentials, access levels, API services, workspace features.

All routes require an administrator account (users.is_admin). API keys are stored encrypted and
are never returned by any endpoint; status responses only say whether a key is set.
"""
from __future__ import annotations

import re
import secrets
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from . import ai_providers, email_service, exa_service, services_config
from .db import get_db
from .deps import bad_request, get_current_user, not_found, require_admin, serialize_user
from .models import EmailLog, Firm, Invitation, Matter, MatterMembership, User, utcnow
from .rate_limit import login_account_limiter, login_ip_limiter
from .security import issue_token, password_hash, verify_password

router = APIRouter(prefix="/api/admin")

VALID_ROLES = ("partner", "editor", "invited_reviewer")
VALID_ACCESS = ("full", "executive", "standard", "basic", "reviewer")
_EMAIL_RE = re.compile(r"^[^@\s\r\n]+@[^@\s\r\n]+\.[^@\s\r\n]+$")
_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,39}$")


@router.post("/auth/login")
def admin_login(body: dict, request: Request, db: Session = Depends(get_db)):
    """Dedicated administrator sign-in. Only active is_admin accounts may obtain a token here."""
    raw_ident = body.get("identifier") or body.get("email") or body.get("username") or ""
    ident = raw_ident.strip().lower()[:254] if isinstance(raw_ident, str) else ""
    password = body.get("password") if isinstance(body.get("password"), str) else ""
    if not ident or not password or len(password) > 1024:
        raise bad_request("INVALID_CREDENTIALS", "Invalid administrator credentials")
    ip = (request.client.host if request.client else "unknown") or "unknown"
    acct_key = f"admin|{ip}|{ident}"
    retry = max(login_account_limiter.retry_after(acct_key), login_ip_limiter.retry_after(f"ip|{ip}"))
    if retry:
        raise HTTPException(status_code=429, detail={
            "code": "RATE_LIMITED",
            "message": f"Too many failed sign-in attempts. Try again in {retry} seconds.",
            "retry_after": retry,
        })
    user = db.scalar(select(User).where(or_(User.email == ident, User.username == ident)))
    if (
        user is None
        or not user.active
        or not getattr(user, "is_admin", False)
        or not verify_password(password, user.password_hash)
    ):
        login_account_limiter.hit(acct_key)
        login_ip_limiter.hit(f"ip|{ip}")
        raise bad_request("INVALID_CREDENTIALS", "Invalid administrator credentials")
    login_account_limiter.reset(acct_key)
    token = issue_token(user.id, user.firm_id, user.token_version)
    return {"access_token": token, "token_type": "bearer", "user": serialize_user(user)}


def _user_matters(db: Session, user: User) -> list[dict[str, Any]]:
    rows = db.scalars(select(MatterMembership).where(MatterMembership.user_id == user.id)).all()
    out = []
    for m in rows:
        matter = db.get(Matter, m.matter_id)
        out.append({
            "id": m.matter_id,
            "name": matter.name if matter else m.matter_id,
            "role": m.role,
            "firm_id": matter.firm_id if matter else None,
        })
    return out


def _admin_user_out(db: Session, u: User) -> dict[str, Any]:
    firm = db.get(Firm, u.firm_id) if u.firm_id else None
    return {
        **serialize_user(u),
        "active": bool(u.active),
        "firm_name": firm.name if firm else None,
        "matters": _user_matters(db, u),
        "created_at": u.created_at.isoformat() + "Z" if u.created_at else None,
    }


def _firm_for_admin(db: Session, admin: User) -> Firm | None:
    if admin.firm_id:
        firm = db.get(Firm, admin.firm_id)
        if firm:
            return firm
    return db.scalars(select(Firm).order_by(Firm.id)).first()


def _parse_matters(db: Session, raw: Any, firm_id: str | None) -> list[tuple[str, str]]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise bad_request("INVALID_MATTERS", "matters must be a list")
    out: list[tuple[str, str]] = []
    seen: set[str] = set()
    for item in raw:
        if isinstance(item, str):
            mid, role = item, None
        elif isinstance(item, dict):
            mid = item.get("matter_id") or item.get("id")
            role = item.get("role")
        else:
            continue
        if not isinstance(mid, str) or not mid or mid in seen:
            continue
        matter = db.get(Matter, mid)
        if matter is None or (firm_id is not None and matter.firm_id != firm_id):
            raise bad_request("INVALID_MATTER", "One of the selected matters does not exist in this firm")
        role_val = role if isinstance(role, str) and role in VALID_ROLES else "invited_reviewer"
        seen.add(mid)
        out.append((mid, role_val))
    return out


def _set_memberships(db: Session, user: User, pairs: list[tuple[str, str]], admin: User) -> None:
    existing = db.scalars(select(MatterMembership).where(MatterMembership.user_id == user.id)).all()
    for m in existing:
        db.delete(m)
    db.flush()
    for mid, role in pairs:
        db.add(MatterMembership(user_id=user.id, matter_id=mid, role=role, added_by=admin.id))


@router.get("/overview")
def overview(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.scalars(select(User)).all()
    matters = db.scalars(select(Matter)).all()
    invs = db.scalars(select(Invitation)).all()
    svcs = services_config.services_status(db)
    ws = services_config.get_workspace_config(db)
    emails = db.scalars(select(EmailLog).order_by(EmailLog.id.desc()).limit(8)).all()
    return {
        "users": {
            "total": len(users),
            "active": len([u for u in users if u.active]),
            "admins": len([u for u in users if getattr(u, "is_admin", False)]),
        },
        "matters": len(matters),
        "invitations": {
            "total": len(invs),
            "pending": len([i for i in invs if not i.used_at and not i.revoked_at and i.expires_at > utcnow()]),
        },
        "services": svcs,
        "configured_services": len([s for s in svcs if s.get("configured")]),
        "workspace": ws,
        "feature_catalog": services_config.WORKSPACE_FEATURES,
        "recent_emails": [
            {"id": e.id, "to": e.to_email, "subject": e.subject, "kind": e.kind,
             "provider": e.provider, "status": e.status, "detail": e.detail,
             "created_at": e.created_at.isoformat() + "Z"} for e in emails
        ],
        "me": serialize_user(admin),
    }


@router.get("/matters")
def list_matters(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    out = []
    for m in db.scalars(select(Matter).order_by(Matter.id)).all():
        firm = db.get(Firm, m.firm_id)
        out.append({"id": m.id, "name": m.name, "firm_id": m.firm_id, "firm_name": firm.name if firm else None})
    return {"matters": out, "firms": [{"id": f.id, "name": f.name} for f in db.scalars(select(Firm)).all()]}


@router.get("/users")
def list_users(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.scalars(select(User).order_by(User.name)).all()
    return {"users": [_admin_user_out(db, u) for u in users], "roles": list(VALID_ROLES),
            "access_levels": list(VALID_ACCESS)}


@router.post("/users")
def create_user(body: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    name = body.get("name").strip() if isinstance(body.get("name"), str) else ""
    if not name or len(name) > 120:
        raise bad_request("INVALID_NAME", "Full name is required (max 120 characters)")
    email = body.get("email").strip().lower() if isinstance(body.get("email"), str) else ""
    if not _EMAIL_RE.match(email) or len(email) > 254:
        raise bad_request("INVALID_EMAIL", "A valid email is required")
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise bad_request("EMAIL_EXISTS", "An account with that email already exists")
    username = body.get("username").strip().lower() if isinstance(body.get("username"), str) else ""
    if username:
        if not _USERNAME_RE.match(username):
            raise bad_request("INVALID_USERNAME", "Username must be 3–40 characters: letters, numbers, dots, dashes or underscores")
        if db.scalar(select(User).where(User.username == username)) is not None:
            raise bad_request("USERNAME_EXISTS", "That username is already taken")
    else:
        username = None
    password = body.get("password") if isinstance(body.get("password"), str) else ""
    if len(password) < 8 or len(password) > 128:
        raise bad_request("WEAK_PASSWORD", "Password must be between 8 and 128 characters")
    role = body.get("role") if body.get("role") in VALID_ROLES else "editor"
    access = body.get("access_level") if body.get("access_level") in VALID_ACCESS else "standard"
    designation = body.get("designation").strip()[:120] if isinstance(body.get("designation"), str) else ""
    is_admin = bool(body.get("is_admin", False))
    firm_id = body.get("firm_id") if isinstance(body.get("firm_id"), str) else None
    if firm_id:
        firm = db.get(Firm, firm_id)
        if firm is None:
            raise bad_request("INVALID_FIRM", "Selected firm does not exist")
    else:
        firm = _firm_for_admin(db, admin)
        firm_id = firm.id if firm else None
    pairs = _parse_matters(db, body.get("matters") if body.get("matters") is not None else body.get("matter_ids"), firm_id)
    user = User(
        id="u_" + secrets.token_hex(5),
        firm_id=firm_id,
        name=name,
        email=email,
        username=username,
        role=role,
        designation=designation,
        access_level=access,
        is_admin=is_admin,
        password_hash=password_hash(password),
        active=True,
        token_version=0,
    )
    db.add(user)
    db.flush()
    for mid, mrole in pairs:
        db.add(MatterMembership(user_id=user.id, matter_id=mid, role=mrole, added_by=admin.id))
    db.commit()
    db.refresh(user)
    return _admin_user_out(db, user)


@router.patch("/users/{user_id}")
def update_user(user_id: str, body: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if user is None:
        raise not_found()
    if isinstance(body.get("name"), str):
        name = body["name"].strip()
        if not name or len(name) > 120:
            raise bad_request("INVALID_NAME", "Full name is required (max 120 characters)")
        user.name = name
    if isinstance(body.get("email"), str):
        email = body["email"].strip().lower()
        if not _EMAIL_RE.match(email) or len(email) > 254:
            raise bad_request("INVALID_EMAIL", "A valid email is required")
        other = db.scalar(select(User).where(User.email == email, User.id != user.id))
        if other is not None:
            raise bad_request("EMAIL_EXISTS", "An account with that email already exists")
        user.email = email
    if "username" in body:
        username = body["username"].strip().lower() if isinstance(body.get("username"), str) else ""
        if username:
            if not _USERNAME_RE.match(username):
                raise bad_request("INVALID_USERNAME", "Username must be 3–40 characters: letters, numbers, dots, dashes or underscores")
            other = db.scalar(select(User).where(User.username == username, User.id != user.id))
            if other is not None:
                raise bad_request("USERNAME_EXISTS", "That username is already taken")
            user.username = username
        else:
            user.username = None
    if isinstance(body.get("designation"), str):
        user.designation = body["designation"].strip()[:120]
    if body.get("role") in VALID_ROLES:
        user.role = body["role"]
    if body.get("access_level") in VALID_ACCESS:
        user.access_level = body["access_level"]
    if "is_admin" in body:
        becoming_admin = bool(body["is_admin"])
        if user.id == admin.id and not becoming_admin:
            raise bad_request("LAST_ADMIN", "You cannot remove your own administrator access")
        if getattr(user, "is_admin", False) and not becoming_admin:
            others = [u for u in db.scalars(select(User)).all() if u.id != user.id and getattr(u, "is_admin", False) and u.active]
            if not others:
                raise bad_request("LAST_ADMIN", "At least one active administrator is required")
        user.is_admin = becoming_admin
    if "active" in body:
        active = bool(body["active"])
        if user.id == admin.id and not active:
            raise bad_request("LAST_ADMIN", "You cannot deactivate your own account")
        if getattr(user, "is_admin", False) and not active:
            others = [u for u in db.scalars(select(User)).all() if u.id != user.id and getattr(u, "is_admin", False) and u.active]
            if not others:
                raise bad_request("LAST_ADMIN", "At least one active administrator is required")
        user.active = active
        if not active:
            user.token_version = (user.token_version or 0) + 1
    if isinstance(body.get("password"), str) and body["password"]:
        pw = body["password"]
        if len(pw) < 8 or len(pw) > 128:
            raise bad_request("WEAK_PASSWORD", "Password must be between 8 and 128 characters")
        user.password_hash = password_hash(pw)
        user.token_version = (user.token_version or 0) + 1
    if "matters" in body:
        pairs = _parse_matters(db, body.get("matters"), user.firm_id)
        _set_memberships(db, user, pairs, admin)
    elif "matter_ids" in body:
        pairs = _parse_matters(db, body.get("matter_ids"), user.firm_id)
        _set_memberships(db, user, pairs, admin)
    db.commit()
    db.refresh(user)
    return _admin_user_out(db, user)


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: str, body: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if user is None:
        raise not_found()
    pw = body.get("password") if isinstance(body.get("password"), str) else ""
    if len(pw) < 8 or len(pw) > 128:
        raise bad_request("WEAK_PASSWORD", "Password must be between 8 and 128 characters")
    user.password_hash = password_hash(pw)
    user.token_version = (user.token_version or 0) + 1
    db.commit()
    return {"ok": True, "id": user.id, "note": "Password updated. Existing sessions for this account were revoked."}


@router.delete("/users/{user_id}")
def deactivate_user(user_id: str, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if user is None:
        raise not_found()
    if user.id == admin.id:
        raise bad_request("LAST_ADMIN", "You cannot deactivate your own account")
    if getattr(user, "is_admin", False):
        others = [u for u in db.scalars(select(User)).all() if u.id != user.id and getattr(u, "is_admin", False) and u.active]
        if not others:
            raise bad_request("LAST_ADMIN", "At least one active administrator is required")
    user.active = False
    user.token_version = (user.token_version or 0) + 1
    db.commit()
    db.refresh(user)
    return {**_admin_user_out(db, user), "deactivated": True}


@router.get("/services")
def list_services(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return {"services": services_config.services_status(db)}


@router.put("/services/{service}")
def update_service(service: str, body: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if service not in services_config.SERVICES:
        raise not_found()
    try:
        status = services_config.save_service(db, admin, service, body if isinstance(body, dict) else {})
    except ValueError as exc:
        code = str(exc)
        messages = {
            "INVALID_PROVIDER": "Email provider must be brevo or resend",
            "INVALID_FROM_EMAIL": "A valid sender email is required",
            "INVALID_PUBLIC_URL": "Public base URL must start with http:// or https://",
        }
        raise bad_request(code, messages.get(code, "Invalid service configuration"))
    db.commit()
    return {"service": status, "services": services_config.services_status(db)}


@router.post("/services/{service}/test")
def test_service(service: str, body: dict | None = None, admin: User = Depends(require_admin),
                 db: Session = Depends(get_db)):
    if service not in services_config.SERVICES:
        raise not_found()
    body = body or {}
    if service in services_config.AI_SERVICES:
        if not services_config.effective_key(db, service):
            return {"ok": False, "message": "Add an API key first."}
        try:
            text, model = ai_providers._chat_completion(
                service,
                [{"role": "user", "content": "Reply with the single word: OK"}],
                max_tokens=8,
                temperature=0,
            )
            return {"ok": True, "message": f"{services_config.SERVICE_LABELS[service]} connected — {model} replied."}
        except ai_providers.ProviderError as exc:
            return {"ok": False, "message": exc.message, "code": exc.code}
    if service == "exa":
        return exa_service.test_connection(db)
    # email: send a test message to the admin (or a requested recipient)
    to = body.get("to") if isinstance(body.get("to"), str) and body.get("to").strip() else admin.email
    if not email_service.is_configured(db):
        return {"ok": False, "status": "not_configured",
                "message": "Add a provider API key and sender email first."}
    res = email_service.send_email(
        to,
        "Samhita email delivery test",
        "This is a test email from your Samhita workspace admin panel. If you received it, invitation delivery is connected.",
        "<p>This is a test email from your <strong>Samhita</strong> workspace admin panel. If you received it, invitation delivery is connected.</p>",
        db=db,
        kind="test",
    )
    return {"ok": bool(res.get("sent")), "status": res.get("status"), "message": res.get("message"),
            "provider": res.get("provider"), "to": to}


@router.get("/emails")
def list_emails(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(EmailLog).order_by(EmailLog.id.desc()).limit(60)).all()
    return {"emails": [
        {"id": e.id, "to": e.to_email, "subject": e.subject, "kind": e.kind, "provider": e.provider,
         "status": e.status, "detail": e.detail, "created_at": e.created_at.isoformat() + "Z"}
        for e in rows
    ]}


@router.get("/workspace")
def get_workspace(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return {"workspace": services_config.get_workspace_config(db),
            "feature_catalog": services_config.WORKSPACE_FEATURES}


@router.put("/workspace")
def update_workspace(body: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        ws = services_config.save_workspace_config(db, admin, body if isinstance(body, dict) else {})
    except ValueError as exc:
        code = str(exc) or "INVALID_WORKSPACE_CONFIG"
        raise bad_request(code, "Custom feature links must start with / or https://")
    db.commit()
    return {"workspace": ws, "feature_catalog": services_config.WORKSPACE_FEATURES}


# ---- public workspace configuration (no secrets; consumed by the frontend shell) ----
public_router = APIRouter(prefix="/api")


@public_router.get("/workspace/config")
def workspace_config_public(db: Session = Depends(get_db)):
    ws = services_config.get_workspace_config(db)
    return {
        "workspace_name": ws["workspace_name"],
        "welcome_note": ws["welcome_note"],
        "features": ws["features"],
        "custom_features": [f for f in ws["custom_features"] if f.get("enabled", True)],
        "feature_catalog": services_config.WORKSPACE_FEATURES,
    }
