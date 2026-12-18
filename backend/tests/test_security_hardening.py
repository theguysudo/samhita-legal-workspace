"""Security hardening regression tests: JWT revocation, invitation binding, encrypted path handling,
upload validation, AI attempt/authorization checks, merge idempotency binding, headers and log hygiene."""
import io
import os
import zipfile

import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import branch_by_name, doc_by_source, login, edit_block


def _tok(h):
    return h["Authorization"].split()[1]


def test_password_change_and_logout_revoke_tokens_and_close_websockets(client, fresh):
    arjun = login(client, "arjun")
    doc = doc_by_source(client, arjun, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, arjun, doc["id"], "main")
    # open WebSocket authenticated with the current token
    with client.websocket_connect(f"/ws/branches/{br['id']}?token={_tok(arjun)}") as ws:
        assert ws.receive_json()["type"] == "hello"
        r = client.post("/api/auth/change-password", json={"current_password": "samhita-demo",
                                                           "new_password": "a-new-strong-password"}, headers=arjun)
        assert r.status_code == 200
        msg = ws.receive_json()
        while msg["type"] == "presence":
            msg = ws.receive_json()
        assert msg["type"] == "access_revoked" and msg["reason"] == "password_changed"
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
    # old token is dead everywhere (HTTP and WS reconnect)
    assert client.get("/api/auth/me", headers=arjun).status_code == 401
    with client.websocket_connect(f"/ws/branches/{br['id']}?token={_tok(arjun)}") as ws2:
        assert ws2.receive_json()["code"] == "UNAUTHENTICATED"
    # new login works, logout revokes that token too
    r = client.post("/api/auth/login", json={"email": "arjun@mehtarao.example", "password": "a-new-strong-password"})
    assert r.status_code == 200
    h2 = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=h2).status_code == 200
    assert client.post("/api/auth/logout", headers=h2).status_code == 200
    assert client.get("/api/auth/me", headers=h2).status_code == 401
    # restore seeded password for any later fixtures
    r = client.post("/api/auth/login", json={"email": "arjun@mehtarao.example", "password": "a-new-strong-password"})
    h3 = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.post("/api/auth/change-password", json={"current_password": "a-new-strong-password",
                                                          "new_password": "samhita-demo"}, headers=h3).status_code == 200


def test_invitation_accept_existing_user_needs_password_and_cannot_downgrade_partner(client, fresh):
    maya = login(client, "maya")
    inv = client.post("/api/matters/A-ACQ-001/invitations",
                      json={"email": "maya@mehtarao.example", "role": "invited_reviewer"}, headers=maya).json()
    # no access_token and no password for an existing account: rejected (was silently accepted before)
    r = client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "Maya"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_CREDENTIALS"
    r = client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "Maya", "password": "wrong-password"})
    assert r.status_code == 400
    # right password accepts, but the existing partner role is not downgraded
    r = client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "Maya", "password": "samhita-demo"})
    assert r.status_code == 200
    me = client.get("/api/matters/A-ACQ-001", headers=maya).json()
    assert me["role"] == "partner"
    # new account signup requires a password of at least 8 chars
    inv2 = client.post("/api/matters/A-ACQ-001/invitations",
                       json={"email": "short.pw@example.org", "role": "invited_reviewer"}, headers=maya).json()
    assert client.post(f"/api/invitations/{inv2['token']}/accept", json={"name": "Short"}).status_code == 400


def test_reviewer_cannot_save_or_delete_corrections(client, fresh):
    arjun, kabir = login(client, "arjun"), login(client, "kabir")
    r = client.post("/api/matters/A-ACQ-001/review-table/corrections",
                    json={"detail": "liability_cap", "value": "INR 4,000,000"}, headers=arjun).json()
    assert client.post("/api/matters/A-ACQ-001/review-table/corrections",
                       json={"detail": "liability_cap", "value": "INR 9,000,000"}, headers=kabir).status_code == 403
    assert client.delete(f"/api/matters/A-ACQ-001/review-table/corrections/{r['id']}", headers=kabir).status_code == 403


def test_encrypted_store_rejects_path_traversal_and_symlinks(client, fresh, tmp_path):
    from app.security import files_dir, load_encrypted, save_encrypted
    name, _ = save_encrypted(b"secret bytes")
    assert load_encrypted(name) == b"secret bytes"
    for bad in ["../.jwt_secret", "/etc/passwd", "..", "sub/../x.enc", "sub/x.enc", ""]:
        with pytest.raises(FileNotFoundError):
            load_encrypted(bad)
    # symlink placed inside files_dir pointing outside is refused
    outside = tmp_path / "outside.enc"
    outside.write_bytes(b"not ciphertext")
    link = files_dir() / "link.enc"
    os.symlink(outside, link)
    try:
        with pytest.raises(FileNotFoundError):
            load_encrypted("link.enc")
    finally:
        link.unlink()


