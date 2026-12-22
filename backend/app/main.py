"""FastAPI app: routes from all task modules, WebSocket realtime endpoint, safe error responses."""
import logging
import uuid

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import routes_admin, routes_agent, routes_ai, routes_assistant, routes_cowork, routes_documents, routes_merge, routes_research, routes_workspace, routes_writing
from .config import get_settings
from .db import SessionLocal, init_db
from .deps import has_cap, ws_user
from .models import Branch, Document, Matter, Revision, User
from .realtime import Conn, hub

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
# uvicorn's default access log includes the query string; WS clients pass ?token= there, so silence it.
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
log = logging.getLogger("vaidh")

# Operational logs carry only request id, method, path (ids), status and latency — never bodies, text or tokens.
app = FastAPI(title="Samhita — Vaidh Workspace backend", version="1.0.0")
settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Revision-Id", "X-Content-SHA256", "Content-Disposition"],
)


@app.on_event("startup")
def _startup():
    init_db()
    db = SessionLocal()
    try:
        from .services_config import refresh_runtime
        refresh_runtime(db)
    finally:
        db.close()


@app.middleware("http")
async def access_log(request: Request, call_next):
    rid = uuid.uuid4().hex[:8]
    response = await call_next(request)
    response.headers["X-Request-Id"] = rid
    # Baseline hardening headers; endpoints may tighten Cache-Control/CSP for downloads.
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    # Path only (IDs live in the path); query strings and bodies are never logged.
    log.info("req=%s %s %s -> %s", rid, request.method, request.url.path, response.status_code)
    if response.status_code in (401, 403, 404):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


def _detail(code: str, message: str, extra: dict | None = None) -> dict:
    return {"error": {"code": code, "message": message, **(extra or {})}}


@app.exception_handler(StarletteHTTPException)
async def http_exc(_request: Request, exc: StarletteHTTPException):
    d = exc.detail
    if isinstance(d, dict) and "code" in d:
        d = dict(d)
        code = d.pop("code")
        message = d.pop("message", "")
        return JSONResponse(status_code=exc.status_code, content=_detail(code, message, d),
                            headers={"Cache-Control": "no-store"})
    if exc.status_code == 404:
        return JSONResponse(status_code=404, content=_detail("NOT_FOUND", "Resource not found"))
    if exc.status_code == 405:
        return JSONResponse(status_code=405, content=_detail("METHOD_NOT_ALLOWED", "Method not allowed"))
    return JSONResponse(status_code=exc.status_code, content=_detail("ERROR", str(d) if isinstance(d, str) else "Request failed"))


@app.exception_handler(RequestValidationError)
async def validation_exc(_request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content=_detail("VALIDATION_ERROR", "Invalid request"))


@app.exception_handler(Exception)
async def unhandled_exc(request: Request, exc: Exception):  # pragma: no cover - safety net
    log.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content=_detail("INTERNAL_ERROR", "Something went wrong"))


