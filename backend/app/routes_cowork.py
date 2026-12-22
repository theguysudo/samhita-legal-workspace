"""CoWork API: matter-scoped collaboration rooms, chat, shared tasks and presence.

All endpoints require an authenticated user whose matter role grants the needed capability:
- read / heartbeat           -> view
- post message / create room -> comment
- create / update task       -> comment
Writes are rate-limited per user. Every room lookup is scoped to the matter id from the path,
so a room id from another matter is a 404 (no cross-matter leakage).
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from . import cowork_service
from .cowork_service import CoWorkError, store
from .db import get_db
from .deps import bad_request, get_current_user, log, require
from .rate_limit import cowork_write_limiter
from .realtime import hub

router = APIRouter(prefix="/api/matters/{matter_id}/cowork")


def _raise(exc: CoWorkError):
    raise HTTPException(status_code=exc.status, detail={"code": exc.code, "message": exc.message})


def _write_limit(user):
    retry = cowork_write_limiter.retry_after(user.id)
    if retry:
        raise HTTPException(status_code=429, detail={"code": "RATE_LIMITED",
                            "message": f"Too many CoWork updates. Try again in {retry} seconds.", "retry_after": retry})
    cowork_write_limiter.hit(user.id)


def _clean_text(value, field: str, max_len: int, *, required: bool = True) -> str:
    if value is None:
        if required:
            raise bad_request("INVALID_INPUT", f"{field} is required")
        return ""
    if not isinstance(value, str):
        raise bad_request("INVALID_INPUT", f"{field} must be a string")
    text = " ".join(value.replace("\x00", "").split()) if field in ("name", "topic", "title") else value.replace("\x00", "").strip()
    if required and not text:
        raise bad_request("INVALID_INPUT", f"{field} is required")
    if len(text) > max_len:
        raise bad_request("INVALID_INPUT", f"{field} must be at most {max_len} characters")
    return text


@router.get("/rooms")
def list_rooms(matter_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "view")
    return {"matter_id": matter.id, "rooms": store.list_rooms(matter.id), "stats": store.stats()}


@router.post("/rooms")
async def create_room(matter_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "comment")
    _write_limit(user)
    name = _clean_text(body.get("name"), "name", cowork_service.MAX_ROOM_NAME)
    topic = _clean_text(body.get("topic"), "topic", cowork_service.MAX_ROOM_TOPIC, required=False)
    try:
        room = store.create_room(matter.id, user, name, topic)
    except CoWorkError as exc:
        _raise(exc)
    log(db, matter.id, user.id, "cowork.room_created", "cowork_room", room["id"], {"room_id": room["id"]})
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "cowork_update", "event": "room_created", "room": room})
    return room


@router.get("/rooms/{room_id}")
def get_room(room_id: str, matter_id: str, since_seq: int | None = None, user=Depends(get_current_user),
             db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "view")
    if since_seq is not None and since_seq < 0:
        raise bad_request("INVALID_SEQ", "since_seq must be >= 0")
    try:
        return store.get_room(matter.id, room_id, since_seq=since_seq)
    except CoWorkError as exc:
        _raise(exc)


@router.post("/rooms/{room_id}/messages")
async def post_message(room_id: str, matter_id: str, body: dict, user=Depends(get_current_user),
                       db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "comment")
    _write_limit(user)
    text = _clean_text(body.get("body"), "body", cowork_service.MAX_MESSAGE_BODY)
    client_id = body.get("client_id")
    if client_id is not None and (not isinstance(client_id, str) or len(client_id) > 64):
        raise bad_request("INVALID_INPUT", "client_id must be a short string")
    try:
        out = store.post_message(matter.id, room_id, user, text, client_id=client_id)
    except CoWorkError as exc:
        _raise(exc)
    msg = out["message"]
    log(db, matter.id, user.id, "cowork.message", "cowork_room", room_id, {"room_id": room_id, "message_id": msg["id"]})
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "cowork_update", "event": "message", "room_id": room_id,
                                           "message": msg})
    return out


@router.post("/rooms/{room_id}/presence")
def presence(room_id: str, matter_id: str, body: dict | None = None, user=Depends(get_current_user),
             db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "view")
    state = (body or {}).get("state", "online")
    if state not in ("online", "away"):
        raise bad_request("INVALID_STATE", "state must be online or away")
    try:
        return store.heartbeat(matter.id, room_id, user, state=state)
    except CoWorkError as exc:
        _raise(exc)


@router.post("/rooms/{room_id}/tasks")
async def create_task(room_id: str, matter_id: str, body: dict, user=Depends(get_current_user),
                      db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "comment")
    _write_limit(user)
    title = _clean_text(body.get("title"), "title", cowork_service.MAX_TASK_TITLE)
    assignee_id = body.get("assignee_id")
    assignee_name = body.get("assignee_name")
    if assignee_id is not None and (not isinstance(assignee_id, str) or len(assignee_id) > 80):
        raise bad_request("INVALID_INPUT", "assignee_id must be a short string")
    if assignee_name is not None and (not isinstance(assignee_name, str) or len(assignee_name) > 80):
        raise bad_request("INVALID_INPUT", "assignee_name must be a short string")
    try:
        out = store.create_task(matter.id, room_id, user, title, assignee_id, assignee_name)
    except CoWorkError as exc:
        _raise(exc)
    log(db, matter.id, user.id, "cowork.task_created", "cowork_task", out["task"]["id"],
        {"room_id": room_id, "task_id": out["task"]["id"]})
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "cowork_update", "event": "task", "room_id": room_id,
                                           "task": out["task"]})
    return out


@router.patch("/rooms/{room_id}/tasks/{task_id}")
async def update_task(room_id: str, task_id: str, matter_id: str, body: dict, user=Depends(get_current_user),
                      db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "comment")
    _write_limit(user)
    changes: dict = {}
    if "title" in body:
        changes["title"] = _clean_text(body.get("title"), "title", cowork_service.MAX_TASK_TITLE)
    if "status" in body:
        if body["status"] not in cowork_service.TASK_STATUSES:
            raise bad_request("INVALID_STATUS", "status must be open, in_progress or done")
        changes["status"] = body["status"]
    if "assignee_id" in body:
        aid = body["assignee_id"]
        if aid is not None and (not isinstance(aid, str) or len(aid) > 80):
            raise bad_request("INVALID_INPUT", "assignee_id must be a short string")
        changes["assignee_id"] = aid
        an = body.get("assignee_name")
        changes["assignee_name"] = an if isinstance(an, str) and len(an) <= 80 else None
    if not changes:
        raise bad_request("INVALID_INPUT", "No supported fields to update")
    try:
        out = store.update_task(matter.id, room_id, task_id, user, changes)
    except CoWorkError as exc:
        _raise(exc)
    log(db, matter.id, user.id, "cowork.task_updated", "cowork_task", task_id,
        {"room_id": room_id, "task_id": task_id})
    db.commit()
    await hub.broadcast_matter(matter.id, {"type": "cowork_update", "event": "task", "room_id": room_id,
                                           "task": out["task"]})
    return out