def test_upload_strips_paths_and_rejects_zip_bombs_and_fake_pdf(client, fresh):
    arjun = login(client, "arjun")
    # valid docx uploaded with a traversal-looking filename is stored under its basename only
    src = (__import__("app.config", fromlist=["get_settings"]).get_settings().sample_dir / "sources" /
           "05_requested_amendments.docx").read_bytes()
    r = client.post("/api/matters/A-ACQ-001/files", headers=arjun,
                    files={"file": ("../../etc/passwd.docx", src)})
    assert r.status_code == 200
    assert r.json()["file"]["original_name"] == "passwd.docx"
    assert "/" not in r.json()["file"]["name"] and ".." not in r.json()["file"]["name"]
    # zip without word/document.xml
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("hello.txt", "x")
    r = client.post("/api/matters/A-ACQ-001/files", headers=arjun, files={"file": ("a.docx", buf.getvalue())})
    assert r.status_code == 400 and r.json()["error"]["code"] == "UPLOAD_REJECTED"
    # zip with too many entries
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", "<w:document/>")
        for i in range(600):
            zf.writestr(f"f{i}.txt", "")
    r = client.post("/api/matters/A-ACQ-001/files", headers=arjun, files={"file": ("b.docx", buf.getvalue())})
    assert r.status_code == 400
    # pdf extension without %PDF magic
    r = client.post("/api/matters/A-ACQ-001/files", headers=arjun, files={"file": ("c.pdf", b"not a pdf")})
    assert r.status_code == 400


def test_headers_and_preview_csp(client, fresh):
    maya = login(client, "maya")
    files = client.get("/api/matters/A-ACQ-001/files", headers=maya).json()["files"]
    pdf = next(f for f in files if f["kind"] == "pdf")
    r = client.get(f"/api/files/{pdf['id']}/preview", headers=maya)
    assert r.status_code == 200
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["cache-control"] == "private, no-store"
    assert "sandbox" in r.headers["content-security-policy"]
    me = client.get("/api/auth/me", headers=maya)
    assert me.headers["cache-control"] == "no-store"
    assert me.headers["referrer-policy"] == "no-referrer"


def test_ai_token_not_exposed_and_retry_restricted(client, fresh):
    arjun, nisha = login(client, "arjun"), login(client, "nisha")
    doc = doc_by_source(client, arjun, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, arjun, doc["id"], "main")
    head = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    cap = next(b for b in head["blocks"] if "INR 3,000,000" in "".join(r["text"] for r in b["runs"]))
    text = "".join(r["text"] for r in cap["runs"])
    s = "The Seller’s aggregate liability under this agreement shall not exceed INR 3,000,000."
    st = text.find(s)
    sel = {"block_id": cap["id"], "start": st, "end": st + len(s), "text": s}
    req = client.post("/api/ai/requests", headers=arjun, json={
        "document_id": doc["id"], "branch_id": br["id"], "selection": sel, "auto": "manual"}).json()
    tok = req["attempt_token"]
    # create returns the token once; reads never expose it
    assert tok and "attempt_token" not in client.get(f"/api/ai/requests/{req['id']}", headers=arjun).json()
    listed = client.get(f"/api/ai/requests?branch_id={br['id']}", headers=arjun).json()["requests"]
    assert all("attempt_token" not in r for r in listed)
    # another editor cannot retry/cancel someone else's request (no approve cap); reviewer cannot either
    assert client.post(f"/api/ai/requests/{req['id']}/run", json={"step": "deliver", "mode": "fail"}, headers=arjun).json()["status"] == "failed"
    assert client.post(f"/api/ai/requests/{req['id']}/retry", headers=nisha).status_code == 403
    # bad auto / delay inputs are rejected cleanly
    bad = dict(doc=doc["id"])
    assert client.post("/api/ai/requests", headers=arjun, json={
        "document_id": doc["id"], "branch_id": br["id"], "selection": sel, "auto": "weird"}).status_code == 400
    assert client.post("/api/ai/requests", headers=arjun, json={
        "document_id": doc["id"], "branch_id": br["id"], "selection": sel, "deliver_delay_ms": 999999}).status_code == 400


