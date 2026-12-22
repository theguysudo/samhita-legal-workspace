"""Admin-managed service credentials and workspace settings.

Credentials are encrypted at rest with the app Fernet key. Admin APIs expose only whether a key
is configured and where it came from. Runtime settings are refreshed from the database so changes
made in the Admin panel take effect immediately without a restart.
"""
from __future__ import annotations

import re
from typing import Any

from sqlalchemy.orm import Session

from .config import get_settings, reload_settings
from .models import AppSetting, ServiceCredential, User, utcnow
from .security import decrypt_text, encrypt_text

AI_SERVICES = ("nvidia", "groq")
SERVICES = ("nvidia", "groq", "exa", "email")

SERVICE_LABELS: dict[str, str] = {
    "nvidia": "NVIDIA NIM",
    "groq": "Groq",
    "exa": "Exa Search",
    "email": "Email delivery",
}

WORKSPACE_FEATURES: list[dict[str, str]] = [
    {"id": "updates", "label": "Updates", "href": "/app", "description": "Firm home, matters, tasks and recent activity."},
    {"id": "assistant", "label": "Assistant", "href": "/assistant", "description": "AI assistant with workspace actions."},
    {"id": "cowork", "label": "CoWork", "href": "/cowork", "description": "Firm-wide collaboration and live drafting."},
    {"id": "docs", "label": "Docs", "href": "/docs", "description": "Drafting editor with writing checks and comments."},
    {"id": "sheet", "label": "Sheets", "href": "/sheet", "description": "Tabular review and issue trackers."},
    {"id": "research", "label": "Research", "href": "/research", "description": "Exa / web research and open legal collections."},
    {"id": "archive", "label": "Archive", "href": "/archive", "description": "Real legal library and public-domain volumes."},
    {"id": "atlas", "label": "Atlas", "href": "/atlas", "description": "Map matters, files and people."},
    {"id": "studio", "label": "Studio", "href": "/studio", "description": "Templates and presentation workspace."},
    {"id": "admin", "label": "Admin", "href": "/admin", "description": "Users, API services and workspace controls."},
]

DEFAULT_WORKSPACE: dict[str, Any] = {
    "features": {f["id"]: True for f in WORKSPACE_FEATURES},
    "custom_features": [],
}

_FEATURE_ALIASES: dict[str, str] = {}
for _feature in WORKSPACE_FEATURES:
    _FEATURE_ALIASES[_feature["id"]] = _feature["id"]
    _FEATURE_ALIASES[_feature["label"].lower()] = _feature["id"]
    _FEATURE_ALIASES[_feature["label"].lower() + "s"] = _feature["id"]
_FEATURE_ALIASES["home"] = "updates"


def normalize_feature_id(value: Any) -> str:
    """Map a feature id or human label (including plurals) to its canonical id."""
    key = str(value or "").strip().lower().replace("_", " ")
    return _FEATURE_ALIASES.get(key, key)

_EMAIL_RE = re.compile(r"^[^@\s\r\n]+@[^@\s\r\n]+\.[^@\s\r\n]+$")


def _row(db: Session, service: str) -> ServiceCredential | None:
    return db.get(ServiceCredential, service)


def _env_key(service: str, s) -> str:
    if service == "nvidia":
        return s.nvidia_api_key
    if service == "groq":
        return s.groq_api_key
    if service == "exa":
        return s.exa_api_key
    if service == "email":
        return s.brevo_api_key if s.email_provider == "brevo" else s.resend_api_key
    return ""


def effective_key(db: Session, service: str) -> str:
    """Decrypted API key for server-side provider calls. Never return this to a client."""
    row = _row(db, service)
    if row is not None and row.api_key_enc:
        key = decrypt_text(row.api_key_enc)
        if key:
            return key
    return _env_key(service, get_settings())


