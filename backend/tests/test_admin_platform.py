"""Tests for the admin panel, encrypted service credentials, Exa, email invites and the agent."""
from __future__ import annotations

import os

from app import email_service, exa_service, services_config


def admin_headers(client):
    r = client.post("/api/admin/auth/login", json={
        "identifier": "admin", "password": os.getenv("ADMIN_PASSWORD", "Admin-Test@2027"),
    })
    assert r.status_code == 200, r.text
    tok = r.json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    me = client.get("/api/auth/me", headers=h)
    assert me.status_code == 200 and me.json()["user"]["is_admin"] is True
    return h


def test_admin_endpoints_require_admin(client):
    r = client.get("/api/admin/overview")
    assert r.status_code == 401
    # Public employee login never issues admin sessions.
    r = client.post("/api/auth/login", json={
        "email": "admin@mehtarao.example", "password": os.getenv("ADMIN_PASSWORD", "Admin-Test@2027"),
    })
    assert r.status_code == 400 and r.json()["error"]["code"] == "USE_ADMIN_LOGIN"
    # The dedicated admin login rejects non-admin accounts.
    r = client.post("/api/admin/auth/login", json={"identifier": "maya", "password": "samhita-demo"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_CREDENTIALS"
    r = client.post("/api/auth/login", json={"email": "maya@mehtarao.example", "password": "samhita-demo"})
    assert r.status_code == 200, r.text
    maya = {"Authorization": f"Bearer {r.json()['access_token']}"}
    for path in ("/api/admin/overview", "/api/admin/users", "/api/admin/services", "/api/admin/workspace"):
        assert client.get(path, headers=maya).status_code == 403
    assert admin_headers(client) is not None


def test_admin_overview_and_seed(client, fresh):
    h = admin_headers(client)
    ov = client.get("/api/admin/overview", headers=h)
    assert ov.status_code == 200
    body = ov.json()
    assert body["users"]["admins"] >= 1
    assert body["matters"] >= 3
    assert {s["id"] for s in body["services"]} == {"nvidia", "groq", "exa", "email"}
    assert len(body["feature_catalog"]) >= 9
    # API keys must never appear in admin status payloads
    text = ov.text.lower()
    assert "api_key" not in text or "has_key" in text
    svcs = client.get("/api/admin/services", headers=h).json()
    for s in svcs["services"]:
        assert "api_key" not in s and "api_key_enc" not in s


def test_admin_user_lifecycle_and_login(client, fresh):
    h = admin_headers(client)
    r = client.post("/api/admin/users", headers=h, json={
        "name": "Test Advocate",
        "email": "advocate@example.com",
        "username": "test.advocate",
        "password": "StrongPass@2027",
        "role": "editor",
        "access_level": "standard",
        "designation": "Associate",
        "matters": [{"matter_id": "A-ACQ-001", "role": "editor"}],
    })
    assert r.status_code == 200, r.text
    u = r.json()
    assert u["email"] == "advocate@example.com" and u["matters"][0]["id"] == "A-ACQ-001"
    assert "password" not in u
    # New credentials work through /auth/login using username or email
    r = client.post("/api/auth/login", json={"email": "test.advocate", "password": "StrongPass@2027"})
    assert r.status_code == 200, r.text
    new_h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    me = client.get("/api/auth/me", headers=new_h)
    assert me.status_code == 200 and me.json()["user"]["access_level"] == "standard"
    # Non-admin cannot use admin APIs
    assert client.get("/api/admin/overview", headers=new_h).status_code == 403
    # Update access, matter assignment, password; old token is revoked after password change
    r = client.patch(f"/api/admin/users/{u['id']}", headers=h, json={
        "access_level": "executive", "role": "partner", "password": "NewPass@2027",
        "matters": [{"matter_id": "A-ACQ-001", "role": "partner"}],
    })
    assert r.status_code == 200 and r.json()["access_level"] == "executive"
    assert client.get("/api/auth/me", headers=new_h).status_code == 401
    assert client.post("/api/auth/login", json={"email": "advocate@example.com", "password": "NewPass@2027"}).status_code == 200
    # Deactivate
    r = client.delete(f"/api/admin/users/{u['id']}", headers=h)
    assert r.status_code == 200 and r.json()["active"] is False
    assert client.post("/api/auth/login", json={"email": "advocate@example.com", "password": "NewPass@2027"}).status_code in (400, 401, 403)
    # Duplicate email rejected
    r = client.post("/api/admin/users", headers=h, json={
        "name": "Dup", "email": "advocate@example.com", "password": "StrongPass@2027"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "EMAIL_EXISTS"
    # Weak password rejected
    r = client.post("/api/admin/users", headers=h, json={
        "name": "Weak", "email": "weak@example.com", "password": "123"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "WEAK_PASSWORD"


def test_admin_workspace_config_public_and_features(client, fresh):
    b = client.get("/api/workspace/config")
    assert b.status_code == 200
    cfg = b.json()
    assert cfg["features"]["docs"] is True and len(cfg["feature_catalog"]) >= 9
    h = admin_headers(client)
    r = client.put("/api/admin/workspace", headers=h, json={
        "workspace_name": "Mehta & Rao Demo",
        "features": {"archive": False},
        "custom_features": [{"id": "client-portal", "label": "Client Portal", "href": "/research", "enabled": True}],
    })
    assert r.status_code == 200, r.text
    pub = client.get("/api/workspace/config").json()
    assert pub["workspace_name"] == "Mehta & Rao Demo"
    assert pub["features"]["archive"] is False
    assert any(f["id"] == "client-portal" for f in pub["custom_features"])
    # Invalid custom feature href rejected
    r = client.put("/api/admin/workspace", headers=h, json={
        "custom_features": [{"id": "bad", "label": "Bad", "href": "javascript:alert(1)"}]})
    assert r.status_code == 400


def test_admin_service_keys_encrypted_and_exa_used(client, fresh, monkeypatch):
    h = admin_headers(client)
    r = client.put("/api/admin/services/exa", headers=h, json={"api_key": "test-exa-key-123", "enabled": True})
    assert r.status_code == 200, r.text
    status = r.json() if "service" not in r.json() else r.json()["service"]
    assert status["configured"] is True and status["source"] == "admin"
    assert "test-exa-key-123" not in r.text
    # Stored encrypted at rest
    from app.db import SessionLocal
    from app.models import ServiceCredential
    db = SessionLocal()
    row = db.get(ServiceCredential, "exa")
    assert row is not None and "test-exa-key-123" not in (row.api_key_enc or "")
    db.close()

    monkeypatch.setattr(exa_service, "search", lambda *a, **k: {
        "query": "consideration under Indian contract law", "engine": "Exa",
        "results": [{"title": "Indian Contract Act", "url": "https://indiacode.nic.in/", "snippet": "s.2(d)", "source": "Exa"}],
        "count": 1, "elapsed_ms": 12,
    })
    r = client.post("/api/auth/login", json={"email": "maya@mehtarao.example", "password": "samhita-demo"})
    maya = {"Authorization": f"Bearer {r.json()['access_token']}"}
    res = client.get("/api/research/search?q=consideration&engine=exa", headers=maya)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["engine"] == "Exa" and body["results"][0]["url"] == "https://indiacode.nic.in/"
    assert len(body["library_collections"]) == 10
    src = client.get("/api/research/sources")
    assert src.status_code == 200 and src.json()["indian_count"] == 14 and src.json()["international_count"] == 6

    # Clear key -> Exa no longer configured, explicit exa engine returns EXA_NOT_CONFIGURED
    r = client.put("/api/admin/services/exa", headers=h, json={"clear_key": True, "enabled": False})
    assert r.status_code == 200
    r = client.get("/api/research/search?q=consideration&engine=exa", headers=maya)
    assert r.status_code == 400 and r.json()["error"]["code"] == "EXA_NOT_CONFIGURED"


def test_admin_ai_and_email_service_validation(client, fresh):
    h = admin_headers(client)
    r = client.put("/api/admin/services/email", headers=h, json={"provider": "smtp", "api_key": "x"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_PROVIDER"
    r = client.put("/api/admin/services/email", headers=h, json={
        "provider": "brevo", "api_key": "brevo-test-key", "from_email": "not-an-email"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_FROM_EMAIL"
    r = client.put("/api/admin/services/email", headers=h, json={
        "provider": "brevo", "api_key": "brevo-test-key", "from_email": "invites@samhita.example",
        "from_name": "Samhita Legal", "public_base_url": "ftps://bad"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_PUBLIC_URL"
    r = client.put("/api/admin/services/email", headers=h, json={
        "provider": "brevo", "api_key": "brevo-test-key", "from_email": "invites@samhita.example",
        "from_name": "Samhita Legal", "public_base_url": "https://samhita.example", "enabled": True})
    assert r.status_code == 200, r.text
    assert "brevo-test-key" not in r.text
    # Unknown service 404
    assert client.put("/api/admin/services/unknown", headers=h, json={"api_key": "x"}).status_code == 404


def test_invitation_email_delivery_and_single_use(client, fresh, monkeypatch):
    h = admin_headers(client)
    client.put("/api/admin/services/email", headers=h, json={
        "provider": "brevo", "api_key": "brevo-test-key", "from_email": "invites@samhita.example",
        "from_name": "Samhita Legal", "public_base_url": "https://samhita.example", "enabled": True})
    sent = {}
    def fake_send(to_email, subject, text, html_body=None, **kw):
        sent.update(to=to_email, subject=subject, text=text, html=html_body)
        return {"sent": True, "status": "sent", "provider": "brevo", "message": "sent"}
    monkeypatch.setattr(email_service, "send_email", fake_send)
    monkeypatch.setattr(email_service, "send_invitation_email", lambda to_email, **kw: fake_send(to_email, "inv", "body"))
    r = client.post("/api/auth/login", json={"email": "maya@mehtarao.example", "password": "samhita-demo"})
    maya = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = client.post("/api/matters/A-ACQ-001/invitations", headers=maya, json={"email": "client@example.com", "role": "invited_reviewer"})
    assert r.status_code == 200, r.text
    inv = r.json()
    assert inv["invite_url"].startswith("https://samhita.example/invite/") and inv["token"]
    assert inv["email_delivery"]["sent"] is True
    assert inv["expires_at"] and inv["used_at"] is None
    # Accept single-use invitation
    r = client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "Client Reviewer", "password": "ClientPass@2027"})
    assert r.status_code == 200, r.text
    # Second use fails
    r = client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "Again", "password": "ClientPass@2027"})
    assert r.status_code == 400


def test_agent_plans_and_executes_admin_actions(client, fresh):
    h = admin_headers(client)
    r = client.post("/api/assistant/agent", headers=h, json={
        "messages": [{"role": "user", "content": "Create a user sample.one@example.com with password DemoPass@2027 as editor with standard access"}],
        "context": {},
    })
    # No live LLM key in tests -> deterministic rule planner still executes admin tool
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["engine"] == "agent"
    tools = [a["tool"] for a in body["actions"]]
    assert "admin.create_user" in tools
    created = [a for a in body["actions"] if a["tool"] == "admin.create_user"][0]
    assert created.get("status") in ("done", "error")
    assert "DemoPass@2027" not in r.text, "assistant response must mask passwords"
    login = client.post("/api/auth/login", json={"email": "sample.one@example.com", "password": "DemoPass@2027"})
    assert login.status_code == 200, body
    # Non-admin caller gets client actions only and no admin execution
    r = client.post("/api/auth/login", json={"email": "maya@mehtarao.example", "password": "samhita-demo"})
    maya = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = client.post("/api/assistant/agent", headers=maya, json={
        "messages": [{"role": "user", "content": "Open the acquisition matter and create a document called Board Note"}],
        "context": {"matters": [{"id": "A-ACQ-001", "name": "Acquisition"}]},
    })
    assert r.status_code == 200, r.text
    tools = [a["tool"] for a in r.json()["actions"]]
    assert "workspace.open_matter" in tools and "docs.create_document" in tools
    assert not any(t.startswith("admin.") and a.get("status") == "done" for a in r.json()["actions"] for t in [a["tool"]])
    # Tool catalogue endpoint
    assert client.get("/api/assistant/agent/tools").status_code == 200
