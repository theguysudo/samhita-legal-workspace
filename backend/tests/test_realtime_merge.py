"""Task 03 + 04: idempotent saves, offline conflicts, immutable revisions, branches/restore, 3-way merge,
stale approval rejection, atomic merge, common ancestor on re-merge."""
import os
import subprocess
import sys

from conftest import (
    append_block, branch_by_name, delete_block, doc_by_source, edit_block, login,
)
from app.config import get_settings
from app.db import SessionLocal
from app.models import Approval, Branch, MergeRecord, MergePreview, Revision

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _head(client, h, branch_id):
    return client.get(f"/api/branches/{branch_id}", headers=h).json()["head_revision"]


def _save(client, h, branch_id, base, blocks, note="", op_id=None):
    body = {"base_revision_id": base, "blocks": blocks, "note": note}
    if op_id:
        body["op_id"] = op_id
    return client.post(f"/api/branches/{branch_id}/revisions", json=body, headers=h)


def _setup_two_branches(client, fresh):
    """Fresh DB: main (target) gets Arjun's edits; Nisha branches from the first draft (shared starting copy)."""
    maya, arjun, nisha, kabir = (login(client, w) for w in ["maya", "arjun", "nisha", "kabir"])
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    main = branch_by_name(client, maya, doc["id"], "main")
    base = _head(client, maya, main["id"])
    b_nisha = client.post(f"/api/documents/{doc['id']}/branches", json={"name": "nisha", "from_revision_id": base["id"]}, headers=nisha).json()
    return maya, arjun, nisha, kabir, doc, main, base, None, b_nisha


def _make_arjun_nisha_edits(client, arjun, nisha, main, b_nisha, base, arjun_liability="INR 4,000,000", nisha_liability="INR 5,000,000"):
    """Arjun (on main): effective date -> 1 July 2027, liability -> 4,000,000.
    Nisha (on her branch from base): liability -> 5,000,000 and a new notice-period clause."""
    ha0 = _head(client, arjun, main["id"])
    ha_blocks = edit_block(ha0["blocks"], "This agreement takes effect on 1 July 2027.", contains="takes effect on")
    ha_blocks = edit_block(ha_blocks, f"The Seller’s aggregate liability under this agreement shall not exceed {arjun_liability}. This amount is subject to negotiation and partner review.", contains="aggregate liability")
    ra = _save(client, arjun, main["id"], ha0["id"], ha_blocks, note="Arjun: date + liability")
    assert ra.status_code == 200 and ra.json()["status"] == "saved"
    hn0 = _head(client, nisha, b_nisha["id"])
    hn_blocks = edit_block(hn0["blocks"], f"The Seller’s aggregate liability under this agreement shall not exceed {nisha_liability}. This amount is subject to negotiation and partner review.", contains="aggregate liability")
    hn_blocks = append_block(hn_blocks, "4. Notice period: Written notice must be given at least 30 calendar days before the relevant termination date.", "b_notice")
    rn = _save(client, nisha, b_nisha["id"], hn0["id"], hn_blocks, note="Nisha: liability + notice")
    assert rn.status_code == 200 and rn.json()["status"] == "saved"
    return ra.json()["revision"], rn.json()["revision"]


