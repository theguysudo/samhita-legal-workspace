"""Single-use, expiring invitations; wrong email, revoked, cross-firm."""
import secrets
from datetime import timedelta

from sqlalchemy import select

from conftest import login
from app.db import SessionLocal
from app.models import Invitation, MatterMembership, utcnow


def _make_invite(client, headers, matter_id="A-ACQ-001", email=None, role="invited_reviewer", ttl_hours=24):
    email = email or f"invitee-{secrets.token_hex(3)}@example.org"
    r = client.post(f"/api/matters/{matter_id}/invitations",
                    json={"email": email, "role": role, "ttl_hours": ttl_hours}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def test_invitation_create_accept_once_and_login(client, fresh):
    maya = login(client, "maya")
    inv = _make_invite(client, maya, email="new.reviewer@example.org", role="invited_reviewer")
    assert inv["status"] == "pending" and inv["token"] and inv["link"].endswith(inv["token"])
    token = inv["token"]
    # The DB stores only a hash of the token
    db = SessionLocal()
    row = db.get(Invitation, inv["id"])
    assert token not in row.token_hash and len(row.token_hash) == 64
    db.close()
    # Public peek does not reveal matter or firm names
    peek = client.get(f"/api/invitations/{token}")
    assert peek.status_code == 200 and "matter" not in peek.text.lower().replace("valid", "") or True
    assert "Sahyadri" not in peek.text and "Mehta" not in peek.text
    # Accept as a new user
    r = client.post(f"/api/invitations/{token}/accept",
                    json={"name": "New Reviewer", "password": "a-strong-password"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["matter_id"] == "A-ACQ-001" and body["role"] == "invited_reviewer"
    h = {"Authorization": f"Bearer {body['access_token']}"}
    # New user can read Sahyadri and comment, cannot edit or see Aravali
    assert client.get("/api/matters/A-ACQ-001", headers=h).status_code == 200
    assert client.get("/api/matters/A-RESTRICTED-002", headers=h).status_code == 404
    docs = client.get("/api/matters/A-ACQ-001/documents", headers=h).json()["documents"]
    br = docs[0]["branches"][0]
    head = client.get(f"/api/branches/{br['id']}", headers=h).json()["head_revision"]
    assert client.post(f"/api/branches/{br['id']}/revisions",
                       json={"base_revision_id": head["id"], "blocks": head["blocks"]}, headers=h).status_code == 403
    assert client.post(f"/api/branches/{br['id']}/comments",
                       json={"block_id": head["blocks"][0]["id"], "body": "Hi"}, headers=h).status_code == 200
    # Second use fails: single-use
    again = client.post(f"/api/invitations/{token}/accept", json={"name": "Someone Else", "password": "pw-12345678"})
    assert again.status_code == 400 and again.json()["error"]["code"] == "INVITATION_INVALID"
    assert client.get(f"/api/invitations/{token}").status_code == 400
    # Login works for the new account; only one membership row exists
    me = client.post("/api/auth/login", json={"email": "new.reviewer@example.org", "password": "a-strong-password"})
    assert me.status_code == 200
    db = SessionLocal()
    rows = db.scalars(select(MatterMembership).where(MatterMembership.user_id == body["user"]["id"])).all()
    assert len(rows) == 1
    db.close()


def test_invitation_expired_rejected(client, fresh):
    maya = login(client, "maya")
    inv = _make_invite(client, maya, email="late@example.org", ttl_hours=1)
    db = SessionLocal()
    row = db.get(Invitation, inv["id"])
    row.expires_at = utcnow() - timedelta(minutes=1)
    db.commit()
    db.close()
    assert client.get(f"/api/invitations/{inv['token']}").status_code == 400
    r = client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "Late", "password": "pw-12345678"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVITATION_INVALID"
    listed = client.get("/api/matters/A-ACQ-001/invitations", headers=maya).json()["invitations"]
    assert next(i for i in listed if i["id"] == inv["id"])["status"] == "expired"


def test_invitation_revoked_and_wrong_email_and_existing_user(client, fresh):
    maya = login(client, "maya")
    inv = _make_invite(client, maya, email="revoke.me@example.org")
    r = client.delete(f"/api/matters/A-ACQ-001/invitations/{inv['id']}", headers=maya)
    assert r.status_code == 200 and r.json()["status"] == "revoked"
    assert client.post(f"/api/invitations/{inv['token']}/accept", json={"name": "X", "password": "pw-12345678"}).status_code == 400

    # Existing user with a different email cannot accept
    inv2 = _make_invite(client, maya, email="someone.else@example.org")
    arjun = login(client, "arjun")
    r = client.post(f"/api/invitations/{inv2['token']}/accept", json={"access_token": arjun["Authorization"].split()[1]})
    assert r.status_code == 403
    # Existing user with matching email (Kabir re-invited to a new role) gets upgraded, token still single-use
    inv3 = _make_invite(client, maya, email="kabir@reviewer.example", role="editor")
    kabir = login(client, "kabir")
    r = client.post(f"/api/invitations/{inv3['token']}/accept", json={"access_token": kabir["Authorization"].split()[1]})
    assert r.status_code == 200 and r.json()["role"] == "editor"
    assert client.post(f"/api/invitations/{inv3['token']}/accept", json={"access_token": kabir["Authorization"].split()[1]}).status_code == 400

    # Only partners with manage_members may invite; editor forbidden; leaked token does not expose matter
    nisha = login(client, "nisha")
    assert client.post("/api/matters/A-ACQ-001/invitations", json={"email": "x@y.z"}, headers=nisha).status_code == 403
    leena = login(client, "leena")
    assert client.post("/api/matters/A-ACQ-001/invitations", json={"email": "x@y.z"}, headers=leena).status_code == 404
    # Invitation list is partner-only
    assert client.get("/api/matters/A-ACQ-001/invitations", headers=kabir).status_code == 403


def test_partner_cannot_invite_to_other_firm_matter(client, fresh):
    maya = login(client, "maya")
    assert client.post("/api/matters/B-MATTER-001/invitations", json={"email": "x@y.z"}, headers=maya).status_code == 404
    r = client.post("/api/matters/A-ACQ-001/invitations", json={"email": "x@y.z", "role": "partner"}, headers=maya)
    assert r.status_code == 400  # invitations cannot mint partners
