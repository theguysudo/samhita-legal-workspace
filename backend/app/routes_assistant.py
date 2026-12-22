"""AI Assistant routes: model catalog, streaming chat (SSE), and search-intent refinement.

Samhita assistant API routes.
- GET  /api/assistant/models        model catalog + modes + defaults
- POST /api/assistant/refine-search decide whether a question needs live web search
- POST /api/assistant/chat          SSE stream: meta, search, reasoning, delta, notice, done
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import assistant_service
from .config import get_settings
from .db import get_db
from .deps import bad_request, get_current_user, require
from .models import CaseContext, Client
from .rate_limit import assistant_chat_limiter, assistant_refine_limiter

router = APIRouter(prefix="/api/assistant")

MODES = {"normal", "thinking", "research"}
WEB_SEARCH = {"auto", "on", "off"}


def _limit(limiter, key: str, what: str) -> None:
    retry = limiter.retry_after(key)
    if retry:
        raise HTTPException(status_code=429, detail={
            "code": "RATE_LIMITED",
            "message": f"Too many {what} requests. Try again in {retry} seconds.",
            "retry_after": retry,
        })
    limiter.hit(key)


def _clean_messages(raw, *, limit: int = 16, max_len: int = 8000) -> list[dict[str, str]]:
    if not isinstance(raw, list) or not raw:
        raise bad_request("MESSAGES_REQUIRED", "messages must be a non-empty list")
    out: list[dict[str, str]] = []
    for item in raw[-limit:]:
        if not isinstance(item, dict):
            raise bad_request("MESSAGES_INVALID", "Each message must be an object")
        role = item.get("role")
        content = item.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str):
            raise bad_request("MESSAGES_INVALID", "Each message needs role user|assistant and string content")
        text = content.strip()
        if text:
            out.append({"role": role, "content": text[:max_len]})
    if not out or out[-1]["role"] != "user":
        raise bad_request("MESSAGES_INVALID", "The last message must be from the user")
    return out


@router.get("/models")
def assistant_models(user=Depends(get_current_user)):
    return assistant_service.catalog(get_settings())


@router.post("/refine-search")
def assistant_refine_search(body: dict, user=Depends(get_current_user)):
    """Decide whether the latest user message needs a live web search and return a clean query."""
    _limit(assistant_refine_limiter, user.id, "assistant search-refine")
    latest = body.get("latest")
    if latest is not None and not isinstance(latest, str):
        raise bad_request("INVALID_INPUT", "latest must be a string")
    raw = body.get("messages") or []
    messages: list[dict[str, str]] = []
    if isinstance(raw, list):
        for item in raw[-8:]:
            if isinstance(item, dict) and item.get("role") in ("user", "assistant") and isinstance(item.get("content"), str):
                messages.append({"role": item["role"], "content": item["content"][:4000]})
    if latest is not None and len(latest) > 4000:
        raise bad_request("INVALID_INPUT", "latest is too long")
    return assistant_service.refine_search(messages, latest.strip() if isinstance(latest, str) else None)


@router.post("/chat")
def assistant_chat(body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Stream an assistant answer as Server-Sent Events.

    Body: {messages:[{role,content}], model?: "provider:model", mode?: normal|thinking|research,
           web_search?: auto|on|off, matter_id?: string}
    """
    s = get_settings()
    messages = _clean_messages(body.get("messages"))

    model_entry = assistant_service.parse_model(body.get("model"), s)
    mode = body.get("mode") or "normal"
    if not isinstance(mode, str) or mode not in MODES:
        raise bad_request("MODE_INVALID", "mode must be one of normal, thinking, research")

    web_search = body.get("web_search", "auto")
    if isinstance(web_search, bool):
        web_search = "on" if web_search else "off"
    if not isinstance(web_search, str) or web_search not in WEB_SEARCH:
        raise bad_request("WEB_SEARCH_INVALID", "web_search must be one of auto, on, off")

    matter_name = ""
    client_name = ""
    ctx_items: list[dict] = []
    matter_id = body.get("matter_id")
    if matter_id:
        if not isinstance(matter_id, str):
            raise bad_request("MATTER_REQUIRED", "matter_id must be a string")
        matter, _m = require(db, user, matter_id, "view")
        matter_name = matter.name
        client = db.get(Client, matter.client_id)
        client_name = client.name if client else ""
        ctx_items = [
            {"title": c.title, "text": c.text}
            for c in db.scalars(select(CaseContext).where(
                CaseContext.matter_id == matter.id, CaseContext.status == "active")).all()
        ]

    _limit(assistant_chat_limiter, user.id, "assistant chat")

    stream = assistant_service.chat_stream(
        messages=messages,
        model_entry=model_entry,
        mode=mode,
        web_search=web_search,
        matter_name=matter_name,
        client_name=client_name,
        context_items=ctx_items,
        settings=s,
    )
    return StreamingResponse(
        stream,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
