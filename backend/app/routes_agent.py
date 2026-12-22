"""Assistant workspace-agent endpoint: plan + execute admin tools, return UI actions."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import assistant_agent, assistant_service
from .db import get_db
from .deps import _user_from_token, bad_request
from .models import Activity, Matter, MatterMembership

router = APIRouter(prefix="/api/assistant")


def _workspace_activity(db: Session, user) -> list[dict]:
    """Latest activity per matter the user belongs to — grounds 'where was I / recent changes'."""
    rows = db.execute(
        select(Matter, MatterMembership)
        .join(MatterMembership, MatterMembership.matter_id == Matter.id)
        .where(MatterMembership.user_id == user.id)
        .limit(12)
    ).all()
    out: list[dict] = []
    for matter, membership in rows:
        acts = db.scalars(
            select(Activity)
            .where(Activity.matter_id == matter.id)
            .order_by(Activity.created_at.desc())
            .limit(4)
        ).all()
        out.append({
            "matter_id": matter.id,
            "matter_name": matter.name,
            "my_role": membership.role,
            "recent": [
                {
                    "actor": a.actor_id,
                    "action": a.action,
                    "entity": a.entity_type or a.entity_id,
                    "at": a.created_at.isoformat() if a.created_at else None,
                }
                for a in acts
            ],
        })
    out.sort(key=lambda r: (r["recent"][0]["at"] if r["recent"] else ""), reverse=True)
    return out


def _optional_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)):
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token and not token.startswith("demo-"):
            return _user_from_token(db, token)
    return None


@router.post("/agent")
def agent_turn(body: dict, user=Depends(_optional_user), db: Session = Depends(get_db)):
    raw_messages = body.get("messages")
    if not isinstance(raw_messages, list):
        raise bad_request("INVALID_MESSAGES", "messages must be a list")
    messages: list[dict[str, str]] = []
    for m in raw_messages[-20:]:
        if isinstance(m, dict) and m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str):
            messages.append({"role": m["role"], "content": m["content"][:6000]})
    if not any(m["role"] == "user" for m in messages):
        raise bad_request("MESSAGE_REQUIRED", "A user message is required")
    context = body.get("context") if isinstance(body.get("context"), dict) else {}
    if user is not None:
        try:
            context["workspace_activity"] = _workspace_activity(db, user)
        except Exception:
            pass  # activity grounding is best-effort; the planner works without it
    model_entry = assistant_service.parse_model(body.get("model"))
    result = assistant_agent.plan(messages, context, model_entry)
    actions = assistant_agent.execute_admin_actions(result.get("actions") or [], user, db)
    result["actions"] = actions
    result["admin_authenticated"] = bool(user and getattr(user, "is_admin", False))
    result["engine"] = "agent"
    return result


@router.get("/agent/tools")
def agent_tools():
    return {"client": assistant_agent.CLIENT_TOOLS, "admin": assistant_agent.ADMIN_TOOLS}
