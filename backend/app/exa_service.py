"""Exa neural search integration (admin-configurable key, server-side only).

Used as the primary search engine for the Research / Information desk and the Assistant's
research mode. The base URL is fixed to Exa's public API; upstream errors are sanitized and keys
never leave the server.
"""
from __future__ import annotations

import time
from typing import Any

import httpx
from sqlalchemy.orm import Session

from .config import get_settings
from .services_config import effective_key


class ExaError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def is_configured(db: Session | None = None) -> bool:
    s = get_settings()
    if not s.exa_enabled:
        return False
    if db is not None:
        return bool(effective_key(db, "exa"))
    return bool(s.exa_api_key)


def search(
    query: str,
    *,
    limit: int = 10,
    include_domains: list[str] | None = None,
    db: Session | None = None,
    search_type: str = "auto",
) -> dict[str, Any]:
    q = " ".join((query or "").split())
    if not q:
        raise ExaError("QUERY_REQUIRED", "Search query is required")
    if len(q) > 800:
        q = q[:800]
    s = get_settings()
    key = effective_key(db, "exa") if db is not None else s.exa_api_key
    if not key:
        raise ExaError("NOT_CONFIGURED", "Exa is not configured. Add an Exa API key in Admin → API services.")
    n = max(1, min(int(limit or 10), 20))
    payload: dict[str, Any] = {
        "query": q,
        "numResults": n,
        "type": search_type if search_type in ("auto", "neural", "keyword", "fast") else "auto",
        "contents": {"text": {"maxCharacters": 700}, "highlights": {"numSentences": 2, "highlightsPerUrl": 1}},
    }
    if include_domains:
        clean = [d.strip().lower() for d in include_domains if isinstance(d, str) and d.strip()]
        if clean:
            payload["includeDomains"] = clean[:40]
    started = time.monotonic()
    try:
        with httpx.Client(timeout=18.0, follow_redirects=False) as client:
            res = client.post(
                f"{s.exa_base_url.rstrip('/')}/search",
                headers={
                    "x-api-key": key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "User-Agent": "Samhita-Workspace/1.0",
                },
                json=payload,
            )
    except httpx.TimeoutException as exc:
        raise ExaError("TIMEOUT", "Exa did not answer in time.") from exc
    except httpx.HTTPError as exc:
        raise ExaError("UNREACHABLE", "Exa could not be reached.") from exc
    if res.status_code in (401, 403):
        raise ExaError("AUTH_FAILED", "Exa rejected the configured API key.")
    if res.status_code == 429:
        raise ExaError("RATE_LIMITED", "Exa is rate limiting requests. Try again shortly.")
    if res.status_code >= 400:
        raise ExaError("UPSTREAM_ERROR", f"Exa returned an error (HTTP {res.status_code}).")
    try:
        data = res.json()
    except Exception as exc:
        raise ExaError("BAD_RESPONSE", "Exa returned an unexpected response.") from exc
    raw = data.get("results") if isinstance(data, dict) else None
    results: list[dict[str, Any]] = []
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        title = str(item.get("title") or "").strip()
        if not url or not title:
            continue
        snippet = str(item.get("summary") or "").strip()
        if not snippet:
            highlights = item.get("highlights")
            if isinstance(highlights, list) and highlights:
                snippet = " … ".join(str(h) for h in highlights if h)
        if not snippet:
            snippet = str(item.get("text") or "").strip()[:360]
        results.append({
            "title": title[:220],
            "url": url[:1000],
            "snippet": " ".join(snippet.split())[:520],
            "kind": "organic",
            "source": "Exa",
            "published": item.get("publishedDate"),
            "author": item.get("author"),
            "score": item.get("score"),
        })
        if len(results) >= n:
            break
    return {
        "query": q,
        "engine": "Exa",
        "results": results,
        "count": len(results),
        "elapsed_ms": int((time.monotonic() - started) * 1000),
    }


def test_connection(db: Session | None = None) -> dict[str, Any]:
    try:
        data = search("Supreme Court of India landmark contract law judgment", limit=1, db=db)
        return {"ok": True, "message": f"Exa connected — returned {data['count']} result in {data['elapsed_ms']} ms."}
    except ExaError as exc:
        return {"ok": False, "message": exc.message, "code": exc.code}