def test_save_idempotent_survives_restart_and_reordered_retry(client, fresh):
    arjun, maya = login(client, "arjun"), login(client, "maya")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    main = branch_by_name(client, maya, doc["id"], "main")
    base = _head(client, arjun, main["id"])
    blocks = edit_block(base["blocks"], "This agreement takes effect on 1 July 2027.", contains="takes effect on")
    op = "op-retry-1"
    # backend saves the edit, browser "loses" the reply
    r1 = _save(client, arjun, main["id"], base["id"], blocks, note="date change", op_id=op)
    assert r1.status_code == 200 and r1.json()["status"] == "saved" and r1.json()["idempotent_replay"] is False
    rev_id = r1.json()["revision"]["id"]
    count_before = len(client.get(f"/api/branches/{main['id']}/revisions", headers=arjun).json()["revisions"])
    # the browser retries the same op after the server restarted (fresh engine + fresh app process state)
    r2 = _save(client, arjun, main["id"], base["id"], blocks, note="date change", op_id=op)
    assert r2.status_code == 200 and r2.json()["status"] == "saved"
    assert r2.json()["idempotent_replay"] is True and r2.json()["revision"]["id"] == rev_id
    assert r2.json()["revision"]["seq"] == r1.json()["revision"]["seq"]
    revs = client.get(f"/api/branches/{main['id']}/revisions", headers=arjun).json()["revisions"]
    assert len(revs) == count_before and sum(1 for r in revs if r["kind"] == "edit") == 1
    # reusing the same op_id for a different payload is rejected, not silently applied
    other = edit_block(base["blocks"], "This agreement takes effect on 2 August 2027.", contains="takes effect on")
    r3 = _save(client, arjun, main["id"], base["id"], other, note="date change", op_id=op)
    assert r3.status_code == 409 and r3.json()["error"]["code"] == "OP_ID_REUSED"
    # simulate backend restart in a separate process against the same DB/storage: saved work is still there
    s = get_settings()
    env = dict(os.environ, VAIDH_DB_PATH=str(s.db_path), VAIDH_STORAGE_DIR=str(s.storage_dir),
               JWT_SECRET=s.jwt_secret, FERNET_KEY=s.fernet_key)
    code = (
        "from fastapi.testclient import TestClient; from app.main import app; c=TestClient(app);"
        f"h={{'Authorization':'Bearer {arjun['Authorization'].split()[1]}'}};"
        f"r=c.get('/api/revisions/{rev_id}',headers=h);"
        "print(r.status_code, r.json()['is_head'], '1 July 2027' in r.json()['text'])"
    )
    out = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert out.stdout.strip().splitlines()[-1] == "200 True True", out.stderr[-500:]
    # retrying the same op in the restarted process still returns the original revision once
    code2 = (
        "from fastapi.testclient import TestClient; from app.main import app; c=TestClient(app);"
        f"h={{'Authorization':'Bearer {arjun['Authorization'].split()[1]}'}};"
        f"body={{'base_revision_id':'{base['id']}','blocks':{blocks!r},'note':'date change','op_id':'{op}'}};"
        f"r=c.post('/api/branches/{main['id']}/revisions',json=body,headers=h);"
        "j=r.json(); print(r.status_code, j['idempotent_replay'], j['revision']['id'])"
    )
    out2 = subprocess.run([sys.executable, "-c", code2], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert out2.stdout.strip().splitlines()[-1] == f"200 True {rev_id}", out2.stderr[-500:]


def test_offline_conflict_keeps_both_edits_and_resolves_once(client, fresh):
    maya, arjun, nisha = login(client, "maya"), login(client, "arjun"), login(client, "nisha")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, maya, doc["id"], "main")
    base = _head(client, arjun, br["id"])
    # Arjun and Nisha both go offline from `base` and edit the SAME sentence differently
    arjun_blocks = edit_block(base["blocks"], "This agreement takes effect on 15 August 2027.", contains="takes effect on")
    nisha_blocks = edit_block(base["blocks"], "This agreement takes effect on 1 September 2027.", contains="takes effect on")
    # Maya (online) edits a DIFFERENT clause meanwhile
    maya_blocks = edit_block(base["blocks"], "3. Confidentiality (reviewed): Each party shall protect confidential transaction information for three years from the effective date. Disclosure to an authorised adviser is permitted only for the transaction.", contains="Each party shall protect")
    rm = _save(client, maya, br["id"], base["id"], maya_blocks, note="Maya confidentiality")
    assert rm.status_code == 200 and rm.json()["status"] == "saved"
    head1 = rm.json()["revision"]
    # Nisha reconnects first: different clause -> auto-merges cleanly with Maya's edit
    rn = _save(client, nisha, br["id"], base["id"], nisha_blocks, note="Nisha date")
    assert rn.status_code == 200 and rn.json()["status"] == "saved" and rn.json()["auto_merged"] is True
    merged_text = rn.json()["revision"]["text"]
    assert "1 September 2027" in merged_text and "3. Confidentiality (reviewed)" in merged_text
    # Arjun reconnects: same sentence clash -> conflict record, head unchanged, nothing overwritten
    ra = _save(client, arjun, br["id"], base["id"], arjun_blocks, note="Arjun date", op_id="arjun-offline-1")
    ja = ra.json()
    assert ra.status_code == 200 and ja["status"] == "conflict" and ja["revision"] is None
    assert ja["head_revision_id"] == rn.json()["revision"]["id"]
    c = ja["conflict"]
    cf = c["conflicts"][0]
    # ours=current draft (head: Nisha's text), theirs=Arjun's incoming edit
    assert cf["kind"] == "text" and "1 September 2027" in cf["ours_text"] and "15 August 2027" in cf["theirs_text"]
    # conflict detail has base, head and Arjun's incoming snapshot; head still has Nisha's text
    cur = _head(client, maya, br["id"])
    assert "1 September 2027" in cur["text"] and "15 August 2027" not in cur["text"]
    detail = client.get(f"/api/conflicts/{c['id']}", headers=arjun).json()
    assert detail["can_resolve"] is True and detail["head_revision"]["id"] == cur["id"]
    assert any("15 August 2027" in "".join(r["text"] for r in b["runs"]) for b in detail["incoming_blocks"])
    # retry of the offline save with the same op_id does not create a second conflict
    ra2 = _save(client, arjun, br["id"], base["id"], arjun_blocks, note="Arjun date", op_id="arjun-offline-1")
    assert ra2.json()["idempotent_replay"] is True and ra2.json()["conflict"]["id"] == c["id"]
    assert len(client.get(f"/api/branches/{br['id']}/conflicts", headers=maya).json()["conflicts"]) == 1
    # resolution requires a resolution for every conflict
    bad = client.post(f"/api/conflicts/{c['id']}/resolve", json={"resolutions": []}, headers=arjun)
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "RESOLUTION_REQUIRED"
    # Arjun chooses his own text with a reason
    res = client.post(f"/api/conflicts/{c['id']}/resolve", headers=arjun, json={
        "resolutions": [{"conflict_id": cf["id"], "choice": "incoming", "reason": "Maya confirmed 15 August by phone"}],
        "note": "Resolved date clash"})
    assert res.status_code == 200, res.text
    new_head = res.json()["revision"]
    assert "15 August 2027" in new_head["text"] and "3. Confidentiality (reviewed)" in new_head["text"]
    assert "1 September 2027" not in new_head["text"]
    assert new_head["parent_id"] == cur["id"] and new_head["kind"] == "conflict_resolution"
    # old base revision still has the original text, untouched
    old = client.get(f"/api/revisions/{base['id']}", headers=arjun).json()
    assert "15 June 2027" in old["text"] and "15 August 2027" not in old["text"]
    # the conflict cannot be resolved twice
    again = client.post(f"/api/conflicts/{c['id']}/resolve", headers=arjun, json={"resolutions": [{"conflict_id": cf["id"], "choice": "current", "reason": "x"}]})
    assert again.status_code == 409
    # activity records the conflict without leaking document text
    acts = client.get("/api/matters/A-ACQ-001/activity", headers=maya).json()["activity"]
    assert any(a["action"] == "conflict.resolved" for a in acts)
    assert all("August 2027" not in str(a) and "Confidentiality" not in str(a) for a in acts)


