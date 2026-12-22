"""Tests for the Samhita AI Assistant: model catalog, SSE streaming, modes, grounding and refinement."""
import json

import pytest

from app import assistant_service, research_service
from app.rate_limit import assistant_chat_limiter, assistant_refine_limiter
from conftest import login

SAHYADRI = "A-ACQ-001"


@pytest.fixture(autouse=True)
def _fast_and_clean(monkeypatch):
    assistant_chat_limiter.reset_all()
    assistant_refine_limiter.reset_all()
    monkeypatch.setattr(assistant_service.time, "sleep", lambda *_: None)


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in text.replace("\r\n", "\n").split("\n\n"):
        event = "message"
        data_lines = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event, json.loads("\n".join(data_lines))))
    return events


def by_event(events, name):
    return [d for e, d in events if e == name]


def test_models_catalog_requires_auth_and_hides_keys(client, fresh):
    assert client.get("/api/assistant/models").status_code == 401
    arjun = login(client, "arjun")
    r = client.get("/api/assistant/models", headers=arjun)
    assert r.status_code == 200, r.text
    data = r.json()
    ids = [m["id"] for m in data["models"]]
    assert "demo:samhita-demo-v1" in ids
    assert any(m["provider"] == "groq" for m in data["models"])
    assert any(m["provider"] == "nvidia" for m in data["models"])
    assert [m["id"] for m in data["modes"]] == ["normal", "thinking", "research"]
    assert [o["id"] for o in data["web_search_options"]] == ["auto", "on", "off"]
    assert data["default_model"] in ids
    assert all("api_key" not in k for m in data["models"] for k in m)
    assert all(m["provider"] != "demo" or m["available"] for m in data["models"])


def test_chat_demo_normal_streams_deltas_and_done(client, fresh):
    arjun = login(client, "arjun")
    body = {
        "messages": [{"role": "user", "content": "Draft a short confidentiality clause for a vendor agreement."}],
        "model": "demo:samhita-demo-v1",
        "mode": "normal",
        "web_search": "off",
    }
    r = client.post("/api/assistant/chat", json=body, headers=arjun)
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(r.text)
    meta = by_event(events, "meta")[0]
    assert meta["provider"] == "demo" and meta["mode"] == "normal"
    deltas = by_event(events, "delta")
    assert len(deltas) >= 2
    done = by_event(events, "done")[-1]
    assert done["provider"] == "demo" and done["model"] == "samhita-demo-v1"
    assert done["fallback"] is False and done["error"] is None
    assert done["content"] == "".join(d["delta"] for d in deltas)
    assert "drafting" in done["content"].lower() or "clause" in done["content"].lower()
    # web_search off -> skipped search event, no sources
    assert by_event(events, "search")[0]["status"] == "skipped"
    assert done["sources"] == []


def test_chat_thinking_mode_emits_reasoning(client, fresh):
    arjun = login(client, "arjun")
    r = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "How should I review an indemnity clause?"}],
        "mode": "thinking", "web_search": "off",
    }, headers=arjun)
    assert r.status_code == 200
    events = parse_sse(r.text)
    reasoning = by_event(events, "reasoning")
    assert len(reasoning) >= 1
    done = by_event(events, "done")[-1]
    assert "Step 1" in done["reasoning"]
    assert done["content"]


def test_chat_research_mode_grounds_answer_in_search_sources(client, fresh, monkeypatch):
    calls = {}

    def fake_search(query, scope="web", limit=10):
        calls["query"] = query
        calls["scope"] = scope
        return {
            "query": query, "scope": scope, "engine": "DuckDuckGo",
            "results": [
                {"title": "Companies (Amendment) Act 2026", "url": "https://example.gov/amendment",
                 "snippet": "The amendment changes filing deadlines.", "kind": "web", "source": "DuckDuckGo"},
                {"title": "Ministry notification", "url": "https://example.gov/notice",
                 "snippet": "Effective from 1 April 2026.", "kind": "web", "source": "DuckDuckGo"},
            ],
            "notice": None,
        }

    monkeypatch.setattr(research_service, "ddg_search", fake_search)
    arjun = login(client, "arjun")
    r = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "latest amendment to filing deadlines 2026"}],
        "mode": "research", "web_search": "auto",
    }, headers=arjun)
    assert r.status_code == 200
    events = parse_sse(r.text)
    searches = by_event(events, "search")
    assert searches[0]["status"] == "searching"
    assert searches[-1]["status"] == "done" and len(searches[-1]["results"]) == 2
    done = by_event(events, "done")[-1]
    assert len(done["sources"]) == 2
    assert done["search_query"]
    assert "Companies (Amendment) Act 2026" in done["content"]
    assert "https://example.gov/amendment" in done["content"]
    assert calls["scope"] == "web"


def test_chat_auto_search_skips_small_talk_and_searches_time_sensitive(client, fresh, monkeypatch):
    searched = []

    def fake_search(query, scope="web", limit=10):
        searched.append(query)
        return {"query": query, "results": [], "notice": "No live results"}

    monkeypatch.setattr(research_service, "ddg_search", fake_search)
    arjun = login(client, "arjun")

    r1 = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "Rewrite this clause plainly."}],
        "mode": "normal", "web_search": "auto",
    }, headers=arjun)
    assert r1.status_code == 200
    assert searched == []
    assert by_event(parse_sse(r1.text), "search")[0]["status"] == "skipped"

    r2 = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "What is the latest Supreme Court judgment on arbitration?"}],
        "mode": "normal", "web_search": "auto",
    }, headers=arjun)
    assert r2.status_code == 200
    assert len(searched) == 1
    assert "latest" in searched[0].lower()


