"""Tests for AI provider catalog/assist (NVIDIA, Groq, demo fallback) and CoWork collaboration API."""
from concurrent.futures import ThreadPoolExecutor

import pytest

from app import ai_providers
from app.cowork_service import CoWorkStore
from conftest import login

SAHYADRI = "A-ACQ-001"


# ---- AI providers -----------------------------------------------------------

def test_provider_catalog_lists_nvidia_groq_and_demo(client, fresh):
    arjun = login(client, "arjun")
    r = client.get("/api/ai/providers", headers=arjun)
    assert r.status_code == 200
    data = r.json()
    ids = [p["id"] for p in data["providers"]]
    assert ids == ["demo", "nvidia", "groq"]
    by_id = {p["id"]: p for p in data["providers"]}
    assert by_id["demo"]["configured"] is True
    assert by_id["nvidia"]["model"] and by_id["nvidia"]["base_url"].endswith("/v1")
    assert by_id["groq"]["model"] and by_id["groq"]["base_url"].endswith("/v1")
    # no key material is ever exposed
    assert all("api_key" not in k for p in data["providers"] for k in p)
    assert client.get("/api/ai/providers").status_code == 401


def test_assist_demo_and_fallback_for_unconfigured_provider(client, fresh, monkeypatch):
    monkeypatch.setattr(ai_providers, "is_configured", lambda provider, s=None: provider == "demo")
    arjun = login(client, "arjun")
    body = {"matter_id": SAHYADRI, "provider": "demo", "messages": [{"role": "user", "content": "What are the open risks?"}]}
    r = client.post("/api/ai/assist", json=body, headers=arjun)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["provider"] == "demo" and data["fallback"] is False and data["reply"]

    body2 = dict(body, provider="nvidia")
    r2 = client.post("/api/ai/assist", json=body2, headers=arjun)
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["provider"] == "demo" and d2["requested_provider"] == "nvidia" and d2["fallback"] is True
    assert "not configured" in d2["notice"].lower()

    # invalid provider / bad messages
    assert client.post("/api/ai/assist", json=dict(body, provider="evil"), headers=arjun).status_code == 400
    assert client.post("/api/ai/assist", json=dict(body, messages=[]), headers=arjun).status_code == 400
    assert client.post("/api/ai/assist", json=dict(body, messages=[{"role": "system", "content": "x"}]), headers=arjun).status_code == 400


def test_assist_access_control_and_selection(client, fresh):
    arjun = login(client, "arjun")
    leena = login(client, "leena")
    kabir = login(client, "kabir")
    body = {"matter_id": SAHYADRI, "provider": "demo",
            "messages": [{"role": "user", "content": "Tighten this clause"}],
            "selection": "The Seller shall indemnify the Buyer for all losses."}
    assert client.post("/api/ai/assist", json=body).status_code == 401
    assert client.post("/api/ai/assist", json=body, headers=leena).status_code == 404
    assert client.post("/api/ai/assist", json=body, headers=kabir).status_code == 200
    r = client.post("/api/ai/assist", json=body, headers=arjun)
    assert r.status_code == 200
    assert "selected clause" in r.json()["reply"].lower()


def test_assist_rejects_disallowed_provider(client, fresh, monkeypatch):
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "ai_allowed_services", ["demo"])
    arjun = login(client, "arjun")
    r = client.post("/api/ai/assist", json={"matter_id": SAHYADRI, "provider": "groq",
                                            "messages": [{"role": "user", "content": "hi"}]}, headers=arjun)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "PROVIDER_NOT_ALLOWED"


def test_provider_failure_falls_back_to_demo(monkeypatch):
    s = ai_providers.get_settings()
    monkeypatch.setattr(ai_providers, "is_configured", lambda provider, s=None: True)
    def boom(provider, messages, settings=None):
        raise ai_providers.ProviderError("PROVIDER_TIMEOUT", "timed out")
    monkeypatch.setattr(ai_providers, "_chat_completion", boom)
    out = ai_providers.assist(provider="groq", matter_name="M", client_name="C", role="editor",
                              context_items=[], selection="", history=[{"role": "user", "content": "status"}])
    assert out["provider"] == "demo" and out["fallback"] is True
    assert "PROVIDER_TIMEOUT" in out["notice"]
    assert "sk-" not in out["notice"]  # sanitized


# ---- CoWork ---------------------------------------------------------------

