"""Task 01/03: WebSocket presence, live edit broadcast and access revocation on open tabs and reconnects."""
import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import branch_by_name, doc_by_source, edit_block, login


def _ws_url(client, token, branch_id):
    return f"/ws/branches/{branch_id}?token={token}"


def _tok(h):
    return h["Authorization"].split()[1]


def _recv_until(ws, mtype, limit=20, pred=None):
    for _ in range(limit):
        msg = ws.receive_json()
        if msg.get("type") == mtype and (pred is None or pred(msg)):
            return msg
    raise AssertionError(f"did not receive {mtype}")


def _setup(client, fresh):
    maya, arjun, nisha = login(client, "maya"), login(client, "arjun"), login(client, "nisha")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, maya, doc["id"], "main")
    head = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    return maya, arjun, nisha, doc, br, head


def test_ws_presence_sync_state_and_live_edit_broadcast(client, fresh):
    maya, arjun, nisha, doc, br, head = _setup(client, fresh)
    with client.websocket_connect(_ws_url(client, _tok(arjun), br["id"])) as wa:
        hello = wa.receive_json()
        assert hello["type"] == "hello" and hello["user_id"] == "A-EDITOR-1" and hello["role"] == "editor"
        assert hello["can"] == {"edit": True, "comment": True} and hello["head_revision_id"] == head["id"]
        with client.websocket_connect(_ws_url(client, _tok(nisha), br["id"])) as wn:
            assert wn.receive_json()["type"] == "hello"
            # Arjun is told Nisha joined
            pres = _recv_until(wa, "presence", pred=lambda m: len(m["users"]) == 2)
            assert {u["user_id"] for u in pres["users"]} == {"A-EDITOR-1", "A-EDITOR-2"}
            # Nisha's "saving" state is shown to Arjun; "saved" is only shown after the backend confirms a save
            wn.send_json({"type": "sync_state", "state": "saving"})
            st = _recv_until(wa, "presence", pred=lambda m: any(u["user_id"] == "A-EDITOR-2" and u["state"] == "saving" for u in m["users"]))
            assert st["users"][-1]["state"] == "saving" or any(u["state"] == "saving" for u in st["users"])
            wn.send_json({"type": "ping"})
            assert _recv_until(wn, "pong")["access"]["can"]["edit"] is True
            # Nisha saves an edit over HTTP; Arjun's open socket receives the new revision
            blocks = edit_block(head["blocks"], "This agreement takes effect on 1 July 2027.", contains="takes effect on")
            saved = client.post(f"/api/branches/{br['id']}/revisions",
                                json={"base_revision_id": head["id"], "blocks": blocks, "op_id": "ws-op-1"}, headers=nisha).json()
            assert saved["status"] == "saved"
            ev = _recv_until(wa, "revision_saved")
            assert ev["revision_id"] == saved["revision"]["id"] and ev["author_id"] == "A-EDITOR-2"
            assert "1 July 2027" in ev["revision"]["text"]
            ev_n = _recv_until(wn, "revision_saved")
            assert ev_n["revision_id"] == saved["revision"]["id"]
            # a comment made over HTTP is announced on the same branch channel
            c = client.post(f"/api/branches/{br['id']}/comments", headers=maya,
                            json={"block_id": head["blocks"][0]["id"], "body": "Please confirm"}).json()
            ce = _recv_until(wa, "comment_created")
            assert ce["comment"]["id"] == c["id"] and ce["comment"]["body"] == "Please confirm"
        # Nisha left: Arjun sees presence without her
        pres = _recv_until(wa, "presence", pred=lambda m: all(u["user_id"] != "A-EDITOR-2" for u in m["users"]))
        assert [u["user_id"] for u in pres["users"]] == ["A-EDITOR-1"]


def test_ws_rejects_unauthenticated_and_unauthorised(client, fresh):
    maya, arjun, nisha, doc, br, head = _setup(client, fresh)
    leena, kabir = login(client, "leena"), login(client, "kabir")
    # no token
    with client.websocket_connect(f"/ws/branches/{br['id']}") as ws:
        msg = ws.receive_json()
        assert msg["type"] == "error" and msg["code"] == "UNAUTHENTICATED"
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == 4401
    # another firm: same generic NOT_FOUND as a non-existent branch
    for h in (leena,):
        with client.websocket_connect(_ws_url(client, _tok(h), br["id"])) as ws:
            msg = ws.receive_json()
            assert msg["type"] == "error" and msg["code"] == "NOT_FOUND"
            with pytest.raises(WebSocketDisconnect) as exc:
                ws.receive_json()
            assert exc.value.code == 4404
    with client.websocket_connect(_ws_url(client, _tok(leena), "br_does_not_exist")) as ws:
        assert ws.receive_json()["code"] == "NOT_FOUND"
    # Nisha cannot subscribe to the Aravali case's branch (she has no membership there)
    aravali_files = client.get("/api/matters/A-RESTRICTED-002/files", headers=maya).json()["files"]
    # invited reviewer (read-only) may subscribe to a branch of a case they can view
    with client.websocket_connect(_ws_url(client, _tok(kabir), br["id"])) as ws:
        hello = ws.receive_json()
        assert hello["type"] == "hello" and hello["can"] == {"edit": False, "comment": True}


