"""Writing analysis routes for Samhita Docs.

POST /api/writing/check  — analyse document plain text with a lightweight configured LLM
                           (Groq by default, NVIDIA NIM fallback) and return anchored suggestions.
                           On any upstream problem the response is sanitized and the client
                           falls back to its local rule engine.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from . import ai_providers
from .deps import bad_request, get_current_user
from .rate_limit import writing_check_limiter

router = APIRouter(prefix="/api/writing")

MAX_REQUEST_CHARS = 50_000


@router.post("/check")
def writing_check(body: dict, user=Depends(get_current_user)):
    """Body: {text: string}. Requires a signed-in firm account (JWT)."""
    retry = writing_check_limiter.retry_after(user.id)
    if retry:
        raise HTTPException(status_code=429, detail={
            "code": "RATE_LIMITED",
            "message": f"Too many writing checks. Try again in {retry} seconds.",
            "retry_after": retry,
        })
    raw_text = body.get("text")
    if not isinstance(raw_text, str):
        raise bad_request("INVALID_INPUT", "text must be a string")
    if not raw_text.strip():
        raise bad_request("TEXT_REQUIRED", "There is no document text to check yet.")
    if len(raw_text) > MAX_REQUEST_CHARS:
        raise bad_request("TEXT_TOO_LONG", "The document is too long to check in one pass.")
    writing_check_limiter.hit(user.id)

    result = ai_providers.writing_check(raw_text)
    result["profile"] = ["Correctness", "Clarity", "Engagement", "Delivery"]
    return result
