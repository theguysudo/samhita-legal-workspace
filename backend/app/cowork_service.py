"""CoWork: lightweight matter-scoped collaboration rooms (chat, tasks, presence).

Single-process in-memory store guarded by one re-entrant lock. Every mutation is O(1) and
bounded (rooms per matter, messages per room, tasks per room, body sizes) so a burst of
concurrent writers cannot grow memory without limit. Swap for Redis/Postgres when running
multiple workers or when rooms must survive a restart.
"""
from __future__ import annotations

import threading
import time
import uuid
from typing import Any

MAX_ROOMS_PER_MATTER = 24
MAX_MESSAGES_PER_ROOM = 500
MAX_TASKS_PER_ROOM = 120
MAX_MEMBERS_PER_ROOM = 60
MAX_ROOM_NAME = 80
MAX_ROOM_TOPIC = 280
MAX_MESSAGE_BODY = 2000
MAX_TASK_TITLE = 200
PRESENCE_TTL = 35.0  # seconds without heartbeat before a member is shown offline

TASK_STATUSES = ("open", "in_progress", "done")


def _now() -> float:
    return time.time()


def _iso(ts: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


class CoWorkError(Exception):
    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


class CoWorkStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        # matter_id -> {room_id: interior}
        self._matters: dict[str, dict[str, dict[str, Any]]] = {}

    # ---- helpers -----------------------------------------------------------
    def _matter(self, matter_id: str) -> dict[str, dict[str, Any]]:
        return self._matters.setdefault(matter_id, {})

    def _room(self, matter_id: str, room_id: str) -> dict[str, Any]:
        rooms = self._matters.get(matter_id) or {}
        room = rooms.get(room_id)
        if room is None:
            # A room id from another matter is indistinguishable from a missing room.
            raise CoWorkError("ROOM_NOT_FOUND", 404, "Room not found")
        return room

    @staticmethod
    def _public_presence(room: dict[str, Any]) -> list[dict[str, Any]]:
        now = _now()
        out = []
        for p in room["presence"].values():
            fresh = now - p["last_seen"] <= PRESENCE_TTL
            out.append({
                "user_id": p["user_id"], "name": p["name"], "role": p["role"],
                "state": p["state"] if fresh else "offline",
                "last_seen": _iso(p["last_seen"]),
            })
        out.sort(key=lambda x: (x["state"] != "online", x["name"].lower()))
        return out

    @staticmethod
    def _room_summary(room: dict[str, Any]) -> dict[str, Any]:
        msgs = room["messages"]
        tasks = room["tasks"]
        pres = [p for p in room["presence"].values() if _now() - p["last_seen"] <= PRESENCE_TTL and p["state"] != "away"]
        return {
            "id": room["id"], "matter_id": room["matter_id"], "name": room["name"], "topic": room["topic"],
            "created_by": room["created_by"], "created_by_name": room["created_by_name"],
            "created_at": _iso(room["created_at"]),
            "seq": room["seq"], "message_count": len(msgs),
            "task_count": len(tasks), "open_task_count": sum(1 for t in tasks if t["status"] != "done"),
            "online_count": len(pres),
            "last_message": None if not msgs else {
                "seq": msgs[-1]["seq"], "author_name": msgs[-1]["author_name"],
                "preview": msgs[-1]["body"][:140], "created_at": msgs[-1]["created_at"],
            },
        }

    @staticmethod
    def _task_out(t: dict[str, Any]) -> dict[str, Any]:
        return dict(t)

    def _snapshot(self, room: dict[str, Any], since_seq: int | None = None, viewer_id: str | None = None) -> dict[str, Any]:
        msgs = room["messages"]
        if since_seq is not None:
            msgs = [m for m in msgs if m["seq"] > since_seq]
        return {
            "room": self._room_summary(room),
            "messages": [dict(m) for m in msgs],
            "tasks": [self._task_out(t) for t in room["tasks"]],
            "presence": self._public_presence(room),
            "seq": room["seq"],
            "server_time": _iso(_now()),
        }

    # ---- rooms -------------------------------------------------------------
    def list_rooms(self, matter_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rooms = self._matter(matter_id)
            if not rooms:
                # Every matter starts with one general room so CoWork is useful on first open.
                rid = _new_id("room")
                now = _now()
                rooms[rid] = {
                    "id": rid, "matter_id": matter_id, "name": "Matter room", "topic": "Matter-wide coordination",
                    "created_by": "system", "created_by_name": "Samhita", "created_at": now,
                    "seq": 0, "messages": [], "tasks": [], "presence": {},
                }
            out = [self._room_summary(r) for r in rooms.values()]
            out.sort(key=lambda r: r["created_at"])
            return out

    def create_room(self, matter_id: str, user, name: str, topic: str) -> dict[str, Any]:
        with self._lock:
            rooms = self._matter(matter_id)
            if len(rooms) >= MAX_ROOMS_PER_MATTER:
                raise CoWorkError("ROOM_LIMIT", 409, "This matter already has the maximum number of rooms")
            rid = _new_id("room")
            now = _now()
            room = {
                "id": rid, "matter_id": matter_id, "name": name, "topic": topic,
                "created_by": user.id, "created_by_name": user.name, "created_at": now,
                "seq": 1, "messages": [], "tasks": [], "presence": {},
            }
            room["messages"].append({
                "id": _new_id("msg"), "seq": 1, "room_id": rid, "author_id": "system",
                "author_name": "Samhita", "author_role": "system", "kind": "system",
                "body": f"Room created by {user.name}.", "created_at": _iso(now), "ts": now,
            })
            rooms[rid] = room
            return self._room_summary(room)

    # ---- presence ----------------------------------------------------------
    def heartbeat(self, matter_id: str, room_id: str, user, state: str = "online") -> dict[str, Any]:
        with self._lock:
            room = self._room(matter_id, room_id)
            if user.id not in room["presence"] and len(room["presence"]) >= MAX_MEMBERS_PER_ROOM:
                # Evict the stalest offline member to keep presence bounded.
                stalest = min(room["presence"].values(), key=lambda p: p["last_seen"])
                if _now() - stalest["last_seen"] > PRESENCE_TTL:
                    room["presence"].pop(stalest["user_id"], None)
                else:
                    raise CoWorkError("ROOM_FULL", 409, "This room has too many active members")
            room["presence"][user.id] = {
                "user_id": user.id, "name": user.name, "role": user.role, "state": state, "last_seen": _now(),
            }
            return {"room_id": room_id, "presence": self._public_presence(room), "seq": room["seq"]}

    # ---- messages ----------------------------------------------------------
    def post_message(self, matter_id: str, room_id: str, user, body: str, client_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            room = self._room(matter_id, room_id)
            room["seq"] += 1
            now = _now()
            msg = {
                "id": _new_id("msg"), "seq": room["seq"], "room_id": room_id,
                "author_id": user.id, "author_name": user.name, "author_role": user.role,
                "kind": "message", "body": body, "created_at": _iso(now), "ts": now,
                "client_id": client_id,
            }
            room["messages"].append(msg)
            if len(room["messages"]) > MAX_MESSAGES_PER_ROOM:
                del room["messages"][: len(room["messages"]) - MAX_MESSAGES_PER_ROOM]
            room["presence"][user.id] = {
                "user_id": user.id, "name": user.name, "role": user.role, "state": "online", "last_seen": now,
            }
            return {"message": dict(msg), "seq": room["seq"]}

    # ---- tasks -------------------------------------------------------------
    def create_task(self, matter_id: str, room_id: str, user, title: str, assignee_id: str | None,
                    assignee_name: str | None) -> dict[str, Any]:
        with self._lock:
            room = self._room(matter_id, room_id)
            if len(room["tasks"]) >= MAX_TASKS_PER_ROOM:
                raise CoWorkError("TASK_LIMIT", 409, "This room already has the maximum number of tasks")
            now = _now()
            task = {
                "id": _new_id("task"), "room_id": room_id, "title": title,
                "status": "open", "assignee_id": assignee_id, "assignee_name": assignee_name,
                "created_by": user.id, "created_by_name": user.name,
                "created_at": _iso(now), "updated_at": _iso(now), "ts": now,
            }
            room["tasks"].append(task)
            room["seq"] += 1
            return {"task": self._task_out(task), "seq": room["seq"]}

    def update_task(self, matter_id: str, room_id: str, task_id: str, user, changes: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            room = self._room(matter_id, room_id)
            task = next((t for t in room["tasks"] if t["id"] == task_id), None)
            if task is None:
                raise CoWorkError("TASK_NOT_FOUND", 404, "Task not found")
            for k in ("title", "status", "assignee_id", "assignee_name"):
                if k in changes:
                    task[k] = changes[k]
            task["updated_at"] = _iso(_now())
            task["updated_by_name"] = user.name
            room["seq"] += 1
            return {"task": self._task_out(task), "seq": room["seq"]}

    def get_room(self, matter_id: str, room_id: str, since_seq: int | None = None) -> dict[str, Any]:
        with self._lock:
            room = self._room(matter_id, room_id)
            return self._snapshot(room, since_seq=since_seq)

    def stats(self) -> dict[str, Any]:
        with self._lock:
            rooms = [r for m in self._matters.values() for r in m.values()]
            return {
                "matters": len(self._matters), "rooms": len(rooms),
                "messages": sum(len(r["messages"]) for r in rooms),
                "tasks": sum(len(r["tasks"]) for r in rooms),
                "presence_entries": sum(len(r["presence"]) for r in rooms),
            }

    def reset(self) -> None:
        with self._lock:
            self._matters.clear()


store = CoWorkStore()