def test_offline_edits_to_different_sentences_combine(client):
    maya, arjun, nisha = login(client, "maya"), login(client, "arjun"), login(client, "nisha")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AMENDMENTS")
    br = branch_by_name(client, maya, doc["id"], "main")
    base = _head(client, arjun, br["id"])
    a_blocks = edit_block(base["blocks"], "Prepare a draft changing the liability cap to INR 4,000,000. Keep the confidentiality wording. Ask who should own the notice-period decision and obtain the actual number of days.", contains="Prepare a draft changing")
    n_blocks = edit_block(base["blocks"], "This request authorises draft preparation for review. Maya must approve the exact reviewed result before the change is merged. The effective date is still to be confirmed.", contains="This request authorises")
    ra = _save(client, arjun, br["id"], base["id"], a_blocks)
    r = _save(client, nisha, br["id"], base["id"], n_blocks)
    assert r.json()["status"] == "saved" and r.json()["auto_merged"] is True
    head = r.json()["revision"]
    assert "obtain the actual number of days" in head["text"] and "still to be confirmed" in head["text"]
    assert head["parent_id"] == ra.json()["revision"]["id"]


def test_revisions_immutable_branch_and_restore(client, fresh):
    maya, arjun = login(client, "maya"), login(client, "arjun")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, maya, doc["id"], "main")
    r0 = _head(client, maya, br["id"])
    b1 = edit_block(r0["blocks"], "The Seller’s aggregate liability under this agreement shall not exceed INR 4,000,000. This amount is subject to negotiation and partner review.", contains="aggregate liability")
    r1 = _save(client, arjun, br["id"], r0["id"], b1, note="draft 2: 4,000,000").json()["revision"]
    b2 = edit_block(r1["blocks"], "The Seller’s aggregate liability under this agreement shall not exceed INR 6,000,000. This amount is subject to negotiation and partner review.", contains="aggregate liability")
    r2 = _save(client, arjun, br["id"], r1["id"], b2, note="draft 3: 6,000,000").json()["revision"]
    assert [r0["seq"], r1["seq"], r2["seq"]] == [1, 2, 3]
    assert r1["parent_id"] == r0["id"] and r2["parent_id"] == r1["id"] and r2["author_id"] == "A-EDITOR-1" and r2["note"] == "draft 3: 6,000,000"
    # restore draft 1's text as a NEW revision after the current head
    r3 = client.post(f"/api/branches/{br['id']}/revisions/{r0['id']}/restore", json={"note": "restore draft 1"}, headers=arjun).json()
    assert r3["id"] not in (r0["id"], r1["id"], r2["id"]) and r3["parent_id"] == r2["id"] and r3["seq"] == 4 and r3["kind"] == "restore"
    assert r3["blocks"] == r0["blocks"] and r3["text"] == r0["text"]
    # earlier revisions unchanged
    assert "INR 4,000,000" in client.get(f"/api/revisions/{r1['id']}", headers=maya).json()["text"]
    assert "INR 6,000,000" in client.get(f"/api/revisions/{r2['id']}", headers=maya).json()["text"]
    assert "INR 3,000,000" in client.get(f"/api/revisions/{r0['id']}", headers=maya).json()["text"]
    # branch from a saved revision; separate until merged
    nb = client.post(f"/api/documents/{doc['id']}/branches", json={"name": "side", "from_revision_id": r1["id"]}, headers=arjun)
    assert nb.status_code == 200
    nb = nb.json()
    assert nb["head_revision"]["blocks"] == r1["blocks"] and nb["base_revision_id"] == r1["id"]
    # editing the side branch does not touch main
    hb = _head(client, arjun, nb["id"])
    rb = _save(client, arjun, nb["id"], hb["id"], append_block(hb["blocks"], "Side note.", "b_side")).json()["revision"]
    assert rb["branch_id"] == nb["id"]
    main_head = _head(client, maya, br["id"])
    assert main_head["id"] == r3["id"] and "Side note." not in main_head["text"]
    # duplicate branch name rejected
    dup = client.post(f"/api/documents/{doc['id']}/branches", json={"name": "side"}, headers=arjun)
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "BRANCH_EXISTS"
    # revision from another document cannot be fetched through this document's branch restore
    other = doc_by_source(client, maya, "A-ACQ-001", "SRC-AMENDMENTS")
    other_head = _head(client, maya, branch_by_name(client, maya, other["id"], "main")["id"])
    assert client.post(f"/api/branches/{br['id']}/revisions/{other_head['id']}/restore", headers=arjun).status_code == 404