def test_cowork_rooms_messages_tasks_presence(client, fresh):
    arjun, maya, leena = login(client, "arjun"), login(client, "maya"), login(client, "leena")
    base = f"/api/matters/{SAHYADRI}/cowork"
    r = client.get(f"{base}/rooms", headers=arjun)
    assert r.status_code == 200
    rooms = r.json()["rooms"]
    assert len(rooms) == 1 and rooms[0]["name"] == "Matter room"
    default_id = rooms[0]["id"]

    # create a room
    r = client.post(f"{base}/rooms", json={"name": "Drafting sync", "topic": "SPA mark-up"}, headers=maya)
    assert r.status_code == 201 or r.status_code == 200, r.text
    room = r.json()
    rid = room["id"]
    assert room["name"] == "Drafting sync" and room["created_by"] != "system" and room["seq"] == 1

    # presence heartbeat
    r = client.post(f"{base}/rooms/{rid}/presence", json={"state": "online"}, headers=arjun)
    assert r.status_code == 200 and r.json()["presence"][0]["user_id"]
    assert r.json()["presence"][0]["state"] == "online"

    # messages
    m1 = client.post(f"{base}/rooms/{rid}/messages", json={"body": "Starting review of clause 7."}, headers=arjun)
    assert m1.status_code == 200, m1.text
    seq1 = m1.json()["seq"]
    m2 = client.post(f"{base}/rooms/{rid}/messages", json={"body": "On it."}, headers=maya)
    seq2 = m2.json()["seq"]
    assert seq2 == seq1 + 1

    snap = client.get(f"{base}/rooms/{rid}?since_seq={seq1}", headers=maya).json()
    assert [m["body"] for m in snap["messages"]] == ["On it."]
    assert snap["room"]["message_count"] == 3  # creation system message + 2

    # tasks
    t = client.post(f"{base}/rooms/{rid}/tasks", json={"title": "Check liability cap", "assignee_id": "u_arjun",
                                                        "assignee_name": "Arjun"}, headers=maya).json()
    tid = t["task"]["id"]
    assert t["task"]["status"] == "open"
    upd = client.patch(f"{base}/rooms/{rid}/tasks/{tid}", json={"status": "in_progress"}, headers=arjun)
    assert upd.status_code == 200 and upd.json()["task"]["status"] == "in_progress"
    assert client.patch(f"{base}/rooms/{rid}/tasks/{tid}", json={"status": "bogus"}, headers=arjun).status_code == 400

    # inputs are validated
    assert client.post(f"{base}/rooms/{rid}/messages", json={"body": "   "}, headers=arjun).status_code == 400
    assert client.post(f"{base}/rooms/{rid}/messages", json={"body": "x" * 5000}, headers=arjun).status_code == 400
    assert client.post(f"{base}/rooms", json={"name": ""}, headers=arjun).status_code == 400

    # access control: unauthenticated 401, non-member 404, cross-matter room id is 404
    assert client.get(f"{base}/rooms").status_code == 401
    assert client.get(f"{base}/rooms", headers=leena).status_code == 404
    assert client.post(f"{base}/rooms/{rid}/messages", json={"body": "hi"}, headers=leena).status_code == 404
    arv = client.get("/api/matters/A-ARV-001/cowork/rooms", headers=arjun)
    assert arv.status_code == 404
    # use a matter arjun can access other than Sahyadri if any; otherwise check room traversal via bogus id
    assert client.get(f"{base}/rooms/room_doesnotexist", headers=arjun).status_code == 404


def test_cowork_store_concurrency_and_bounds():
    store = CoWorkStore()
    class U:
        def __init__(self, i): self.id = f"u{i}"; self.name = f"User {i}"; self.role = "editor"
    rooms = store.list_rooms("M1")
    rid = rooms[0]["id"]

    def worker(i):
        u = U(i)
        for j in range(40):
            store.post_message("M1", rid, u, f"msg {i}-{j}")
            if j % 10 == 0:
                store.create_task("M1", rid, u, f"task {i}-{j}", u.id, u.name)
                store.heartbeat("M1", rid, u)

    with ThreadPoolExecutor(max_workers=16) as ex:
        list(ex.map(worker, range(16)))
    snap = store.get_room("M1", rid)
    seqs = [m["seq"] for m in snap["messages"]]
    assert len(seqs) == len(set(seqs)) == 500  # 640 posted, capped at MAX_MESSAGES_PER_ROOM
    assert seqs == sorted(seqs)
    assert len(snap["tasks"]) == 16 * 4
    # store-level validation: unknown room
    with pytest.raises(Exception):
        store.get_room("M1", "room_nope")
