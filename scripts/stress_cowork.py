"""Stress test CoWork + AI assist endpoints against a running backend.

Usage: .venv/bin/python ../scripts/stress_cowork.py [base_url]
Exercises concurrent logins, room creation, chat messages, presence heartbeats, shared tasks,
snapshot reads and demo AI-assist calls from several firm members, then checks access control.
"""
from __future__ import annotations

import asyncio
import statistics
import sys
import time

import httpx

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
PASSWORD = "samhita-demo"
MATTER = "A-ACQ-001"
USERS = ["maya@mehtarao.example", "arjun@mehtarao.example", "nisha@mehtarao.example", "kabir@reviewer.example"]
N_CLIENTS = 12
MSGS_PER_CLIENT = 30


async def main() -> None:
    lat: dict[str, list[float]] = {"login": [], "room": [], "message": [], "presence": [], "task": [], "snapshot": [], "assist": []}
    codes: dict[str, int] = {}
    errors: list[str] = []
    async with httpx.AsyncClient(base_url=BASE, timeout=45.0, limits=httpx.Limits(max_connections=60)) as client:
        async def post(path: str, tag: str, token: str | None = None, **kw):
            h = {"Authorization": f"Bearer {token}"} if token else {}
            t0 = time.perf_counter()
            try:
                r = await client.post(path, headers=h, **kw)
                lat[tag].append((time.perf_counter() - t0) * 1000)
                codes[f"{tag}:{r.status_code}"] = codes.get(f"{tag}:{r.status_code}", 0) + 1
                if r.status_code >= 400:
                    errors.append(f"{tag} {r.status_code} {r.text[:120]}")
                return r
            except Exception as e:  # noqa: BLE001
                errors.append(f"{tag} EXC {e}")
                return None

        async def get(path: str, tag: str, token: str | None = None):
            h = {"Authorization": f"Bearer {token}"} if token else {}
            t0 = time.perf_counter()
            try:
                r = await client.get(path, headers=h)
                lat[tag].append((time.perf_counter() - t0) * 1000)
                codes[f"{tag}:{r.status_code}"] = codes.get(f"{tag}:{r.status_code}", 0) + 1
                if r.status_code >= 400:
                    errors.append(f"{tag} {r.status_code} {r.text[:120]}")
                return r
            except Exception as e:  # noqa: BLE001
                errors.append(f"{tag} EXC {e}")
                return None

        # 1. log in everyone first (sequential to avoid login limiter ambiguity)
        tokens: list[str] = []
        for email in USERS:
            r = await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
            if r.status_code != 200:
                print("login failed", email, r.status_code, r.text[:200]); sys.exit(1)
            tokens.append(r.json()["access_token"])

        base = f"/api/matters/{MATTER}/cowork"
        rooms = (await client.get(f"{base}/rooms", headers={"Authorization": f"Bearer {tokens[0]}"})).json()["rooms"]
        default_room = rooms[0]["id"]
        # one extra room per stress run
        rr = await post(f"{base}/rooms", "room", tokens[0], json={"name": f"Stress room {int(time.time())}", "topic": "load test"})
        main_room = rr.json()["id"] if rr is not None and rr.status_code == 200 else default_room

        t_start = time.perf_counter()

        async def worker(i: int) -> list[int]:
            tok = tokens[i % len(tokens)]
            seqs: list[int] = []
            for j in range(MSGS_PER_CLIENT):
                r = await post(f"{base}/rooms/{main_room}/messages", "message", tok, json={"body": f"stress client {i} msg {j}", "client_id": f"c{i}-{j}"})
                if r is not None and r.status_code == 200:
                    seqs.append(r.json()["seq"])
                if j % 5 == 0:
                    await post(f"{base}/rooms/{main_room}/presence", "presence", tok, json={"state": "online"})
                if j == 0 or j == MSGS_PER_CLIENT - 1:
                    await get(f"{base}/rooms/{main_room}", "snapshot", tok)
            for k in range(3):
                rt = await post(f"{base}/rooms/{main_room}/tasks", "task", tok, json={"title": f"stress task {i}-{k}"})
                if rt is not None and rt.status_code == 200:
                    tid = rt.json()["task"]["id"]
                    rp = await client.patch(f"{base}/rooms/{main_room}/tasks/{tid}", headers={"Authorization": f"Bearer {tok}"}, json={"status": "done"})
                    codes[f"taskpatch:{rp.status_code}"] = codes.get(f"taskpatch:{rp.status_code}", 0) + 1
            # a few AI assist calls spread across workers (stays below per-user limiter)
            if i % 3 == 0:
                await post("/api/ai/assist", "assist", tok, json={"matter_id": MATTER, "provider": "demo", "messages": [{"role": "user", "content": f"Summarise status for worker {i}"}]})
            return seqs

        results = await asyncio.gather(*[worker(i) for i in range(N_CLIENTS)])
        elapsed = time.perf_counter() - t_start
        all_seqs = [s for r in results for s in r]
        total_ok_msgs = len(all_seqs)

        # final snapshot consistency
        snap = (await client.get(f"{base}/rooms/{main_room}", headers={"Authorization": f"Bearer {tokens[0]}"})).json()
        stored = {m["seq"] for m in snap["messages"]}

        # 2. access-control probes
        leena = (await client.post("/api/auth/login", json={"email": "leena@iyermenon.example", "password": PASSWORD})).json()["access_token"]
        ac = {}
        ac["unauth_rooms"] = (await client.get(f"{base}/rooms")).status_code
        ac["outsider_rooms"] = (await client.get(f"{base}/rooms", headers={"Authorization": f"Bearer {leena}"})).status_code
        ac["outsider_post"] = (await client.post(f"{base}/rooms/{main_room}/messages", headers={"Authorization": f"Bearer {leena}"}, json={"body": "x"})).status_code
        ac["bad_matter_room"] = (await client.get(f"{base}/rooms/room_doesnotexist", headers={"Authorization": f"Bearer {tokens[0]}"})).status_code
        ac["empty_message"] = (await client.post(f"{base}/rooms/{main_room}/messages", headers={"Authorization": f"Bearer {tokens[0]}"}, json={"body": "   "})).status_code
        ac["huge_message"] = (await client.post(f"{base}/rooms/{main_room}/messages", headers={"Authorization": f"Bearer {tokens[0]}"}, json={"body": "a" * 5000})).status_code
        ac["bad_provider"] = (await client.post("/api/ai/assist", headers={"Authorization": f"Bearer {tokens[0]}"}, json={"matter_id": MATTER, "provider": "evil", "messages": [{"role": "user", "content": "hi"}]})).status_code

        # 3. provider status
        prov = (await client.get("/api/ai/providers", headers={"Authorization": f"Bearer {tokens[0]}"})).json()

    def pct(vals: list[float], p: float) -> float:
        if not vals: return 0.0
        s = sorted(vals); k = min(len(s) - 1, int(round((p / 100) * (len(s) - 1))))
        return s[k]

    print("=== CoWork + AI stress results ===")
    print(f"clients={N_CLIENTS} msgs/client={MSGS_PER_CLIENT} elapsed={elapsed:.2f}s")
    print(f"messages ok={total_ok_msgs} throughput={total_ok_msgs / elapsed:.1f} msg/s unique_seqs={len(set(all_seqs))}")
    print(f"final snapshot messages={len(snap['messages'])} tasks={len(snap['tasks'])} room_seq={snap['seq']}")
    print("latency ms:")
    for k, v in lat.items():
        if v:
            print(f"  {k:9s} n={len(v):4d} avg={statistics.mean(v):6.1f} p50={pct(v,50):6.1f} p95={pct(v,95):6.1f} p99={pct(v,99):6.1f} max={max(v):6.1f}")
    print("status codes:", dict(sorted(codes.items())))
    print("errors:", len(errors))
    for e in errors[:8]: print("  ", e)
    print("access checks:", ac)
    print("providers:", [(p["id"], "configured" if p["configured"] else "no-key", "allowed" if p["allowed"] else "disabled") for p in prov["providers"]], "default:", prov["default"])
    ok = (not errors and total_ok_msgs == N_CLIENTS * MSGS_PER_CLIENT and len(set(all_seqs)) == total_ok_msgs
          and ac["unauth_rooms"] == 401 and ac["outsider_rooms"] == 404 and ac["outsider_post"] == 404
          and ac["bad_matter_room"] == 404 and ac["empty_message"] == 400 and ac["huge_message"] == 400 and ac["bad_provider"] == 400)
    print("RESULT:", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    asyncio.run(main())