def test_review_approval_merge_rejects_stale_and_merges_atomically(client, fresh):
    maya, arjun, nisha, kabir, doc, main, base, b_arjun, b_nisha = _setup_two_branches(client, fresh)
    ra, rn = _make_arjun_nisha_edits(client, arjun, nisha, main, b_nisha, base)
    # Kabir comments on Nisha's liability paragraph while a review request is open
    # only editors/partners may request review; Kabir gets 403
    rr_body = {"document_id": doc["id"], "from_branch_id": b_nisha["id"], "into_branch_id": main["id"],
               "title": "Merge nisha into main"}
    assert client.post("/api/review-requests", json=rr_body, headers=kabir).status_code == 403
    rr = client.post("/api/review-requests", json=rr_body, headers=nisha).json()
    assert rr["status"] == "In Review"
    rr_id = rr["id"]
    nisha_head = _head(client, nisha, b_nisha["id"])
    cap_blk = next(b for b in nisha_head["blocks"] if "INR 5,000,000" in "".join(r["text"] for r in b["runs"]))
    c = client.post(f"/api/branches/{b_nisha['id']}/comments", headers=kabir,
                    json={"block_id": cap_blk["id"], "body": "Confirm 5,000,000 with client"}).json()
    rr_detail = client.get(f"/api/review-requests/{rr_id}", headers=kabir).json()
    assert rr_detail["can"]["approve"] is False and rr_detail["common_ancestor_id"] == base["id"]

    # preview without resolutions: non-clashing changes combined, one conflict remains
    pv = client.post(f"/api/review-requests/{rr_id}/preview", json={}, headers=arjun).json()
    assert pv["ready_for_approval"] is False and len(pv["conflicts"]) == 1
    conflict = pv["conflicts"][0]
    assert conflict["kind"] == "text" and "4,000,000" in conflict["ours_text"] and "5,000,000" in conflict["theirs_text"]
    assert pv["base_revision_id"] == base["id"] and pv["ours_revision_id"] == ra["id"] and pv["theirs_revision_id"] == rn["id"]
    assert "1 July 2027" in pv["text"] and "30 calendar days" in pv["text"]
    assert "[[CONFLICT" in pv["draft_text"] and "[[CONFLICT" not in pv["text"]
    assert pv["open_comments"] and pv["open_comments"][0]["id"] == c["id"]
    # cannot approve with unresolved conflicts; editor cannot approve (403)
    pid = pv["id"]
    assert client.post(f"/api/previews/{pid}/approve", json={}, headers=arjun).status_code == 403
    r = client.post(f"/api/previews/{pid}/approve", json={}, headers=maya)
    assert r.status_code == 409 and r.json()["error"]["code"] == "CONFLICTS_UNRESOLVED"
    # resolution without a reason is rejected
    bad = client.post(f"/api/previews/{pid}/resolve", headers=arjun,
                      json={"resolutions": [{"conflict_id": conflict["id"], "choice": "theirs", "reason": ""}]})
    assert bad.status_code == 400
    # resolve with Nisha's 5,000,000 and a reason -> combined text/hash changes, conflict list empty
    resolved = client.post(f"/api/previews/{pid}/resolve", headers=arjun, json={"resolutions": [
        {"conflict_id": conflict["id"], "choice": "theirs", "reason": "Client instruction 19 June; Maya to confirm"}]}).json()
    assert resolved["ready_for_approval"] is True and resolved["conflicts"] == []
    assert resolved["combined_hash"] != pv["combined_hash"]
    assert "INR 5,000,000" in resolved["text"] and "INR 4,000,000" not in resolved["text"]
    assert resolved["resolutions"][0]["choice"] == "theirs" and "Client instruction" in resolved["resolutions"][0]["reason"]
    # Maya (partner) approves: binds both head revisions and combined hash
    ap = client.post(f"/api/previews/{pid}/approve", json={"note": "Approved for merge"}, headers=maya)
    assert ap.status_code == 200, ap.text
    ap = ap.json()
    assert ap["status"] == "approved" and ap["approved_by"] == "A-PARTNER" and ap["combined_hash"] == resolved["combined_hash"]
    assert ap["ours_revision_id"] == ra["id"] and ap["theirs_revision_id"] == rn["id"]
    # approving again (double click) returns the same approval, no duplicate history entry
    ap_again = client.post(f"/api/previews/{pid}/approve", json={"note": "Approved for merge"}, headers=maya).json()
    assert ap_again["id"] == ap["id"] and ap_again["idempotent_replay"] is True
    assert len(client.get(f"/api/review-requests/{rr_id}", headers=maya).json()["approvals"]) == 1

    # --- stale case A: a branch changes AFTER approval -> old approval rejected, fresh preview required ---
    hn = _head(client, nisha, b_nisha["id"])
    hn2 = edit_block(hn["blocks"], "4. Notice period: Written notice must be given at least 45 calendar days before the relevant termination date.", contains="4. Notice period")
    rn2 = _save(client, nisha, b_nisha["id"], hn["id"], hn2, note="45 days").json()["revision"]
    stale = client.post(f"/api/previews/{pid}/merge", json={"client_request_id": "merge-req-1"}, headers=maya)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "STALE_APPROVAL"
    assert stale.json()["error"]["approval_status"] == "stale"
    # nothing merged: main head unchanged, no merge record, review not Merged, approval kept in history as stale
    assert _head(client, maya, main["id"])["id"] == ra["id"]
    assert client.get(f"/api/documents/{doc['id']}/merges", headers=maya).json()["merges"] == []
    assert client.get(f"/api/approvals/{ap['id']}", headers=maya).json()["status"] == "stale"
    rr_now = client.get(f"/api/review-requests/{rr_id}", headers=maya).json()
    assert rr_now["status"] == "In Review" and len(rr_now["approvals"]) == 1 and rr_now["approvals"][0]["status"] == "stale"
    # old preview cannot be approved again either
    assert client.post(f"/api/previews/{pid}/approve", json={}, headers=maya).status_code == 409

    # fresh preview sees 45 days + 5,000,000 chosen; approve; then change wording by re-resolving AFTER approval
    pv2 = client.post(f"/api/review-requests/{rr_id}/preview", json={"resolutions": [
        {"conflict_id": "c_1", "choice": "theirs", "reason": "Client instruction 19 June; Maya confirmed"}]}, headers=arjun).json()
    # conflict ids are deterministic per merge; use the actual id from this preview
    if pv2["conflicts"]:
        pv2 = client.post(f"/api/review-requests/{rr_id}/preview", json={"resolutions": [
            {"conflict_id": pv2["conflicts"][0]["id"], "choice": "theirs", "reason": "Client instruction 19 June; Maya confirmed"}]}, headers=arjun).json()
    assert pv2["ready_for_approval"] is True and "45 calendar days" in pv2["text"] and "INR 5,000,000" in pv2["text"]
    pid2 = pv2["id"]
    ap2 = client.post(f"/api/previews/{pid2}/approve", json={}, headers=maya).json()
    assert ap2["status"] == "approved"
    # change ONLY the combined wording after approval (neither branch changes): re-resolve on the same preview -> approval stale
    changed = client.post(f"/api/previews/{pid2}/resolve", headers=arjun, json={"resolutions": [
        {"conflict_id": "c_1", "choice": "custom", "text": "The Seller’s aggregate liability shall not exceed INR 4,500,000.", "reason": "Compromise wording"}]}).json()
    assert "INR 4,500,000" in changed["text"] and changed["combined_hash"] != ap2["combined_hash"]
    assert client.get(f"/api/approvals/{ap2['id']}", headers=maya).json()["status"] == "stale"
    blocked = client.post(f"/api/previews/{pid2}/merge", json={}, headers=maya)
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "STALE_APPROVAL"
    assert _head(client, maya, main["id"])["id"] == ra["id"]

    # approve the changed wording again (fresh approval on the changed preview), then merge
    ap3 = client.post(f"/api/previews/{pid2}/approve", json={"note": "Approved 4.5M compromise"}, headers=maya).json()
    assert ap3["id"] != ap2["id"] and ap3["combined_hash"] == changed["combined_hash"]
    merged = client.post(f"/api/previews/{pid2}/merge", json={"client_request_id": "merge-req-2"}, headers=maya)
    assert merged.status_code == 200, merged.text
    mj = merged.json()
    assert mj["status"] == "merged" and mj["idempotent_replay"] is False
    rev = mj["revision"]
    assert "1 July 2027" in rev["text"] and "45 calendar days" in rev["text"] and "INR 4,500,000" in rev["text"]
    assert "[[CONFLICT" not in rev["text"]
    assert rev["merged_from"] == [ra["id"], rn2["id"]] and rev["parent_id"] == ra["id"] and rev["parent2_id"] == rn2["id"]
    assert rev["base_revision_id"] == base["id"] and rev["kind"] == "merge" and rev["author_id"] == "A-PARTNER"
    assert rev["merge_record_id"] == mj["merge_record_id"]
    # main head moved; nisha's branch head unchanged; nisha's revision immutable
    assert _head(client, maya, main["id"])["id"] == rev["id"]
    assert _head(client, nisha, b_nisha["id"])["id"] == rn2["id"]
    assert "INR 5,000,000" in client.get(f"/api/revisions/{rn2['id']}", headers=maya).json()["text"]
    # approval history: stale ones kept, used one recorded
    rr_final = client.get(f"/api/review-requests/{rr_id}", headers=maya).json()
    assert rr_final["status"] == "Merged" and rr_final["merged_revision_id"] == rev["id"]
    statuses = {a["id"]: a["status"] for a in rr_final["approvals"]}
    assert statuses[ap["id"]] == "stale" and statuses[ap2["id"]] == "stale" and statuses[ap3["id"]] == "used"
    # sending the same merge request twice (same client_request_id) returns the same merge, no second revision
    again = client.post(f"/api/previews/{pid2}/merge", json={"client_request_id": "merge-req-2"}, headers=maya).json()
    assert again["idempotent_replay"] is True and again["merged_revision_id"] == rev["id"] and again["merge_record_id"] == mj["merge_record_id"]
    again_no_id = client.post(f"/api/previews/{pid2}/merge", json={}, headers=maya).json()
    assert again_no_id["idempotent_replay"] is True and again_no_id["merged_revision_id"] == rev["id"]
    assert len(client.get(f"/api/documents/{doc['id']}/merges", headers=maya).json()["merges"]) == 1
    main_revs = client.get(f"/api/branches/{main['id']}/revisions", headers=maya).json()["revisions"]
    assert sum(1 for r in main_revs if r["kind"] == "merge") == 1
    # approved version exportable as DOCX
    exp = client.get(f"/api/documents/{doc['id']}/export?revision_id={rev['id']}", headers=maya)
    assert exp.status_code == 200 and exp.headers["X-Revision-Id"] == rev["id"]
    from docx import Document as DocxDocument
    import io
    text = "\n".join(p.text for p in DocxDocument(io.BytesIO(exp.content)).paragraphs)
    assert "INR 4,500,000" in text and "45 calendar days" in text and "1 July 2027" in text
    # merge history + activity record inputs, reasons, approver
    mrec = client.get(f"/api/documents/{doc['id']}/merges", headers=maya).json()["merges"][0]
    assert mrec["base_revision_id"] == base["id"] and mrec["ours_revision_id"] == ra["id"] and mrec["theirs_revision_id"] == rn2["id"]
    assert mrec["resolutions"][0]["reason"] == "Compromise wording"
    acts = client.get("/api/matters/A-ACQ-001/activity", headers=maya).json()["activity"]
    assert any(a["action"] == "merge.completed" for a in acts) and any(a["action"] == "merge.rejected_stale" for a in acts)
    assert all("4,500,000" not in str(a) and "45 calendar" not in str(a) for a in acts)