def test_chat_external_unconfigured_falls_back_to_demo(client, fresh, monkeypatch):
    monkeypatch.setattr(assistant_service, "is_configured", lambda provider, s=None: False)
    arjun = login(client, "arjun")
    r = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "Summarise the key risks."}],
        "model": "groq:qwen/qwen3.8-27b", "mode": "normal", "web_search": "off",
    }, headers=arjun)
    assert r.status_code == 200
    events = parse_sse(r.text)
    meta = by_event(events, "meta")[0]
    assert meta["requested_provider"] == "groq" and meta["fallback"] is True
    assert "not configured" in (meta["notice"] or "").lower()
    done = by_event(events, "done")[-1]
    assert done["provider"] == "demo" and done["requested_provider"] == "groq"
    assert done["fallback"] is True and done["content"]


def test_chat_external_provider_streams_mocked_tokens(client, fresh, monkeypatch):
    monkeypatch.setattr(assistant_service, "is_configured", lambda provider, s=None: provider in ("demo", "groq"))

    captured = {}

    def fake_stream(provider, model, messages, mode, s):
        captured.update({"provider": provider, "model": model, "mode": mode, "system": messages[0]["content"]})
        yield ("reasoning", "Checking the clause. ")
        yield ("delta", "Use ")
        yield ("delta", "active voice.")
        yield ("delta", "[1]")

    monkeypatch.setattr(assistant_service, "_stream_provider", fake_stream)
    arjun = login(client, "arjun")
    r = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "Tighten the indemnity clause."}],
        "model": "groq:qwen/qwen3.8-27b", "mode": "thinking", "web_search": "off",
    }, headers=arjun)
    assert r.status_code == 200
    events = parse_sse(r.text)
    done = by_event(events, "done")[-1]
    assert done["provider"] == "groq" and done["model"] == "qwen/qwen3.8-27b"
    assert done["content"] == "Use active voice.[1]"
    assert done["reasoning"] == "Checking the clause. "
    assert captured["provider"] == "groq" and captured["model"] == "qwen/qwen3.8-27b"
    assert "Coding" not in captured["system"] and "law-firm workspace" in captured["system"]


def test_chat_external_midstream_failure_keeps_partial(client, fresh, monkeypatch):
    monkeypatch.setattr(assistant_service, "is_configured", lambda provider, s=None: provider in ("demo", "groq"))

    def fake_stream(provider, model, messages, mode, s):
        yield ("delta", "Partial answer. ")
        raise assistant_service.ProviderError("PROVIDER_TIMEOUT", "The AI provider did not answer in time.")

    monkeypatch.setattr(assistant_service, "_stream_provider", fake_stream)
    arjun = login(client, "arjun")
    r = client.post("/api/assistant/chat", json={
        "messages": [{"role": "user", "content": "hi"}],
        "model": "groq:qwen/qwen3.8-27b", "web_search": "off",
    }, headers=arjun)
    assert r.status_code == 200
    events = parse_sse(r.text)
    notice = by_event(events, "notice")
    assert notice and notice[0]["code"] == "PROVIDER_TIMEOUT"
    done = by_event(events, "done")[-1]
    assert done["content"] == "Partial answer. "
    assert done["provider"] == "groq" and done["error"] == "PROVIDER_TIMEOUT"


def test_chat_validation_and_matter_access(client, fresh):
    arjun = login(client, "arjun")
    leena = login(client, "leena")
    good = {"messages": [{"role": "user", "content": "hi"}]}
    assert client.post("/api/assistant/chat", json=good).status_code == 401
    assert client.post("/api/assistant/chat", json={"messages": []}, headers=arjun).status_code == 400
    assert client.post("/api/assistant/chat", json={"messages": [{"role": "assistant", "content": "x"}]}, headers=arjun).status_code == 400
    assert client.post("/api/assistant/chat", json={**good, "mode": "evil"}, headers=arjun).status_code == 400
    assert client.post("/api/assistant/chat", json={**good, "web_search": "maybe"}, headers=arjun).status_code == 400
    assert client.post("/api/assistant/chat", json={**good, "matter_id": SAHYADRI}, headers=leena).status_code == 404
    r = client.post("/api/assistant/chat", json={**good, "matter_id": SAHYADRI, "web_search": "off"}, headers=arjun)
    assert r.status_code == 200
    meta = by_event(parse_sse(r.text), "meta")[0]
    assert meta["matter"]


def test_refine_search_endpoint_and_heuristics(client, fresh):
    arjun = login(client, "arjun")
    assert client.post("/api/assistant/refine-search", json={"latest": "latest GST circular"}).status_code == 401
    r = client.post("/api/assistant/refine-search", json={"latest": "Search for the latest GST circular 2026"}, headers=arjun)
    assert r.status_code == 200
    d = r.json()
    assert d["action"] == "search" and "GST circular" in d["query"]
    r2 = client.post("/api/assistant/refine-search", json={"latest": "Rewrite this clause"}, headers=arjun)
    assert r2.status_code == 200 and r2.json()["action"] == "skip"
    r3 = client.post("/api/assistant/refine-search", json={"latest": "hello"}, headers=arjun)
    assert r3.json()["action"] == "skip"
    r4 = client.post("/api/assistant/refine-search", json={"latest": 123}, headers=arjun)
    assert r4.status_code == 400