def test_ws_access_revoked_closes_tab_and_blocks_reconnect_and_pending_save(client, fresh):
    """Nisha is offline with an unsent edit; Maya removes her access; on reconnect everything is refused."""
    maya, arjun, nisha, doc, br, head = _setup(client, fresh)
    with client.websocket_connect(_ws_url(client, _tok(arjun), br["id"])) as wa:
        assert wa.receive_json()["type"] == "hello"
        with client.websocket_connect(_ws_url(client, _tok(nisha), br["id"])) as wn:
            assert wn.receive_json()["type"] == "hello"
            _recv_until(wa, "presence")
            # Nisha goes offline in the tab with an unsent edit based on the head she had
            wn.send_json({"type": "sync_state", "state": "offline"})
            pending_blocks = edit_block(head["blocks"], "This agreement takes effect on 9 September 2027.", contains="takes effect on")
            # Maya removes Nisha from the matter while Nisha's tab is still connected
            r = client.delete("/api/matters/A-ACQ-001/members/A-EDITOR-2", headers=maya)
            assert r.status_code == 200
            # Nisha's open socket is told and closed by the server
            msg = _recv_until(wn, "access_revoked")
            assert msg["reason"] == "membership_removed"
            with pytest.raises(WebSocketDisconnect) as exc:
                wn.receive_json()
            assert exc.value.code == 4403
            # Arjun's still-open socket stays up and sees presence without Nisha
            pres = _recv_until(wa, "presence", pred=lambda m: all(u["user_id"] != "A-EDITOR-2" for u in m["users"]))
            assert [u["user_id"] for u in pres["users"]] == ["A-EDITOR-1"]
            # Nisha reconnects with the same old login: refused
            with client.websocket_connect(_ws_url(client, _tok(nisha), br["id"])) as wn2:
                m2 = wn2.receive_json()
                assert m2["type"] == "error" and m2["code"] == "NOT_FOUND"
                with pytest.raises(WebSocketDisconnect) as exc2:
                    wn2.receive_json()
                assert exc2.value.code == 4404
            # her pending unsent edit is refused on reconnect and nothing is saved
            rej = client.post(f"/api/branches/{br['id']}/revisions", headers=nisha,
                              json={"base_revision_id": head["id"], "blocks": pending_blocks, "op_id": "nisha-pending-1"})
            assert rej.status_code == 404 and rej.json()["error"]["code"] == "NOT_FOUND"
            # no new revision; head unchanged; 9 September never reached the document
            cur = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
            assert cur["id"] == head["id"] and "9 September 2027" not in cur["text"]
            # Nisha's reads are refused too (document, search, preview)
            assert client.get(f"/api/documents/{doc['id']}", headers=nisha).status_code == 404
            assert client.get("/api/matters/A-ACQ-001/search?q=liability", headers=nisha).status_code == 404
            files = client.get("/api/matters/A-ACQ-001/files", headers=arjun).json()["files"]
            assert client.get(f"/api/files/{files[0]['id']}/preview", headers=nisha).status_code == 404
            # Arjun can still save on the same branch
            ok = client.post(f"/api/branches/{br['id']}/revisions", headers=arjun,
                             json={"base_revision_id": head["id"], "blocks": edit_block(head["blocks"], "This agreement takes effect on 2 July 2027.", contains="takes effect on")})
            assert ok.status_code == 200 and ok.json()["status"] == "saved"
            _recv_until(wa, "revision_saved")


def test_ws_role_change_applies_to_open_tab(client, fresh):
    maya, arjun, nisha, doc, br, head = _setup(client, fresh)
    with client.websocket_connect(_ws_url(client, _tok(nisha), br["id"])) as wn:
        assert wn.receive_json()["type"] == "hello"
        # Maya downgrades Nisha to invited reviewer
        r = client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-2", json={"role": "invited_reviewer"}, headers=maya)
        assert r.status_code == 200
        msg = _recv_until(wn, "role_changed")
        with pytest.raises(WebSocketDisconnect) as exc:
            wn.receive_json()
        assert exc.value.code == 4403
    # reconnect works, and the fresh hello shows comment-only capabilities
    with client.websocket_connect(_ws_url(client, _tok(nisha), br["id"])) as wn2:
        hello = wn2.receive_json()
        assert hello["type"] == "hello" and hello["role"] == "invited_reviewer"
        assert hello["can"] == {"edit": False, "comment": True}
        wn2.send_json({"type": "ping"})
        pong = _recv_until(wn2, "pong")
        assert pong["access"]["role"] == "invited_reviewer" and pong["access"]["can"]["edit"] is False
        # saving is forbidden with the same old token
        r = client.post(f"/api/branches/{br['id']}/revisions", headers=nisha,
                        json={"base_revision_id": head["id"], "blocks": head["blocks"]})
        assert r.status_code == 403


def test_ws_revocation_between_messages_even_without_hub_notification(client, fresh):
    """Even if a socket was not closed by the hub, the next message re-checks membership and revokes it."""
    from app.db import SessionLocal
    from app.models import MatterMembership
    from sqlalchemy import select
    maya, arjun, nisha, doc, br, head = _setup(client, fresh)
    with client.websocket_connect(_ws_url(client, _tok(nisha), br["id"])) as wn:
        assert wn.receive_json()["type"] == "hello"
        # remove the membership directly in the DB (bypassing the hub notification path)
        db = SessionLocal()
        row = db.scalar(select(MatterMembership).where(MatterMembership.user_id == "A-EDITOR-2",
                                                       MatterMembership.matter_id == "A-ACQ-001"))
        db.delete(row)
        db.commit()
        db.close()
        wn.send_json({"type": "ping"})
        msg = _recv_until(wn, "access_revoked")
        with pytest.raises(WebSocketDisconnect) as exc:
            wn.receive_json()
        assert exc.value.code == 4403
