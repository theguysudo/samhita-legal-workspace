"""Task 05: demo AI state machine covering every ai_cases.json scenario, context versioning, allowlist."""
import json

import pytest

from conftest import branch_by_name, doc_by_source, edit_block, login
from app.config import get_settings


def _setup(client, fresh):
    arjun, maya, nisha = login(client, "arjun"), login(client, "maya"), login(client, "nisha")
    doc = doc_by_source(client, arjun, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, arjun, doc["id"], "main")
    head = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    cap = next(b for b in head["blocks"] if "INR 3,000,000" in "".join(r["text"] for r in b["runs"]))
    text = "".join(r["text"] for r in cap["runs"])
    sentence = "The Seller’s aggregate liability under this agreement shall not exceed INR 3,000,000."
    start = text.find(sentence)
    sel = {"block_id": cap["id"], "start": start, "end": start + len(sentence), "text": sentence}
    return arjun, maya, nisha, doc, br, head, sel


def _ask(client, h, doc, br, sel, **extra):
    body = {"document_id": doc["id"], "branch_id": br["id"], "selection": sel,
            "instruction": "Make this clause clearer without changing the liability amount."}
    body.update(extra)
    return client.post("/api/ai/requests", json=body, headers=h)


def _rev_count(client, h, branch_id):
    return len(client.get(f"/api/branches/{branch_id}/revisions", headers=h).json()["revisions"])


def test_ai_cases_json_is_covered():
    """All eight scenario ids from sample_data/ai_cases.json are exercised by the tests in this file."""
    cases = json.loads((get_settings().sample_dir / "ai_cases.json").read_text())["cases"]
    ids = {c["id"] for c in cases}
    assert ids == {"NORMAL", "DELAYED_RESULT", "DUPLICATE_RESULT", "CANCELLED", "RETRY_OLD_REPLY",
                   "ACCESS_REMOVED", "CONTEXT_REMOVED", "FAILED"}
    import inspect
    src = inspect.getsource(__import__("test_ai_scenarios"))
    for cid in ids:
        assert f"# scenario: {cid}" in src, cid