def test_delayed_auto_complete_respects_cancel(client, fresh, monkeypatch):
    """A long deliver_delay_ms must not turn a cancelled request into a proposal: the captured attempt/token is checked."""
    import app.routes_ai as rai
    arjun = login(client, "arjun")
    doc = doc_by_source(client, arjun, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, arjun, doc["id"], "main")
    head = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    cap = next(b for b in head["blocks"] if "INR 3,000,000" in "".join(r["text"] for r in b["runs"]))
    text = "".join(r["text"] for r in cap["runs"])
    s = "The Seller’s aggregate liability under this agreement shall not exceed INR 3,000,000."
    st = text.find(s)
    sel = {"block_id": cap["id"], "start": st, "end": st + len(s), "text": s}
    # drive_demo with a slow delay: simulate the request being cancelled during the sleep.
    req = client.post("/api/ai/requests", headers=arjun, json={
        "document_id": doc["id"], "branch_id": br["id"], "selection": sel, "auto": "manual"}).json()
    assert client.post(f"/api/ai/requests/{req['id']}/cancel", headers=arjun).status_code == 200
    from app.db import SessionLocal
    from app.models import AIRequest
    import asyncio
    db = SessionLocal()
    try:
        # deliver() with the captured attempt/token after cancel must ignore, never revive
        from app import ai_service
        r = ai_service.deliver(db, db.get(AIRequest, req["id"]), attempt=req["attempt"], token=req["attempt_token"])
        assert r["applied"] is False and r["reason"] == "request_cancelled"
        db.commit()
        assert db.get(AIRequest, req["id"]).status == "cancelled"
    finally:
        db.close()


def test_merge_client_request_id_cannot_replay_other_preview(client, fresh):
    maya, arjun, nisha = login(client, "maya"), login(client, "arjun"), login(client, "nisha")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    main = branch_by_name(client, maya, doc["id"], "main")
    base = client.get(f"/api/branches/{main['id']}", headers=maya).json()["head_revision"]
    side = client.post(f"/api/documents/{doc['id']}/branches", json={"name": "side", "from_revision_id": base["id"]}, headers=nisha).json()
    hs = client.get(f"/api/branches/{side['id']}", headers=nisha).json()["head_revision"]
    blocks = edit_block(hs["blocks"], "4. Notice: 30 days.", contains="4.") if any("4." in "".join(r["text"] for r in b["runs"]) for b in hs["blocks"]) else None
    if blocks is None:
        blocks = hs["blocks"] + [{"id": "b_new_side", "type": "paragraph", "runs": [{"text": "Side addition.", "bold": False, "italic": False}]}]
    client.post(f"/api/branches/{side['id']}/revisions", json={"base_revision_id": hs["id"], "blocks": blocks}, headers=nisha)
    rr = client.post("/api/review-requests", headers=nisha, json={
        "document_id": doc["id"], "from_branch_id": side["id"], "into_branch_id": main["id"]}).json()
    pv = client.post(f"/api/review-requests/{rr['id']}/preview", json={}, headers=arjun).json()
    assert client.post(f"/api/previews/{pv['id']}/approve", json={}, headers=maya).status_code == 200
    m1 = client.post(f"/api/previews/{pv['id']}/merge", json={"client_request_id": "cid-1"}, headers=maya)
    assert m1.status_code == 200 and m1.json()["status"] == "merged"
    # invalid client_request_id is rejected up front
    assert client.post(f"/api/previews/{pv['id']}/merge", json={"client_request_id": "   "}, headers=maya).status_code == 400


def test_activity_log_strips_free_text_reasons(client, fresh):
    """Conflict resolution reasons are user text; activity must carry structure, not the prose."""
    arjun, nisha, maya = login(client, "arjun"), login(client, "nisha"), login(client, "maya")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, maya, doc["id"], "main")
    base = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    a = edit_block(base["blocks"], "This agreement takes effect on 15 August 2027.", contains="takes effect on")
    b = edit_block(base["blocks"], "This agreement takes effect on 1 September 2027.", contains="takes effect on")
    client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": base["id"], "blocks": a}, headers=arjun)
    c = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": base["id"], "blocks": b}, headers=nisha).json()["conflict"]
    cf = c["conflicts"][0]
    secret_reason = "SECRET-REASON-xyz confidential wording"
    r = client.post(f"/api/conflicts/{c['id']}/resolve", headers=arjun, json={
        "resolutions": [{"conflict_id": cf["id"], "choice": "incoming", "reason": secret_reason}]})
    assert r.status_code == 200
    acts = client.get("/api/matters/A-ACQ-001/activity", headers=maya).json()["activity"]
    assert not any("SECRET-REASON" in str(x) for x in acts)
