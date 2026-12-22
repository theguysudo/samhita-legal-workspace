"""Transactional email for single-use invitation links.

Default provider: Brevo (free tier 300 emails/day, simple HTTPS API, no extra dependencies).
Alternative: Resend. Configuration lives in Admin → API services (encrypted key) or env:
  EMAIL_PROVIDER=brevo|resend, BREVO_API_KEY / RESEND_API_KEY, EMAIL_FROM, EMAIL_FROM_NAME,
  PUBLIC_BASE_URL (the public URL of the deployed workspace, e.g. https://samhita.example).

Security: keys stay server-side; recipient/subject are validated; error bodies from providers are
never forwarded; the email audit log stores recipient and status only (never the invite token).
"""
from __future__ import annotations

import html
import re
from typing import Any

import httpx
from sqlalchemy.orm import Session

from .config import get_settings
from .models import EmailLog
from .services_config import effective_key

_EMAIL_RE = re.compile(r"^[^@\s\r\n]+@[^@\s\r\n]+\.[^@\s\r\n]+$")


def _clean(value: str, max_len: int = 200) -> str:
    return re.sub(r"[\r\n]+", " ", str(value or "")).strip()[:max_len]


def is_configured(db: Session | None = None) -> bool:
    s = get_settings()
    if not s.email_enabled:
        return False
    key = effective_key(db, "email") if db is not None else (s.brevo_api_key if s.email_provider == "brevo" else s.resend_api_key)
    return bool(key and s.email_from)


def _log(db: Session | None, to_email: str, subject: str, kind: str, provider: str, status: str, detail: str = "") -> None:
    if db is None:
        return
    try:
        db.add(EmailLog(to_email=to_email[:254], subject=subject[:200], kind=kind[:40], provider=provider[:20],
                        status=status, detail=detail[:240]))
        db.commit()
    except Exception:
        db.rollback()


def send_email(to_email: str, subject: str, text: str, html_body: str | None = None, *,
               db: Session | None = None, kind: str = "invitation") -> dict[str, Any]:
    s = get_settings()
    to_email = (to_email or "").strip().lower()
    if not _EMAIL_RE.match(to_email):
        return {"sent": False, "status": "invalid_recipient", "provider": s.email_provider,
                "message": "A valid recipient email is required."}
    subject = _clean(subject, 200)
    provider = (s.email_provider or "brevo").strip().lower()
    if provider not in ("brevo", "resend"):
        provider = "brevo"
    key = effective_key(db, "email") if db is not None else (
        s.brevo_api_key if provider == "brevo" else s.resend_api_key
    )
    if not s.email_enabled:
        _log(db, to_email, subject, kind, provider, "skipped", "email delivery disabled")
        return {"sent": False, "status": "disabled", "provider": provider,
                "message": "Email delivery is disabled in Admin → API services."}
    if not key or not s.email_from:
        _log(db, to_email, subject, kind, provider, "skipped", "not configured")
        return {"sent": False, "status": "not_configured", "provider": provider,
                "message": "Email delivery is not configured. Add a provider API key and sender in Admin → API services."}
    from_name = _clean(s.email_from_name or "Samhita Legal", 80)
    from_email = _clean(s.email_from, 254)
    try:
        with httpx.Client(timeout=15.0, follow_redirects=False) as client:
            if provider == "brevo":
                payload = {
                    "sender": {"email": from_email, "name": from_name},
                    "to": [{"email": to_email}],
                    "subject": subject,
                    "textContent": text,
                }
                if html_body:
                    payload["htmlContent"] = html_body
                res = client.post(
                    "https://api.brevo.com/v3/smtp/email",
                    headers={"api-key": key, "Content-Type": "application/json", "Accept": "application/json"},
                    json=payload,
                )
            else:
                payload = {
                    "from": f"{from_name} <{from_email}>",
                    "to": [to_email],
                    "subject": subject,
                    "text": text,
                }
                if html_body:
                    payload["html"] = html_body
                res = client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "application/json"},
                    json=payload,
                )
    except httpx.TimeoutException:
        _log(db, to_email, subject, kind, provider, "failed", "provider timeout")
        return {"sent": False, "status": "failed", "provider": provider, "message": "The email provider timed out."}
    except httpx.HTTPError:
        _log(db, to_email, subject, kind, provider, "failed", "provider unreachable")
        return {"sent": False, "status": "failed", "provider": provider, "message": "The email provider could not be reached."}
    if res.status_code in (401, 403):
        _log(db, to_email, subject, kind, provider, "failed", "auth failed")
        return {"sent": False, "status": "failed", "provider": provider,
                "message": "The email provider rejected the configured API key."}
    if res.status_code == 429:
        _log(db, to_email, subject, kind, provider, "failed", "rate limited")
        return {"sent": False, "status": "failed", "provider": provider,
                "message": "The email provider is rate limiting requests. Try again shortly."}
    if res.status_code >= 400:
        _log(db, to_email, subject, kind, provider, "failed", f"http {res.status_code}")
        return {"sent": False, "status": "failed", "provider": provider,
                "message": f"The email provider returned an error (HTTP {res.status_code})."}
    _log(db, to_email, subject, kind, provider, "sent", "")
    return {"sent": True, "status": "sent", "provider": provider, "message": f"Invitation email sent via {provider}."}