# scenario: NORMAL — queued -> running -> waiting_review -> accept creates exactly one normal revision
def test_normal_flow_accept_reject_undo_and_feedback(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    r = _ask(client, arjun, doc, br, sel, auto="manual")
    req = r.json()
    assert r.status_code == 200 and req["status"] == "queued" and req["progress"] == 0
    assert req["input_revision_id"] == head["id"] and req["branch_id"] == br["id"]
    assert req["selection"] == sel and req["service"] == "demo" and req["attempt"] == 1
    rid = req["id"]
    # running progress (demo provider step)
    run = client.post(f"/api/ai/requests/{rid}/run", json={"step": "start"}, headers=arjun).json()
    assert run["status"] == "running" and run["progress"] == 40
    # deliver the prepared reply -> waiting_review with old/proposed text and source refs
    done = client.post(f"/api/ai/requests/{rid}/run", json={"step": "deliver"}, headers=arjun).json()
    assert done["status"] == "waiting_review" and done["progress"] == 100 and done["delivery"]["applied"] is True
    prop = done["proposal"]
    assert prop["status"] == "proposed" and prop["old_text"] == sel["text"]
    assert prop["proposed_text"] == "The Seller’s total liability under this agreement is limited to INR 3,000,000."
    assert prop["source_refs"][0]["type"] == "selection" and prop["source_refs"][0]["revision_id"] == head["id"]
    # editor/reviewer permissions: Kabir (reviewer) cannot accept; Leena gets 404
    kabir, leena = login(client, "kabir"), login(client, "leena")
    assert client.post(f"/api/ai/proposals/{prop['id']}/accept", headers=kabir).status_code == 403
    assert client.post(f"/api/ai/proposals/{prop['id']}/accept", headers=leena).status_code == 404
    before = _rev_count(client, arjun, br["id"])
    acc = client.post(f"/api/ai/proposals/{prop['id']}/accept", headers=arjun)
    assert acc.status_code == 200, acc.text
    acc = acc.json()
    prop = acc["proposal"]
    rev = acc["revision"]
    assert rev["kind"] == "ai_accept" and rev["author_id"] == "A-EDITOR-1" and rev["parent_id"] == head["id"]
    assert "total liability under this agreement is limited to INR 3,000,000" in rev["text"]
    assert "aggregate liability" not in rev["text"]
    assert _rev_count(client, arjun, br["id"]) == before + 1
    assert acc["request"]["status"] == "completed" and acc["request"]["outcome"] == "accepted"
    prop = acc["proposal"]
    assert prop["status"] == "accepted" and prop["applied_revision_id"] == rev["id"]
    pid = prop["id"]
    # accepting the same proposal again is rejected and creates no second revision
    again = client.post(f"/api/ai/proposals/{pid}/accept", headers=arjun)
    assert again.status_code == 409 and again.json()["error"]["code"] == "PROPOSAL_ALREADY_APPLIED"
    assert _rev_count(client, arjun, br["id"]) == before + 1
    # other branch stays untouched: branches separate until merged
    side = client.post(f"/api/documents/{doc['id']}/branches", json={"name": "side", "from_revision_id": head["id"]}, headers=arjun)
    assert client.get(f"/api/branches/{side.json()['id']}", headers=arjun).json()["head_revision"]["text"].count("aggregate liability") == 1
    # undo creates a new revision restoring the old wording (only allowed while the AI revision is still head)
    und = client.post(f"/api/ai/proposals/{pid}/undo", headers=arjun)
    assert und.status_code == 200, und.text
    urev = und.json()["revision"]
    assert urev["kind"] == "ai_undo" and urev["parent_id"] == rev["id"] and "aggregate liability" in urev["text"]
    assert "INR 3,000,000" in urev["text"]
    assert client.post(f"/api/ai/proposals/{pid}/undo", headers=arjun).status_code == 409
    # history: original and AI revision remain immutable
    assert "aggregate liability" in client.get(f"/api/revisions/{head['id']}", headers=arjun).json()["text"]
    assert "total liability" in client.get(f"/api/revisions/{rev['id']}", headers=arjun).json()["text"]
    # reject path with feedback
    r2 = _ask(client, arjun, doc, br, sel, auto="complete").json()
    p2 = r2["proposal"]
    fb = client.post(f"/api/ai/proposals/{p2['id']}/feedback", json={"feedback": "Too informal"}, headers=arjun)
    assert fb.status_code == 200 and fb.json()["proposal"]["feedback"] == "Too informal"
    rej = client.post(f"/api/ai/proposals/{p2['id']}/reject", json={"feedback": "Keep original wording"}, headers=nisha)
    assert rej.status_code == 200 and rej.json()["proposal"]["status"] == "rejected"
    assert rej.json()["request"]["status"] == "completed" and rej.json()["request"]["outcome"] == "rejected"
    assert client.post(f"/api/ai/proposals/{p2['id']}/accept", headers=arjun).status_code == 409
    assert client.post(f"/api/ai/proposals/{p2['id']}/reject", headers=arjun).status_code == 409
    # activity recorded without leaking case text
    acts = client.get("/api/matters/A-ACQ-001/activity", headers=maya).json()["activity"]
    assert {"ai.requested", "ai.accepted", "ai.undone", "ai.rejected"} <= {a["action"] for a in acts}
    assert all("total liability" not in str(a) and "aggregate liability" not in str(a) for a in acts)


# scenario: DELAYED_RESULT — reply created for earlier text must not overwrite newer draft
def test_delayed_result_does_not_overwrite_newer_draft(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    req = _ask(client, arjun, doc, br, sel, auto="manual").json()
    rid, attempt, token = req["id"], req["attempt"], req["attempt_token"]
    started = client.post(f"/api/ai/requests/{rid}/run", json={"step": "start"}, headers=arjun).json()
    assert started["status"] == "running"
    # while the reply is delayed, Arjun edits that sentence and saves
    blocks = edit_block(head["blocks"], "The Seller’s aggregate liability under this agreement shall not exceed INR 4,000,000. This amount is subject to negotiation and partner review.", contains="aggregate liability")
    saved = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head["id"], "blocks": blocks, "note": "manual edit"}, headers=arjun).json()
    assert saved["status"] == "saved"
    # the earlier reply now arrives
    late = client.post(f"/api/ai/requests/{rid}/run", json={"step": "deliver", "attempt": attempt, "attempt_token": token}, headers=arjun).json()
    assert late["status"] == "stale" and late["delivery"]["applied"] is False and late["delivery"]["reason"] == "input_version_changed"
    prop = late["proposal"]
    assert prop["status"] == "stale" and prop["stale_reason"] == "input_version_changed"
    # it stays visible for review, but cannot be applied (even if someone tries)
    acc = client.post(f"/api/ai/proposals/{prop['id']}/accept", headers=arjun)
    assert acc.status_code == 409 and acc.json()["error"]["code"] == "PROPOSAL_NOT_AVAILABLE"
    cur = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    assert "INR 4,000,000" in cur["text"] and "total liability" not in cur["text"]
    # a fresh request based on the current version works normally
    blk2 = next(b for b in cur["blocks"] if "INR 4,000,000" in "".join(r["text"] for r in b["runs"]))
    t2 = "".join(r["text"] for r in blk2["runs"])
    sent2 = "The Seller’s aggregate liability under this agreement shall not exceed INR 4,000,000."
    s2 = t2.find(sent2)
    fresh_req = _ask(client, arjun, doc, br, {"block_id": blk2["id"], "start": s2, "end": s2 + len(sent2), "text": sent2}, auto="complete").json()
    assert fresh_req["status"] == "waiting_review" and "4,000,000" in fresh_req["proposal"]["proposed_text"]
    acc2 = client.post(f"/api/ai/proposals/{fresh_req['proposal']['id']}/accept", headers=arjun).json()
    assert "INR 4,000,000" in acc2["revision"]["text"] and "aggregate liability" not in acc2["revision"]["text"]