def _apply_runtime(db: Session) -> None:
    """Reload env-based Settings, then overlay admin-managed credentials/settings."""
    s = reload_settings()
    allowed = list(s.ai_allowed_services or ["demo"])
    if "demo" not in allowed:
        allowed.insert(0, "demo")
    for service in SERVICES:
        row = _row(db, service)
        if row is None:
            continue
        if service in AI_SERVICES:
            if row.api_key_enc:
                key = decrypt_text(row.api_key_enc)
                if service == "nvidia":
                    s.nvidia_api_key = key
                else:
                    s.groq_api_key = key
            if row.model:
                if service == "nvidia":
                    s.nvidia_model = row.model
                else:
                    s.groq_model = row.model
            # Explicit enabled flag controls the allowlist for admin-saved rows.
            if row.enabled and service not in allowed:
                allowed.append(service)
            if not row.enabled and service in allowed:
                allowed.remove(service)
        elif service == "exa":
            if row.api_key_enc:
                s.exa_api_key = decrypt_text(row.api_key_enc)
            s.exa_enabled = bool(row.enabled)
        elif service == "email":
            provider = (row.provider or s.email_provider or "brevo").strip().lower()
            if provider not in ("brevo", "resend"):
                provider = "brevo"
            s.email_provider = provider
            if row.api_key_enc:
                key = decrypt_text(row.api_key_enc)
                if provider == "brevo":
                    s.brevo_api_key = key
                else:
                    s.resend_api_key = key
            if row.from_email:
                s.email_from = row.from_email
            if row.from_name:
                s.email_from_name = row.from_name
            if row.public_base_url:
                s.public_base_url = row.public_base_url.rstrip("/")
            s.email_enabled = bool(row.enabled)
    s.ai_allowed_services = allowed


def refresh_runtime(db: Session) -> None:
    _apply_runtime(db)


def ai_service_status(db: Session, service: str) -> dict[str, Any]:
    s = get_settings()
    row = _row(db, service)
    env_key = _env_key(service, s)
    configured = bool(effective_key(db, service))
    if service in AI_SERVICES:
        model = (row.model if row and row.model else (s.nvidia_model if service == "nvidia" else s.groq_model))
        return {
            "id": service,
            "label": SERVICE_LABELS[service],
            "kind": "ai",
            "configured": configured,
            "source": "admin" if row is not None and row.api_key_enc else ("env" if env_key else "none"),
            "enabled": service in (s.ai_allowed_services or []),
            "model": model,
            "updated_at": row.updated_at.isoformat() + "Z" if row else None,
        }
    if service == "exa":
        return {
            "id": service,
            "label": SERVICE_LABELS[service],
            "kind": "search",
            "configured": configured,
            "source": "admin" if row is not None and row.api_key_enc else ("env" if env_key else "none"),
            "enabled": bool(s.exa_enabled) if configured else False,
            "updated_at": row.updated_at.isoformat() + "Z" if row else None,
        }
    # email
    provider = (row.provider if row and row.provider else s.email_provider) or "brevo"
    return {
        "id": service,
        "label": SERVICE_LABELS[service],
        "kind": "email",
        "configured": configured and bool(s.email_from),
        "has_key": configured,
        "source": "admin" if row is not None and row.api_key_enc else ("env" if env_key else "none"),
        "enabled": bool(s.email_enabled),
        "provider": provider,
        "from_email": s.email_from,
        "from_name": s.email_from_name,
        "public_base_url": s.public_base_url,
        "updated_at": row.updated_at.isoformat() + "Z" if row else None,
    }


def services_status(db: Session) -> list[dict[str, Any]]:
    return [ai_service_status(db, svc) for svc in SERVICES]


def save_service(db: Session, admin: User, service: str, body: dict) -> dict[str, Any]:
    if service not in SERVICES:
        raise ValueError("UNKNOWN_SERVICE")
    row = _row(db, service)
    if row is None:
        row = ServiceCredential(service=service, enabled=True)
        db.add(row)
    if service in AI_SERVICES:
        if isinstance(body.get("api_key"), str) and body["api_key"].strip():
            row.api_key_enc = encrypt_text(body["api_key"].strip())
        if body.get("clear_key") is True:
            row.api_key_enc = ""
        if isinstance(body.get("model"), str) and body["model"].strip():
            row.model = body["model"].strip()[:160]
        if "enabled" in body:
            row.enabled = bool(body["enabled"])
        elif row.updated_at is None and row.api_key_enc:
            row.enabled = True
    elif service == "exa":
        if isinstance(body.get("api_key"), str) and body["api_key"].strip():
            row.api_key_enc = encrypt_text(body["api_key"].strip())
        if body.get("clear_key") is True:
            row.api_key_enc = ""
        if "enabled" in body:
            row.enabled = bool(body["enabled"])
    elif service == "email":
        provider = str(body.get("provider") or row.provider or get_settings().email_provider or "brevo").strip().lower()
        if provider not in ("brevo", "resend"):
            raise ValueError("INVALID_PROVIDER")
        row.provider = provider
        if isinstance(body.get("api_key"), str) and body["api_key"].strip():
            row.api_key_enc = encrypt_text(body["api_key"].strip())
        if body.get("clear_key") is True:
            row.api_key_enc = ""
        for field in ("from_email", "from_name", "public_base_url"):
            if isinstance(body.get(field), str):
                val = body[field].strip()
                if field == "from_email" and val and not _EMAIL_RE.match(val):
                    raise ValueError("INVALID_FROM_EMAIL")
                if field == "public_base_url" and val and not re.match(r"^https?://", val):
                    raise ValueError("INVALID_PUBLIC_URL")
                setattr(row, field, val[:254])
        if "enabled" in body:
            row.enabled = bool(body["enabled"])
    row.updated_by = admin.id
    row.updated_at = utcnow()
    db.flush()
    _apply_runtime(db)
    return ai_service_status(db, service)