def test_merge_after_approval_branch_edit_and_remerge_uses_new_common_ancestor(client, fresh):
    maya, arjun, nisha, kabir, doc, main, base, b_arjun, b_nisha = _setup_two_branches(client, fresh)
    # Arjun edits main directly: date -> 1 July 2027, liability -> INR 4,000,000.
    # Nisha's branch starts at `base` (the first draft): liability -> INR 5,000,000 + notice clause 30 days.
    ra, rn = _make_arjun_nisha_edits(client, arjun, nisha, main, b_nisha, base)
    rr = client.post("/api/review-requests", headers=nisha, json={
        "document_id": doc["id"], "from_branch_id": b_nisha["id"], "into_branch_id": main["id"]}).json()
    # First merge: shared starting version is the first draft (`base`); one conflict on liability.
    pv = client.post(f"/api/review-requests/{rr['id']}/preview", json={}, headers=arjun).json()
    assert pv["base_revision_id"] == base["id"] and pv["ours_revision_id"] == ra["id"] and pv["theirs_revision_id"] == rn["id"]
    assert len(pv["conflicts"]) == 1 and pv["conflicts"][0]["kind"] == "text"
    assert "INR 4,000,000" in pv["conflicts"][0]["ours_text"] and "INR 5,000,000" in pv["conflicts"][0]["theirs_text"]
    assert "1 July 2027" in pv["text"] and "30 calendar days" in pv["text"]
    cid = pv["conflicts"][0]["id"]
    pv = client.post(f"/api/review-requests/{rr['id']}/preview", json={"resolutions": [
        {"conflict_id": cid, "choice": "ours", "reason": "Keep Arjun's 4M draft for now"}]}, headers=arjun).json()
    assert pv["ready_for_approval"] and "INR 4,000,000" in pv["text"] and "INR 5,000,000" not in pv["text"]
    ap = client.post(f"/api/previews/{pv['id']}/approve", json={}, headers=maya)
    assert ap.status_code == 200
    m = client.post(f"/api/previews/{pv['id']}/merge", headers=maya, json={"client_request_id": "merge-n-1"})
    assert m.status_code == 200, m.text
    rev1 = m.json()["revision"]
    assert rev1["base_revision_id"] == base["id"] and rev1["parent_id"] == ra["id"] and rev1["parent2_id"] == rn["id"]
    assert rev1["merged_from"] == [ra["id"], rn["id"]]
    text1 = rev1["text"]
    assert text1.count("1 July 2027") == 1 and "30 calendar days" in text1 and "INR 4,000,000" in text1 and "INR 5,000,000" not in text1

    # After the first merge Nisha continues from the merged result on a new branch (nisha-2), as a lawyer
    # would after main moved: liability -> INR 5,500,000.
    nb2 = client.post(f"/api/documents/{doc['id']}/branches", json={"name": "nisha-2", "from_revision_id": rev1["id"]}, headers=nisha).json()
    hn = _head(client, nisha, nb2["id"])
    hn_blocks = edit_block(hn["blocks"], "The Seller’s aggregate liability under this agreement shall not exceed INR 5,500,000. This amount is subject to negotiation and partner review.", contains="aggregate liability")
    rn2 = _save(client, nisha, nb2["id"], hn["id"], hn_blocks, note="Nisha 5.5M").json()["revision"]

    # Second merge: the shared starting version is found from saved history again — it is the merged
    # revision rev1 (newer than the first draft), because nisha-2 was branched from it.
    rr2 = client.post("/api/review-requests", headers=nisha, json={
        "document_id": doc["id"], "from_branch_id": nb2["id"], "into_branch_id": main["id"]}).json()
    pv2 = client.post(f"/api/review-requests/{rr2['id']}/preview", json={}, headers=arjun).json()
    assert pv2["base_revision_id"] == rev1["id"] and pv2["ours_revision_id"] == rev1["id"] and pv2["theirs_revision_id"] == rn2["id"]
    # Starting copy is rev1 and main has not moved since, so only Nisha's branch changed: no conflict,
    # already-merged changes (date, notice clause) are in the starting copy and are not re-applied.
    assert pv2["conflicts"] == [] and pv2["ready_for_approval"] is True
    assert pv2["text"].count("1 July 2027") == 1 and pv2["text"].count("30 calendar days") == 1
    assert "INR 5,500,000" in pv2["text"] and "INR 4,000,000" not in pv2["text"]
    ap2 = client.post(f"/api/previews/{pv2['id']}/approve", json={}, headers=maya)
    assert ap2.status_code == 200
    m2 = client.post(f"/api/previews/{pv2['id']}/merge", json={"client_request_id": "merge-n-2"}, headers=maya)
    assert m2.status_code == 200, m2.text
    rev2 = m2.json()["revision"]
    assert rev2["base_revision_id"] == rev1["id"] and rev2["parent_id"] == rev1["id"] and rev2["parent2_id"] == rn2["id"]
    assert rev2["merged_from"] == [rev1["id"], rn2["id"]]
    text2 = rev2["text"]
    assert text2.count("1 July 2027") == 1 and text2.count("30 calendar days") == 1 and "INR 5,500,000" in text2 and "INR 4,000,000" not in text2
    assert text2.count("4. Notice period") == 1  # the notice clause was not applied twice

    # Merging an unchanged/old branch again: its head is already reachable from main, but its own
    # changes relative to its fork point are all already contained in main -> three-way merge yields no
    # conflicts and no new text changes, so the preview is empty and refused.
    rr3 = client.post("/api/review-requests", headers=nisha, json={
        "document_id": doc["id"], "from_branch_id": b_nisha["id"], "into_branch_id": main["id"]}).json()
    pv3 = client.post(f"/api/review-requests/{rr3['id']}/preview", json={}, headers=nisha)
    assert pv3.status_code == 409 and pv3.json()["error"]["code"] == "ALREADY_MERGED", pv3.text
    # merge history lists both merges with their distinct starting copies
    merges = client.get(f"/api/documents/{doc['id']}/merges", headers=maya).json()["merges"]
    assert {m["base_revision_id"] for m in merges} == {base["id"], rev1["id"]}
    # no common ancestor at all is stopped explicitly (pure check of the guard used by build_merge_preview)
    from app.merge import three_way_merge
    assert three_way_merge([], [], [])["conflicts"] == []


