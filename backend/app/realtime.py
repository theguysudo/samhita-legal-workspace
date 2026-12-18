"""In-process WebSocket rooms keyed by branch id. Presence, edit broadcasts and revocation.

ponytail: single-process hub (uvicorn workers=1). Swap for Redis pub/sub if multiple workers are needed.
"""
import asyncio
import time
from dataclasses import dataclass, field

from fastapi import WebSocket


@dataclass
class Conn:
    ws: WebSocket
    user_id: str
    name: str
    branch_id: str
    matter_id: str
    state: str = "online"  # online | saving | saved | offline
    connected_at: float = field(default_factory=time.time)


class Hub:
    def __init__(self) -> None:
        self.rooms: dict[str, list[Conn]] = {}
        self.lock = asyncio.Lock()

    async def join(self, conn: Conn) -> None:
        async with self.lock:
            self.rooms.setdefault(conn.branch_id, []).append(conn)
        await self.broadcast_presence(conn.branch_id)

    async def leave(self, conn: Conn) -> None:
        async with self.lock:
            room = self.rooms.get(conn.branch_id, [])
            if conn in room:
                room.remove(conn)
            if not room:
                self.rooms.pop(conn.branch_id, None)
        await self.broadcast_presence(conn.branch_id)

    def presence(self, branch_id: str) -> list[dict]:
        return [
            {"user_id": c.user_id, "name": c.name, "state": c.state, "connected_at": c.connected_at}
            for c in self.rooms.get(branch_id, [])
        ]

    async def _send(self, conn: Conn, payload: dict) -> None:
        try:
            await conn.ws.send_json(payload)
        except Exception:
            pass

    async def broadcast(self, branch_id: str, payload: dict) -> None:
        for c in list(self.rooms.get(branch_id, [])):
            await self._send(c, payload)

    async def broadcast_presence(self, branch_id: str) -> None:
        await self.broadcast(branch_id, {"type": "presence", "branch_id": branch_id,
                                         "users": self.presence(branch_id)})

    async def broadcast_matter(self, matter_id: str, payload: dict) -> None:
        seen = set()
        for branch_id, conns in list(self.rooms.items()):
            for c in list(conns):
                if c.matter_id == matter_id and (branch_id, c.user_id, id(c)) not in seen:
                    seen.add((branch_id, c.user_id, id(c)))
                    await self._send(c, payload)

    async def revoke(self, matter_id: str, user_id: str | None = None, role_changed: bool = False,
                     reason: str | None = None) -> None:
        """Notify and close sockets for a removed member (or all members on role change)."""
        payload = {"type": "access_revoked" if not role_changed else "role_changed",
                   "reason": reason or ("membership_removed" if not role_changed else "role_changed")}
        async with self.lock:
            for branch_id, conns in list(self.rooms.items()):
                for c in list(conns):
                    if c.matter_id != matter_id:
                        continue
                    if user_id is not None and c.user_id != user_id:
                        continue
                    await self._send(c, payload)
                    try:
                        await c.ws.close(code=4403)
                    except Exception:
                        pass
                    if c in self.rooms.get(branch_id, []):
                        self.rooms[branch_id].remove(c)
                if branch_id in self.rooms and not self.rooms[branch_id]:
                    self.rooms.pop(branch_id, None)
        for branch_id in list(self.rooms):
            await self.broadcast_presence(branch_id)

    async def revoke_tokens(self, user_id: str, reason: str = "session_revoked") -> None:
        """Close every socket authenticated with a revoked user's token (password change/logout)."""
        targets = []
        async with self.lock:
            for branch_id, conns in list(self.rooms.items()):
                for c in list(conns):
                    if c.user_id != user_id:
                        continue
                    await self._send(c, {"type": "access_revoked", "reason": reason})
                    try:
                        await c.ws.close(code=4403)
                    except Exception:
                        pass
                    if c in self.rooms.get(branch_id, []):
                        self.rooms[branch_id].remove(c)
                if branch_id in self.rooms and not self.rooms[branch_id]:
                    self.rooms.pop(branch_id, None)
        for branch_id in list(self.rooms):
            await self.broadcast_presence(branch_id)


hub = Hub()