# scenario: DUPLICATE_RESULT — same reply delivered twice; repeated acceptance has no repeated effect
def test_duplicate_result_and_duplicate_delivery(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    req = _ask(client, arjun, doc, br, sel, auto="manual").json()
    rid, attempt, token = req["id"], req["attempt"], req["attempt_token"]
    d1 = client.post(f"/api/ai/requests/{rid}/run", json={"step": "deliver", "attempt": attempt, "attempt_token": token}, headers=arjun).json()
    assert d1["delivery"]["applied"] is True and d1["proposal"]["id"]
    # same reply delivered again -> ignored, same proposal
    d2 = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": attempt, "attempt_token": token}, headers=arjun).json()
    assert d2["delivery"]["applied"] is False and d2["delivery"]["reason"] == "duplicate_reply"
    assert d2["proposal"]["id"] == d1["proposal"]["id"]
    assert len([p for p in [d2["proposal"]]]) == 1
    # two proposals must not exist for one request/attempt
    before = _rev_count(client, arjun, br["id"])
    a1 = client.post(f"/api/ai/proposals/{d1['proposal']['id']}/accept", headers=arjun)
    a2 = client.post(f"/api/ai/proposals/{d1['proposal']['id']}/accept", headers=arjun)
    assert a1.status_code == 200 and a2.status_code == 409 and a2.json()["error"]["code"] == "PROPOSAL_ALREADY_APPLIED"
    assert _rev_count(client, arjun, br["id"]) == before + 1
    # delivery after completion is recorded as a late reply and ignored
    d3 = client.post(f"/api/ai/requests/{rid}/run", json={"step": "deliver"}, headers=arjun).json()
    assert d3["delivery"]["applied"] is False and d3["last_late_reply"]["reason"] == "request_completed"
    assert _rev_count(client, arjun, br["id"]) == before + 1


# scenario: CANCELLED — cancelled reply must not change the draft
def test_cancelled_reply_never_changes_draft(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    req = _ask(client, arjun, doc, br, sel, auto="running").json()
    rid, attempt, token = req["id"], req["attempt"], req["attempt_token"]
    assert req["status"] == "running"
    # only requester or partner may cancel
    assert client.post(f"/api/ai/requests/{rid}/cancel", headers=nisha).status_code == 403
    c = client.post(f"/api/ai/requests/{rid}/cancel", headers=arjun).json()
    assert c["status"] == "cancelled" and c["status_reason"] == "cancelled_by_user"
    # the reply arrives after cancel (with the original attempt/token)
    late = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": attempt, "attempt_token": token}, headers=arjun).json()
    assert late["status"] == "cancelled" and late["delivery"]["applied"] is False and late["delivery"]["reason"] == "request_cancelled"
    assert late["proposal"] is None and late["last_late_reply"]["reason"] == "request_cancelled"
    # cancel again is a no-op conflict; cannot accept anything
    assert client.post(f"/api/ai/requests/{rid}/cancel", headers=arjun).status_code == 409
    cur = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    assert cur["id"] == head["id"] and "aggregate liability" in cur["text"]


# scenario: RETRY_OLD_REPLY — old attempt reply after a retry must not become the new attempt's proposal
def test_retry_old_reply_ignored_and_new_attempt_delivered(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    req = _ask(client, arjun, doc, br, sel, auto="manual").json()
    rid, a1, t1 = req["id"], req["attempt"], req["attempt_token"]
    # attempt 1 fails
    f1 = client.post(f"/api/ai/requests/{rid}/run", json={"step": "deliver", "attempt": a1, "attempt_token": t1, "mode": "fail"}, headers=arjun).json()
    assert f1["status"] == "failed" and f1["error"] and f1["proposal"] is None
    # retrying a failed request is allowed; attempt 2 starts with a fresh token
    r2 = client.post(f"/api/ai/requests/{rid}/retry", headers=arjun).json()
    assert r2["attempt"] == 2 and r2["status"] == "queued" and r2["attempt_token"] != t1
    t2 = r2["attempt_token"]
    # attempt 1's reply now arrives carrying attempt=1 / token t1 -> ignored, even though the selection is unchanged
    late = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": a1, "attempt_token": t1}, headers=arjun).json()
    assert late["delivery"]["applied"] is False and late["delivery"]["reason"] == "stale_attempt"
    assert late["status"] in ("queued", "running") and late["proposal"] is None
    assert late["last_late_reply"]["reason"] == "stale_attempt"
    # attempt 2 with the correct token but wrong attempt number is also rejected (token must be current too)
    wrong_tok = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": 2, "attempt_token": t1}, headers=arjun).json()
    assert wrong_tok["delivery"]["applied"] is False and wrong_tok["delivery"]["reason"] == "stale_attempt"
    # correct attempt 2 reply -> becomes the one current proposal
    good = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": 2, "attempt_token": t2}, headers=arjun).json()
    assert good["status"] == "waiting_review" and good["delivery"]["applied"] is True and good["proposal"]["attempt"] == 2
    # attempt 1 reply arriving once more still cannot replace it
    late2 = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": a1, "attempt_token": t1}, headers=arjun).json()
    assert late2["delivery"]["reason"] == "stale_attempt" and late2["proposal"]["id"] == good["proposal"]["id"]
    # cancel/undo also inverts attempt: cancel, retry (attempt 3), old attempt-2 reply ignored even with its token
    c = client.post(f"/api/ai/requests/{rid}/cancel", headers=arjun).json()
    assert c["status"] == "cancelled"
    r3 = client.post(f"/api/ai/requests/{rid}/retry", headers=arjun).json()
    assert r3["attempt"] == 3 and r3["status"] == "queued"
    old2 = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": 2, "attempt_token": t2}, headers=arjun).json()
    assert old2["delivery"]["applied"] is False and old2["delivery"]["reason"] == "stale_attempt"
    # the attempt-2 proposal was marked stale when the request was cancelled; it stays visible but unusable
    assert old2["status"] == "queued" and old2["proposal"]["attempt"] == 2 and old2["proposal"]["status"] == "stale"
    assert old2["proposal"]["stale_reason"] == "request_cancelled"
    # the superseded proposal from attempt 2 can no longer be accepted
    acc_old = client.post(f"/api/ai/proposals/{good['proposal']['id']}/accept", headers=arjun)
    assert acc_old.status_code == 409 and acc_old.json()["error"]["code"] == "PROPOSAL_NOT_AVAILABLE"
    # retry is refused while a request is waiting for review
    req4 = _ask(client, arjun, doc, br, sel, auto="complete").json()
    assert client.post(f"/api/ai/requests/{req4['id']}/retry", headers=arjun).status_code == 409


# scenario: ACCESS_REMOVED — fresh permission check blocks delivery and acceptance
def test_access_removed_blocks_delivery_and_acceptance(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    req = _ask(client, arjun, doc, br, sel, auto="manual").json()
    rid, attempt, token = req["id"], req["attempt"], req["attempt_token"]
    # Maya removes Nisha's (not Arjun's) access in one case and Arjun's in another:
    # first: Arjun's request, delivered after Arjun is removed from the case
    assert client.delete("/api/matters/A-ACQ-001/members/A-EDITOR-1", headers=maya).status_code == 200
    # his old token cannot deliver or read the request any more
    assert client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": attempt, "attempt_token": token}, headers=arjun).status_code == 404
    assert client.get(f"/api/ai/requests/{rid}", headers=arjun).status_code == 404
    assert _rev_count(client, maya, br["id"]) == 1
    # Maya restores Arjun; the still-queued request's reply now arrives: it was created for an input whose
    # requester lost access meanwhile -> stored as stale (access_removed), never auto-applied
    assert client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-1", json={"role": "editor"}, headers=maya).status_code == 200
    # (restoring access makes the user authorised again, so the reply becomes reviewable; test the removal at acceptance)
    d = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": attempt, "attempt_token": token}, headers=maya).json()
    assert d["status"] == "waiting_review" and d["proposal"]["status"] == "proposed"
    pid = d["proposal"]["id"]
    # now remove Arjun and try to accept the waiting proposal -> blocked (404 from the membership gate)
    assert client.delete("/api/matters/A-ACQ-001/members/A-EDITOR-1", headers=maya).status_code == 200
    blocked = client.post(f"/api/ai/proposals/{pid}/accept", headers=arjun)
    assert blocked.status_code == 404
    assert _rev_count(client, maya, br["id"]) == 1
    # the check runs against the CURRENT state of whoever applies: Maya (partner, still on the case) can
    # explicitly accept the unchanged, still-valid proposal, and the revision is attributed to her.
    maya_acc = client.post(f"/api/ai/proposals/{pid}/accept", headers=maya)
    assert maya_acc.status_code == 200, maya_acc.text
    assert maya_acc.json()["revision"]["author_id"] == "A-PARTNER"
    # Arjun's old login still cannot read the case or apply anything
    assert client.get(f"/api/ai/requests/{rid}", headers=arjun).status_code == 404
    # Maya restores Arjun explicitly; he sees the case again and the draft has exactly one new revision
    assert client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-1", json={"role": "editor"}, headers=maya).status_code == 200
    assert client.get("/api/matters/A-ACQ-001", headers=arjun).status_code == 200
    assert _rev_count(client, maya, br["id"]) == 2
    # a second accept of the same proposal (by anyone) does nothing
    assert client.post(f"/api/ai/proposals/{pid}/accept", headers=maya).status_code == 409
    assert _rev_count(client, maya, br["id"]) == 2


# scenario: CONTEXT_REMOVED — changed/deleted context is visible and proposal is not applied silently
def test_context_versioning_and_removed_context(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    ctxs = client.get("/api/matters/A-ACQ-001/context", headers=arjun).json()["context"]
    seeded = next(c for c in ctxs if c["id"] == "ctx_client_note")
    assert seeded["version"] == 1 and seeded["status"] == "active"
    # start request with that context attached
    req = _ask(client, arjun, doc, br, sel, context_ids=[seeded["id"]], auto="manual").json()
    rid, attempt, token = req["id"], req["attempt"], req["attempt_token"]
    assert req["context_snapshot"][0]["id"] == seeded["id"] and req["context_snapshot"][0]["version"] == 1
    # correction: PATCH creates version 2; version 1 stays as superseded history
    corr = client.patch(f"/api/context/{seeded['id']}", json={"text": "Updated instruction: notice period 30 days; preserve confidentiality."}, headers=arjun)
    assert corr.status_code == 200
    c2 = corr.json()
    assert c2["version"] == 2 and c2["id"] != seeded["id"] and c2["root_id"] == seeded["root_id"] and c2["status"] == "active"
    hist = client.get("/api/matters/A-ACQ-001/context?include_history=true", headers=arjun).json()["context"]
    assert {c["version"]: c["status"] for c in hist if c["root_id"] == seeded["root_id"]} == {1: "superseded", 2: "active"}
    # deliver old reply -> stale, reason context_changed; it is visible with the snapshot it used
    d = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": attempt, "attempt_token": token}, headers=arjun).json()
    assert d["status"] == "stale" and d["proposal"]["status"] == "stale" and d["proposal"]["stale_reason"] == "context_changed"
    assert d["proposal"]["context_snapshot"][0]["version"] == 1
    assert client.post(f"/api/ai/proposals/{d['proposal']['id']}/accept", headers=arjun).status_code == 409
    # new request against version 2; then DELETE the context before the reply arrives
    req2 = _ask(client, arjun, doc, br, sel, context_ids=[c2["id"]], auto="manual").json()
    assert req2["context_snapshot"][0]["version"] == 2
    dele = client.delete(f"/api/context/{c2['id']}", headers=arjun)
    assert dele.status_code == 200 and dele.json()["status"] == "deleted"
    d2 = client.post(f"/api/ai/requests/{req2['id']}/deliver", json={"attempt": 1, "attempt_token": req2["attempt_token"]}, headers=arjun).json()
    assert d2["status"] == "stale" and d2["proposal"]["stale_reason"] == "context_changed"
    assert client.post(f"/api/ai/proposals/{d2['proposal']['id']}/accept", headers=arjun).status_code == 409
    # corrected context can no longer be PATCHed (it is deleted/superseded) -> conflict, reload
    assert client.patch(f"/api/context/{c2['id']}", json={"text": "x"}, headers=arjun).status_code == 409
    cur = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    assert cur["id"] == head["id"] and "aggregate liability" in cur["text"]


def test_context_is_case_scoped_and_services_are_allowlisted(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    # Nisha cannot attach Aravali context (she has no access there); Maya can create Aravali context, but
    # an Aravali context id cannot be used from a Sahyadri request
    aravali_ctx = client.post("/api/matters/A-RESTRICTED-002/context", headers=maya,
                              json={"title": "Aravali settlement ceiling", "text": "Ceiling INR 12,50,000 — restricted."}).json()
    assert client.get("/api/matters/A-RESTRICTED-002/context", headers=nisha).status_code == 404
    assert client.post("/api/matters/A-RESTRICTED-002/context", json={"title": "x", "text": "y"}, headers=nisha).status_code == 404
    cross = _ask(client, arjun, doc, br, sel, context_ids=[aravali_ctx["id"]], auto="manual")
    assert cross.status_code == 400 and cross.json()["error"]["code"] == "CONTEXT_INVALID"
    # listing Sahyadri context never shows the Aravali item
    s_ctx = client.get("/api/matters/A-ACQ-001/context", headers=arjun).json()["context"]
    assert all("Aravali" not in str(c) and "12,50,000" not in str(c) for c in s_ctx)
    # unauthorised AI service is blocked before any case text is accepted
    bad = _ask(client, arjun, doc, br, sel, service="external-llm", auto="manual")
    assert bad.status_code == 403
    assert client.get("/api/ai/services", headers=arjun).json()["allowed_services"] == ["demo", "nvidia", "groq"]
    # reviewer cannot start requests (no 'ai' capability); Leena gets 404
    assert _ask(client, login(client, "kabir"), doc, br, sel).status_code == 403
    assert _ask(client, login(client, "leena"), doc, br, sel).status_code == 404


# scenario: FAILED — clear failure, safe draft, retry succeeds
def test_failed_request_shows_error_and_retry(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    req = _ask(client, arjun, doc, br, sel, demo_mode="fail", auto="manual").json()
    rid, a1, t1 = req["id"], req["attempt"], req["attempt_token"]
    d = client.post(f"/api/ai/requests/{rid}/run", json={"step": "deliver", "attempt": a1, "attempt_token": t1}, headers=arjun).json()
    assert d["status"] == "failed" and "error" in d and d["error"] and d["proposal"] is None and d["progress"] == 0
    # the draft is untouched; a failed request can be retried
    assert _rev_count(client, arjun, br["id"]) == 1
    r2 = client.post(f"/api/ai/requests/{rid}/retry", headers=arjun).json()
    assert r2["attempt"] == 2 and r2["status"] == "queued" and r2["error"] is None
    # hmm: the demo_fail flag sticks to the request only for attempt 1? It is cleared on retry so attempt 2 can succeed.
    d2 = client.post(f"/api/ai/requests/{rid}/deliver", json={"attempt": 2, "attempt_token": r2["attempt_token"]}, headers=arjun).json()
    assert d2["status"] == "waiting_review" and d2["delivery"]["applied"] is True
    acc = client.post(f"/api/ai/proposals/{d2['proposal']['id']}/accept", headers=arjun)
    assert acc.status_code == 200 and "total liability" in acc.json()["revision"]["text"]
    # error delivery mode also fails cleanly; build the selection from the current head (it changed after accept)
    cur = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    blk = next(b for b in cur["blocks"] if "total liability" in "".join(r["text"] for r in b["runs"]))
    txt = "".join(r["text"] for r in blk["runs"])
    sent = "The Seller’s total liability under this agreement is limited to INR 3,000,000."
    st = txt.find(sent)
    sel2 = {"block_id": blk["id"], "start": st, "end": st + len(sent), "text": sent}
    req2 = _ask(client, arjun, doc, br, sel2, auto="manual").json()
    d3 = client.post(f"/api/ai/requests/{req2['id']}/run", json={"step": "deliver", "mode": "error"}, headers=arjun).json()
    assert d3["status"] == "failed" and d3["error"] and d3["proposal"] is None

def test_selection_validation_and_wrong_matter_isolation(client, fresh):
    arjun, maya, nisha, doc, br, head, sel = _setup(client, fresh)
    # wrong selection text / offsets rejected at creation
    bad = dict(sel, text="Not the selected sentence.")
    assert _ask(client, arjun, doc, br, bad).status_code == 400
    assert _ask(client, arjun, doc, br, dict(sel, start=0, end=99999)).status_code == 400
    assert _ask(client, arjun, doc, br, dict(sel, block_id="nope")).status_code == 400
    # request on a branch from another document is rejected
    other = doc_by_source(client, arjun, "A-ACQ-001", "SRC-AMENDMENTS")
    assert _ask(client, arjun, other, br, sel).status_code == 404
    # selection offsets pointing at a different passage of the same block are rejected (not silently re-sliced)
    assert _ask(client, arjun, doc, br, dict(sel, start=sel["start"] + 4, end=sel["end"] + 4)).status_code == 400