app.include_router(routes_workspace.router)
app.include_router(routes_documents.router)
app.include_router(routes_merge.router)
app.include_router(routes_ai.router)
app.include_router(routes_cowork.router)
app.include_router(routes_research.router)
app.include_router(routes_assistant.router)
app.include_router(routes_writing.router)
app.include_router(routes_admin.router)
app.include_router(routes_admin.public_router)
app.include_router(routes_agent.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


# ---- WebSocket realtime ---------------------------------------------------------

@app.websocket("/ws/branches/{branch_id}")
async def ws_branch(ws: WebSocket, branch_id: str):
    """Realtime channel for one document branch. Access is checked on connect and on every message.

    Client -> server messages:
      {type:"sync_state", state:"saving"|"saved"|"offline"|"online"}
      {type:"ping"}
    Server -> client messages: presence, sync_state, revision_saved, comment_*, edit_conflict (conflict_created),
      access_revoked, role_changed, error, pong.
    """
    await ws.accept()
    db = SessionLocal()
    conn = None
    try:
        user = ws_user(db, ws)
        if user is None:
            await ws.send_json({"type": "error", "code": "UNAUTHENTICATED", "message": "Login required"})
            await ws.close(code=4401)
            return
        b = db.get(Branch, branch_id)
        if b is None:
            await ws.send_json({"type": "error", "code": "NOT_FOUND", "message": "Resource not found"})
            await ws.close(code=4404)
            return
        doc = db.get(Document, b.document_id)
        # Firm + matter membership + view capability, re-read from DB on (re)connect.
        from .deps import access
        try:
            matter, m = access(db, user, doc.matter_id) if doc else (None, None)
        except Exception:
            matter, m = None, None
        if matter is None or not has_cap(m, "view"):
            # Same generic answer whether the branch does not exist or belongs to another firm/case.
            await ws.send_json({"type": "error", "code": "NOT_FOUND", "message": "Resource not found"})
            await ws.close(code=4404)
            return
        conn = Conn(ws=ws, user_id=user.id, name=user.name, branch_id=branch_id, matter_id=matter.id)
        # hello first (with the room as it was), then join and announce the updated presence to everyone.
        existing = [p for p in hub.presence(branch_id) if p["user_id"] != user.id]
        await ws.send_json({"type": "hello", "branch_id": branch_id, "matter_id": matter.id,
                            "user_id": user.id, "name": user.name, "role": m.role,
                            "can": {"edit": has_cap(m, "edit"), "comment": has_cap(m, "comment")},
                            "presence": existing + [{"user_id": user.id, "name": user.name, "state": "online",
                                                     "connected_at": conn.connected_at}],
                            "head_revision_id": b.head_revision_id})
        await hub.join(conn)
        while True:
            try:
                msg = await ws.receive_json()
            except WebSocketDisconnect:
                raise
            except Exception:
                # Malformed JSON/oversize frame: generic error, close uncleanly (never leak parser details).
                try:
                    await ws.send_json({"type": "error", "code": "INVALID_MESSAGE", "message": "Invalid message"})
                    await ws.close(code=4400)
                except Exception:
                    pass
                return
            mtype = msg.get("type") if isinstance(msg, dict) else None
            # Re-check authentication, token revocation, active flag and membership on every inbound message.
            db.expire_all()
            b2 = db.get(Branch, branch_id)
            cur_user = db.get(User, user.id)
            token_ok = False
            try:
                from .deps import _user_from_token
                token_ok = _user_from_token(db, ws.state.token) is not None
            except Exception:
                token_ok = False
            try:
                from .deps import access as _access
                _, m2 = _access(db, cur_user, matter.id) if cur_user is not None else (None, None)
            except Exception:
                m2 = None
            if not token_ok or m2 is None or not has_cap(m2, "view"):
                await ws.send_json({"type": "access_revoked", "reason": "membership_removed"})
                await ws.close(code=4403)
                return
            if b2 is None or b2.document_id != doc.id:
                await ws.send_json({"type": "access_revoked", "reason": "branch_removed"})
                await ws.close(code=4404)
                return
            if mtype == "sync_state":
                state = msg.get("state")
                if state in ("saving", "saved", "offline", "online"):
                    conn.state = state
                    await hub.broadcast_presence(branch_id)
                    await ws.send_json({"type": "sync_state", "state": state})
            elif mtype == "ping":
                await ws.send_json({"type": "pong", "head_revision_id": b2.head_revision_id if b2 else None,
                                    "access": {"role": m2.role, "can": {"edit": has_cap(m2, "edit")}}})
            else:
                await ws.send_json({"type": "error", "code": "UNKNOWN_MESSAGE", "message": "Unsupported message type"})
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("websocket error")
        try:
            await ws.close(code=1011)
        except Exception:
            pass
    finally:
        if conn is not None:
            try:
                await hub.leave(conn)
            except Exception:
                pass
        db.close()