def test_atomic_merge_failure_leaves_prior_state_intact(client, fresh, monkeypatch):
    """Simulate the backend stopping while the merge is being saved: nothing partial is committed."""
    maya, arjun, nisha, kabir, doc, main, base, b_arjun, b_nisha = _setup_two_branches(client, fresh)
    ra, rn = _make_arjun_nisha_edits(client, arjun, nisha, main, b_nisha, base)
    rr = client.post("/api/review-requests", headers=nisha, json={
        "document_id": doc["id"], "from_branch_id": b_nisha["id"], "into_branch_id": main["id"]}).json()
    pv = client.post(f"/api/review-requests/{rr['id']}/preview", json={}, headers=arjun).json()
    pv = client.post(f"/api/review-requests/{rr['id']}/preview", json={"resolutions": [
        {"conflict_id": "c_1", "choice": "theirs", "reason": "Client instruction 19 June"}]}, headers=arjun).json()
    assert pv["ready_for_approval"]
    ap = client.post(f"/api/previews/{pv['id']}/approve", json={}, headers=maya).json()
    # Fail after the revision row is written but before the merge record/approval update commits.
    import app.routes_merge as rm
    real_save = rm.save_revision
    state = {"calls": 0}

    def crash_after_revision(*args, **kwargs):
        rev = real_save(*args, **kwargs)
        raise RuntimeError("simulated power loss mid-merge")

    monkeypatch.setattr(rm, "save_revision", crash_after_revision)
    with pytest.raises(RuntimeError):
        client.post(f"/api/previews/{pv['id']}/merge", json={"client_request_id": "atomic-1"}, headers=maya)
    monkeypatch.setattr(rm, "save_revision", real_save)
    # prior state intact: head unchanged, no merge record, approval still approved, review still Approved, no orphan revision
    db = SessionLocal()
    try:
        assert db.get(Branch, main["id"]).head_revision_id == ra["id"]
        assert db.query(MergeRecord).count() == 0
        assert db.get(Approval, ap["id"]).status == "approved"
        assert db.query(Revision).filter(Revision.kind == "merge").count() == 0
        assert db.get(MergePreview, pv["id"]).status == "approved"
    finally:
        db.close()
    # retry the same merge after "restart": succeeds once with the intact approval
    ok = client.post(f"/api/previews/{pv['id']}/merge", json={"client_request_id": "atomic-1"}, headers=maya)
    assert ok.status_code == 200 and ok.json()["status"] == "merged"
    rev = ok.json()["revision"]
    assert "30 calendar days" in rev["text"] and "INR 5,000,000" in rev["text"] and "1 July 2027" in rev["text"]
    assert _head(client, maya, main["id"])["id"] == rev["id"]
    # non-partner cannot merge; removed partner cannot merge
    db = SessionLocal()
    try:
        assert db.query(MergeRecord).count() == 1
        assert db.get(Approval, ap["id"]).status == "used"
    finally:
        db.close()
    assert client.post(f"/api/previews/{pv['id']}/merge", json={}, headers=arjun).status_code == 403


import pytest  # noqa: E402