def get_workspace_config(db: Session) -> dict[str, Any]:
    row = db.get(AppSetting, "workspace_config")
    stored = row.value if row is not None and isinstance(row.value, dict) else {}
    features = dict(DEFAULT_WORKSPACE["features"])
    if isinstance(stored.get("features"), dict):
        for k, v in stored["features"].items():
            if k in features:
                features[k] = bool(v)
    custom: list[dict[str, Any]] = []
    if isinstance(stored.get("custom_features"), list):
        for item in stored["custom_features"]:
            if not isinstance(item, dict):
                continue
            fid = str(item.get("id") or "").strip()[:40]
            label = str(item.get("label") or "").strip()[:60]
            href = str(item.get("href") or "").strip()[:240]
            if not fid or not label or not href:
                continue
            if not (href.startswith("/") or href.startswith("https://")):
                raise ValueError("INVALID_FEATURE_HREF")
            custom.append({
                "id": fid,
                "label": label,
                "description": str(item.get("description") or "").strip()[:240],
                "href": href,
                "icon": str(item.get("icon") or "sparkles").strip()[:24],
                "enabled": bool(item.get("enabled", True)),
            })
    out = {
        "features": features,
        "custom_features": custom,
        "workspace_name": str(stored.get("workspace_name") or "Samhita")[:60],
        "welcome_note": str(stored.get("welcome_note") or "")[:280],
    }
    return out


def save_workspace_config(db: Session, admin: User, body: dict) -> dict[str, Any]:
    current = get_workspace_config(db)
    features = dict(current["features"])
    if isinstance(body.get("features"), dict):
        for k, v in body["features"].items():
            if k in features:
                features[k] = bool(v)
    custom = current["custom_features"]
    if isinstance(body.get("custom_features"), list):
        next_custom: list[dict[str, Any]] = []
        seen: set[str] = set()
        for item in body["custom_features"]:
            if not isinstance(item, dict):
                continue
            fid = re.sub(r"[^a-z0-9_-]", "-", str(item.get("id") or "").strip().lower())[:40]
            label = str(item.get("label") or "").strip()[:60]
            href = str(item.get("href") or "").strip()[:240]
            if not fid:
                fid = "custom-" + re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-")[:24]
            if not fid or not label or not href or fid in seen:
                continue
            if not (href.startswith("/") or href.startswith("https://")):
                raise ValueError("INVALID_FEATURE_HREF")
            seen.add(fid)
            next_custom.append({
                "id": fid,
                "label": label,
                "description": str(item.get("description") or "").strip()[:240],
                "href": href,
                "icon": str(item.get("icon") or "sparkles").strip()[:24],
                "enabled": bool(item.get("enabled", True)),
            })
        custom = next_custom[:30]
    stored = {
        "features": features,
        "custom_features": custom,
        "workspace_name": str(body.get("workspace_name", current["workspace_name"]) or "Samhita")[:60],
        "welcome_note": str(body.get("welcome_note", current["welcome_note"]) or "")[:280],
    }
    row = db.get(AppSetting, "workspace_config")
    if row is None:
        row = AppSetting(key="workspace_config", value=stored)
        db.add(row)
    else:
        row.value = stored
    row.updated_by = admin.id
    row.updated_at = utcnow()
    db.flush()
    return get_workspace_config(db)