def send_invitation_email(to_email: str, *, link: str, role: str, expires_at: str | None,
                          db: Session | None = None) -> dict[str, Any]:
    s = get_settings()
    role_label = "Editor" if role == "editor" else "Reviewer"
    subject = "Your single-use Samhita invitation link"
    expiry = "in 24 hours"
    if expires_at:
        expiry = f"at {expires_at}"
    text = (
        "You have been invited to a Samhita legal workspace.\n\n"
        f"Role: {role_label}\n"
        f"This single-use link expires {expiry}:\n{link}\n\n"
        "The link can be used once. If you were not expecting this invitation you can ignore this email.\n\n"
        "— Samhita Legal Workspace"
    )
    safe_link = html.escape(link, quote=True)
    safe_role = html.escape(role_label)
    safe_expiry = html.escape(expiry)
    html_body = f"""<!doctype html>
<html><body style="margin:0;padding:0;background:#0b0b0b;font-family:Inter,Helvetica,Arial,sans-serif;color:#f1f1f1;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0b0b;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#151515;border:1px solid #2c2c2c;border-radius:14px;padding:32px;">
        <tr><td style="padding:0 0 8px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#999999;">Samhita · Legal workspace</td></tr>
        <tr><td style="padding:0 0 14px;font-size:24px;font-weight:700;color:#ffffff;">You're invited to review a matter</td></tr>
        <tr><td style="padding:0 0 18px;font-size:14px;line-height:1.6;color:#c4c4c4;">You have been invited as <strong style="color:#f1f1f1;">{safe_role}</strong>. This is a single-use invitation link that expires {safe_expiry}.</td></tr>
        <tr><td align="center" style="padding:6px 0 22px;">
          <a href="{safe_link}" style="display:inline-block;background:#f2f2f2;color:#0a0a0a;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;">Accept invitation</a>
        </td></tr>
        <tr><td style="padding:0 0 10px;font-size:12px;line-height:1.6;color:#999999;word-break:break-all;">Or paste this link into your browser:<br><a href="{safe_link}" style="color:#d0d0d0;">{safe_link}</a></td></tr>
        <tr><td style="padding:10px 0 0;border-top:1px solid #2c2c2c;font-size:11px;line-height:1.6;color:#777777;">The link can be used once and then stops working. If you weren't expecting this invitation, you can ignore this email.</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>"""
    return send_email(to_email, subject, text, html_body, db=db, kind="invitation")
