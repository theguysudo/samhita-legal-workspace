"""Research routes: DuckDuckGo live search + autonomous scraper jobs.

GET /api/research/search is public (archive landing search) and IP-rate-limited.
Scraper jobs require authentication and only expose a user's own jobs.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from . import exa_service, research_service
from .db import get_db
from .deps import bad_request, get_current_user
from .rate_limit import research_public_limiter, research_scraper_limiter
from .research_service import ResearchError, store

router = APIRouter(prefix="/api/research")


def _raise(exc: ResearchError):
    raise HTTPException(status_code=exc.status, detail={"code": exc.code, "message": exc.message})


def _limit(limiter, key: str, what: str) -> None:
    retry = limiter.retry_after(key)
    if retry:
        raise HTTPException(status_code=429, detail={"code": "RATE_LIMITED",
                            "message": f"Too many {what} requests. Try again in {retry} seconds.", "retry_after": retry})
    limiter.hit(key)


@router.get("/search")
def research_search(q: str = "", scope: str = "web", limit: int = 10, engine: str = "auto",
                    request: Request = None, db: Session = Depends(get_db)):
    if not q.strip():
        raise bad_request("QUERY_REQUIRED", "Search query is required")
    if len(q.strip()) > 200:
        raise bad_request("QUERY_TOO_LONG", "Search query must be at most 200 characters")
    ip = (request.client.host if request and request.client else "unknown") or "unknown"
    _limit(research_public_limiter, f"ip|{ip}", "research search")
    engine = (engine or "auto").strip().lower()
    if engine not in ("auto", "exa", "ddg"):
        engine = "auto"
    notice: str | None = None
    if engine != "ddg" and exa_service.is_configured(db):
        try:
            data = exa_service.search(q, limit=limit, db=db)
            data["scope"] = scope
            data["notice"] = None
            data["library_collections"] = research_service.library_collections(q)
            return data
        except exa_service.ExaError as exc:
            if engine == "exa":
                raise HTTPException(status_code=502, detail={"code": exc.code, "message": exc.message})
            notice = f"Exa unavailable ({exc.message}); using DuckDuckGo fallback."
    elif engine == "exa":
        raise HTTPException(status_code=400, detail={
            "code": "EXA_NOT_CONFIGURED",
            "message": "Exa is not configured. Add an Exa API key in Admin → API services.",
        })
    try:
        result = research_service.ddg_search(q, scope=scope, limit=limit)
    except ResearchError as exc:
        _raise(exc)
    if notice:
        result["notice"] = f"{notice} {result.get('notice') or ''}".strip()
    return result


@router.get("/sources")
def research_sources(db: Session = Depends(get_db)):
    """Public catalogue of real legal databases (70% Indian / 30% international) + active engine."""
    exa = exa_service.is_configured(db)
    return {"sources": research_service.LEGAL_LIBRARIES,
            "indian_count": len([x for x in research_service.LEGAL_LIBRARIES if x["region"] == "India"]),
            "international_count": len([x for x in research_service.LEGAL_LIBRARIES if x["region"] != "India"]),
            "engine": "Exa" if exa else "DuckDuckGo",
            "exa_configured": exa}


@router.post("/scraper/jobs")
def create_scraper_job(body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    _limit(research_scraper_limiter, user.id, "research scraper")
    topic = body.get("topic") or ""
    urls = body.get("urls") or []
    if not isinstance(topic, str):
        raise bad_request("INVALID_INPUT", "topic must be a string")
    if isinstance(urls, str):
        urls = [u.strip() for u in urls.splitlines() if u.strip()]
    if not isinstance(urls, list) or not all(isinstance(u, str) for u in urls):
        raise bad_request("INVALID_INPUT", "urls must be a list of strings or newline-separated text")
    try:
        job = store.create_job(user.id, topic=topic, urls=urls, depth=body.get("depth", 1), max_pages=body.get("max_pages", 4))
    except ResearchError as exc:
        _raise(exc)
    research_service.start_job(job["id"])
    return job


@router.get("/scraper/jobs")
def list_scraper_jobs(user=Depends(get_current_user)):
    return {"jobs": store.list_jobs(user.id), "stats": store.stats()}


@router.get("/scraper/jobs/{job_id}")
def get_scraper_job(job_id: str, user=Depends(get_current_user)):
    try:
        return store.get(job_id, user_id=user.id)
    except ResearchError as exc:
        _raise(exc)


@router.post("/scraper/jobs/{job_id}/cancel")
def cancel_scraper_job(job_id: str, user=Depends(get_current_user)):
    try:
        return store.cancel(job_id, user.id)
    except ResearchError as exc:
        _raise(exc)


@router.get("/index")
def search_scraped_index(q: str = "", user=Depends(get_current_user)):
    if not q.strip():
        return {"query": q, "results": []}
    if len(q) > 200:
        raise bad_request("QUERY_TOO_LONG", "Search query must be at most 200 characters")
    return {"query": q, "results": store.search_index(user.id, q)}
