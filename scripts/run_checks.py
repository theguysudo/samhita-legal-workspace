#!/usr/bin/env python3
"""Connected workflow check over real HTTP + WebSocket against a live backend.

Usage:
    cd backend && python -m app.cli seed          # reset to starting data first
    uvicorn app.main:app --port 8000              # in another terminal (or let this script spawn it with --spawn)
    python ../scripts/run_checks.py [--base http://127.0.0.1:8000] [--spawn]

Runs the end-to-end sequence from the assignment as the five supplied users and prints PASS/FAIL per step,
including a measured edit-to-visible latency. Exits non-zero on any failure.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import httpx
import websockets.sync.client as ws_client

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))

from app.ai_service import demo_rewrite  # noqa: E402  (pure function, no DB)

PASSWORD = "samhita-demo"
EMAILS = {"maya": "maya@mehtarao.example", "arjun": "arjun@mehtarao.example", "nisha": "nisha@mehtarao.example",
          "kabir": "kabir@reviewer.example", "leena": "leena@iyermenon.example"}
RESULTS = []


class Ctx:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.http = httpx.Client(base_url=self.base, timeout=20)
        self.tokens = {}
        self.ws_base = self.base.replace("http://", "ws://").replace("https://", "wss://")

    def login(self, who):
        r = self.http.post("/api/auth/login", json={"email": EMAILS[who], "password": PASSWORD})
        assert r.status_code == 200, f"login {who}: {r.status_code} {r.text}"
        self.tokens[who] = r.json()["access_token"]
        return self.h(who)

    def h(self, who):
        return {"Authorization": f"Bearer {self.tokens[who]}"}

    def get(self, who, path, **kw):
        return self.http.get(path, headers=self.h(who), **kw)

    def post(self, who, path, **kw):
        return self.http.post(path, headers=self.h(who), **kw)

    def patch(self, who, path, **kw):
        return self.http.patch(path, headers=self.h(who), **kw)

    def delete(self, who, path, **kw):
        return self.http.delete(path, headers=self.h(who), **kw)

    def ws(self, who, branch_id):
        return ws_client.connect(f"{self.ws_base}/ws/branches/{branch_id}?token={self.tokens[who]}", open_timeout=10)


def step(name):
    def deco(fn):
        def run(ctx):
            t0 = time.time()
            try:
                detail = fn(ctx)
                RESULTS.append((name, True, detail, time.time() - t0))
                print(f"PASS  {name}  ({time.time() - t0:.2f}s)" + (f"  — {detail}" if detail else ""))
            except Exception as exc:  # noqa: BLE001
                RESULTS.append((name, False, f"{type(exc).__name__}: {exc}", time.time() - t0))
                print(f"FAIL  {name}  — {type(exc).__name__}: {exc}")
        return run
    return deco


def _doc(ctx, who, matter_id, source_id):
    r = ctx.get(who, f"/api/matters/{matter_id}/documents")
    assert r.status_code == 200, r.text
    for d in r.json()["documents"]:
        if d["source_id"] == source_id and not d["archived"]:
            return d
    raise AssertionError(f"document {source_id} not found")


def _file(ctx, who, matter_id, source_id):
    for f in ctx.get(who, f"/api/matters/{matter_id}/files").json()["files"]:
        if f["source_id"] == source_id:
            return f
    raise AssertionError(f"file {source_id} not found")


def _head(ctx, who, branch_id):
    r = ctx.get(who, f"/api/branches/{branch_id}")
    assert r.status_code == 200, r.text
    return r.json()["head_revision"]


def _edit(blocks, text, contains):
    out, done = [], False
    for b in blocks:
        t = "".join(x["text"] for x in b["runs"])
        if not done and contains in t:
            out.append({**b, "runs": [{"text": text, "bold": False, "italic": False}]})
            done = True
        else:
            out.append({**b})
    assert done, f"block containing {contains!r} not found"
    return out


@step("1. Repository and editing: users, presence, live sync, cross-firm denial")
def s1(ctx):
    for w in EMAILS:
        ctx.login(w)
    # allowed reads
    assert ctx.get("maya", f"/api/files/{_file(ctx, 'maya', 'A-RESTRICTED-002', 'SRC-ARAVALI-BRIEF')['id']}/preview").status_code == 200
    assert ctx.get("leena", f"/api/files/{_file(ctx, 'leena', 'B-MATTER-001', 'SRC-MALABAR-AGREEMENT')['id']}/preview").status_code == 200
    # blocked reads: Leena vs Sahyadri, Nisha vs Aravali, Mehta users vs Malabar
    sah_file = _file(ctx, "maya", "A-ACQ-001", "SRC-AGREEMENT")
    assert ctx.get("leena", f"/api/files/{sah_file['id']}/preview").status_code == 404
    assert ctx.get("leena", "/api/matters/A-ACQ-001/search?q=liability").status_code == 404
    arav_file = _file(ctx, "maya", "A-RESTRICTED-002", "SRC-ARAVALI-BRIEF")
    assert ctx.get("nisha", f"/api/files/{arav_file['id']}/download").status_code == 404
    mal_file = _file(ctx, "leena", "B-MATTER-001", "SRC-MALABAR-AGREEMENT")
    for w in ("maya", "arjun", "nisha", "kabir"):
        assert ctx.get(w, f"/api/files/{mal_file['id']}/preview").status_code == 404, w
    # Arjun and Nisha on the same branch: presence, edit visible to the other, measured latency
    doc = _doc(ctx, "arjun", "A-ACQ-001", "SRC-AGREEMENT")
    br = next(b for b in doc["branches"] if b["name"] == "main")
    head = _head(ctx, "arjun", br["id"])
    latency = {}
    with ctx.ws("arjun", br["id"]) as wa, ctx.ws("nisha", br["id"]) as wn:
        assert json.loads(wa.recv(timeout=5))["type"] == "hello"
        assert json.loads(wn.recv(timeout=5))["type"] == "hello"
        seen = []
        def reader():
            while True:
                try:
                    m = json.loads(wa.recv(timeout=10))
                except Exception:
                    return
                if m.get("type") == "revision_saved":
                    seen.append((time.time(), m))
                    return
        th = threading.Thread(target=reader, daemon=True)
        th.start()
        time.sleep(0.2)
        t_send = time.time()
        blocks = _edit(head["blocks"], "This agreement takes effect on 1 July 2027.", "takes effect on")
        r = ctx.post("nisha", f"/api/branches/{br['id']}/revisions",
                     json={"base_revision_id": head["id"], "blocks": blocks, "note": "Nisha: effective date", "op_id": f"check-edit-{time.time_ns()}"})
        assert r.status_code == 200 and r.json()["status"] == "saved", r.text
        t_saved = time.time()
        th.join(timeout=5)
        assert seen, "Arjun's socket did not receive revision_saved"
        t_seen, msg = seen[0]
        assert msg["author_id"] == "A-EDITOR-2" and "1 July 2027" in msg["revision"]["text"]
        latency = {"server_save_ms": round((t_saved - t_send) * 1000, 1), "edit_to_other_user_ms": round((t_seen - t_send) * 1000, 1)}
        ctx.latency = latency
    # lost "Saved" reply -> send the same op again: applied once (replay), no second revision
    head2 = _head(ctx, "arjun", br["id"])
    op = f"check-idem-{time.time_ns()}"
    b2 = _edit(head2["blocks"], "This agreement takes effect on 2 July 2027.", "takes effect on")
    a = ctx.post("nisha", f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head2["id"], "blocks": b2, "note": "idem", "op_id": op}).json()
    b = ctx.post("nisha", f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head2["id"], "blocks": b2, "note": "idem", "op_id": op}).json()
    assert a["status"] == "saved" and b["idempotent_replay"] is True and a["revision"]["id"] == b["revision"]["id"]
    return f"edit-to-visible latency: server save {latency['server_save_ms']} ms, other user saw it after {latency['edit_to_other_user_ms']} ms"


@step("2. Separate drafts: branches, same clause differently, comment stays anchored, move + delete")
def s2(ctx):
    doc = _doc(ctx, "arjun", "A-ACQ-001", "SRC-AGREEMENT")
    br = next(b for b in doc["branches"] if b["name"] == "main")
    base = _head(ctx, "maya", br["id"])
    suffix = time.time_ns() % 100000
    b_arjun = ctx.post("arjun", f"/api/documents/{doc['id']}/branches", json={"name": f"arjun-terms-{suffix}", "from_revision_id": base["id"]}).json()
    b_nisha = ctx.post("nisha", f"/api/documents/{doc['id']}/branches", json={"name": f"nisha-notice-{suffix}", "from_revision_id": base["id"]}).json()
    # Arjun's branch: effective date -> 1 August 2027, liability -> INR 4,000,000
    ha = _head(ctx, "arjun", b_arjun["id"])
    a_blocks = _edit(ha["blocks"], "This agreement takes effect on 1 August 2027.", "takes effect on")
    a_blocks = _edit(a_blocks, "The Seller’s aggregate liability under this agreement shall not exceed INR 4,000,000. This amount is subject to negotiation and partner review.", "aggregate liability")
    ra = ctx.post("arjun", f"/api/branches/{b_arjun['id']}/revisions", json={"base_revision_id": ha["id"], "blocks": a_blocks, "note": "payment terms: date + 4M cap"}).json()
    assert ra["status"] == "saved"
    # Nisha's branch: liability -> INR 5,000,000 and a new notice-period clause (30 days)
    hn = _head(ctx, "nisha", b_nisha["id"])
    n_blocks = _edit(hn["blocks"], "The Seller’s aggregate liability under this agreement shall not exceed INR 5,000,000. This amount is subject to negotiation and partner review.", "aggregate liability")
    n_blocks.append({"id": f"b_notice_{suffix}", "type": "paragraph", "runs": [{"text": "4. Notice period: Written notice must be given at least 30 calendar days before termination.", "bold": False, "italic": False}]})
    rn = ctx.post("nisha", f"/api/branches/{b_nisha['id']}/revisions", json={"base_revision_id": hn["id"], "blocks": n_blocks, "note": "confidentiality + notice clause"}).json()
    assert rn["status"] == "saved"
    # Kabir comments on Nisha's liability paragraph
    cap_block = next(b for b in rn["revision"]["blocks"] if "INR 5,000,000" in "".join(r["text"] for r in b["runs"]))
    c = ctx.post("kabir", f"/api/branches/{b_nisha['id']}/comments", json={"block_id": cap_block["id"], "body": "Kabir: confirm 5,000,000 against client instruction"}).json()
    assert c["location_status"] == "anchored"
    # Maya moves that paragraph to the end of Nisha's branch -> comment follows the stable block id
    moved = [b for b in rn["revision"]["blocks"] if b["id"] != cap_block["id"]] + [cap_block]
    rm = ctx.post("maya", f"/api/branches/{b_nisha['id']}/revisions", json={"base_revision_id": rn["revision"]["id"], "blocks": moved, "note": "move cited clause"}).json()
    cs = ctx.get("kabir", f"/api/branches/{b_nisha['id']}/comments").json()["comments"]
    c_after_move = next(x for x in cs if x["id"] == c["id"])
    assert c_after_move["location_status"] == "anchored" and c_after_move["block_id"] == cap_block["id"]
    # delete the commented paragraph -> comment kept, location unresolved
    deleted = [b for b in rm["revision"]["blocks"] if b["id"] != cap_block["id"]]
    rd = ctx.post("maya", f"/api/branches/{b_nisha['id']}/revisions", json={"base_revision_id": rm["revision"]["id"], "blocks": deleted, "note": "delete commented clause"}).json()
    cs = ctx.get("kabir", f"/api/branches/{b_nisha['id']}/comments").json()["comments"]
    c_after_del = next(x for x in cs if x["id"] == c["id"])
    assert c_after_del["location_status"] == "location_unresolved" and c_after_del["unresolved_reason"] == "block_deleted"
    assert c_after_del["body"].startswith("Kabir: confirm")
    # restore the clause once more -> anchored again, in a new revision (history intact)
    rr = ctx.post("nisha", f"/api/branches/{b_nisha['id']}/revisions", json={"base_revision_id": rd["revision"]["id"], "blocks": moved, "note": "restore clause"}).json()
    assert rr["status"] == "saved"
    cs = ctx.get("kabir", f"/api/branches/{b_nisha['id']}/comments").json()["comments"]
    assert next(x for x in cs if x["id"] == c["id"])["location_status"] == "anchored"
    ctx.state = {"doc": doc, "main": br, "base": base, "b_arjun": b_arjun, "b_nisha": b_nisha, "comment": c}
    return f"branches arjun-terms-{suffix} / nisha-notice-{suffix}; comment anchored after move, unresolved after delete, anchored again after restore"


@step("3. Review and merge: Arjun's draft merged, conflict with Nisha's, approval, stale rejection, fresh approval, merge once")
def s3(ctx):
    st = ctx.state
    doc, main, b_arjun, b_nisha = st["doc"], st["main"], st["b_arjun"], st["b_nisha"]
    # --- 3a. review + merge Arjun's clean draft into main (no conflict) -> main gets date 1 Aug + cap 4M
    rr_a = ctx.post("arjun", "/api/review-requests", json={
        "document_id": doc["id"], "from_branch_id": b_arjun["id"], "into_branch_id": main["id"],
        "title": "Merge arjun-terms into main"}).json()
    pv_a = ctx.post("arjun", f"/api/review-requests/{rr_a['id']}/preview", json={}).json()
    assert pv_a["ready_for_approval"] is True and pv_a["base_revision_id"] == st["base"]["id"]
    assert "1 August 2027" in pv_a["text"] and "INR 4,000,000" in pv_a["text"] and "30 calendar days" not in pv_a["text"]
    ap_a = ctx.post("maya", f"/api/previews/{pv_a['id']}/approve", json={"note": "Approved Arjun draft"}).json()
    assert ap_a["status"] == "approved" and ap_a["approved_by"] == "A-PARTNER"
    ma = ctx.post("maya", f"/api/previews/{pv_a['id']}/merge", json={"client_request_id": f"check-merge-{time.time_ns()}-a"})
    assert ma.status_code == 200, ma.text
    merged_a = ma.json()["revision"]
    assert "1 August 2027" in merged_a["text"] and "INR 4,000,000" in merged_a["text"]

    # --- 3b. Nisha's branch: Kabir comments on the review request; Kabir (reviewer) cannot approve
    rr = ctx.post("nisha", "/api/review-requests", json={
        "document_id": doc["id"], "from_branch_id": b_nisha["id"], "into_branch_id": main["id"],
        "title": "Merge nisha-notice into main", "description": "Requested by Nisha for partner review"}).json()
    assert ctx.post("kabir", f"/api/review-requests/{rr['id']}/comments", json={"body": "Liability numbers conflict"}).status_code == 200
    pv = ctx.post("arjun", f"/api/review-requests/{rr['id']}/preview", json={}).json()
    # starting copy is still the original first draft; main now holds Arjun's merged draft
    assert pv["base_revision_id"] == st["base"]["id"] and pv["ours_revision_id"] == merged_a["id"] and pv["theirs_revision_id"] != merged_a["id"]
    assert pv["ready_for_approval"] is False and len(pv["conflicts"]) == 1, pv["conflicts"]
    cf = pv["conflicts"][0]
    assert "4,000,000" in (cf["ours_text"] or "") and "5,000,000" in cf["theirs_text"], cf
    assert "[[CONFLICT" in pv["draft_text"] and "[[CONFLICT" not in pv["text"] and "30 calendar days" in pv["text"]
    assert pv["open_comments"] and any(c["body"].startswith("Kabir: confirm") for c in pv["open_comments"])
    # editor cannot approve; conflict cannot be approved unresolved
    assert ctx.post("arjun", f"/api/previews/{pv['id']}/approve", json={}).status_code == 403
    r0 = ctx.post("maya", f"/api/previews/{pv['id']}/approve", json={})
    assert r0.status_code == 409 and r0.json()["error"]["code"] == "CONFLICTS_UNRESOLVED"
    # resolve with Kabir/Nisha's 5,000,000 and a reason -> Maya approves
    rs = ctx.post("arjun", f"/api/previews/{pv['id']}/resolve", json={"resolutions": [
        {"conflict_id": cf["id"], "choice": "theirs", "reason": "Client instruction dated 19 June sets 5,000,000"}]}).json()
    assert rs["ready_for_approval"] and "INR 5,000,000" in rs["text"] and "INR 4,000,000" not in rs["text"]
    ap = ctx.post("maya", f"/api/previews/{pv['id']}/approve", json={"note": "Approved for merge"}).json()
    assert ap["status"] == "approved" and ap["approved_by"] == "A-PARTNER" and ap["combined_hash"] == rs["combined_hash"]
    # change one branch AFTER approval -> old approval rejected, nothing merged
    hn = _head(ctx, "nisha", b_nisha["id"])
    changed = _edit(hn["blocks"], "4. Notice period: Written notice must be given at least 45 calendar days before termination.", "Notice period")
    ctx.post("nisha", f"/api/branches/{b_nisha['id']}/revisions", json={"base_revision_id": hn["id"], "blocks": changed, "note": "45 days after approval"})
    head_before = _head(ctx, "maya", main["id"])["id"]
    stale = ctx.post("maya", f"/api/previews/{pv['id']}/merge", json={"client_request_id": f"check-merge-{time.time_ns()}-old"})
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "STALE_APPROVAL", stale.text
    assert stale.json()["error"]["approval_status"] == "stale"
    assert _head(ctx, "maya", main["id"])["id"] == head_before
    assert all(m["preview_id"] != pv["id"] for m in ctx.get("maya", f"/api/documents/{doc['id']}/merges").json()["merges"])
    assert ctx.get("maya", f"/api/approvals/{ap['id']}").json()["status"] == "stale"
    # fresh preview sees 45 days; resolve again, fresh approval, merge once
    pv2 = ctx.post("arjun", f"/api/review-requests/{rr['id']}/preview", json={}).json()
    assert "45 calendar days" in pv2["text"] and len(pv2["conflicts"]) == 1
    rs2 = ctx.post("arjun", f"/api/previews/{pv2['id']}/resolve", json={"resolutions": [
        {"conflict_id": pv2["conflicts"][0]["id"], "choice": "theirs", "reason": "Client instruction dated 19 June sets 5,000,000"}]}).json()
    ap2 = ctx.post("maya", f"/api/previews/{pv2['id']}/approve", json={"note": "Approved fresh preview"}).json()
    assert ap2["status"] == "approved" and ap2["id"] != ap["id"]
    req_id = f"check-merge-{time.time_ns()}"
    m1 = ctx.post("maya", f"/api/previews/{pv2['id']}/merge", json={"client_request_id": req_id})
    assert m1.status_code == 200 and m1.json()["status"] == "merged", m1.text
    rev = m1.json()["revision"]
    txt = rev["text"]
    assert "INR 5,000,000" in txt and "45 calendar days" in txt and "1 August 2027" in txt and "[[CONFLICT" not in txt
    assert "INR 4,000,000" not in txt and txt.count("1 August 2027") == 1 and txt.count("Notice period") == 1
    assert rev["merged_from"] == [merged_a["id"], _head(ctx, "nisha", b_nisha["id"])["id"]]
    # same merge request twice -> one revision
    m2 = ctx.post("maya", f"/api/previews/{pv2['id']}/merge", json={"client_request_id": req_id}).json()
    assert m2["idempotent_replay"] is True and m2["merged_revision_id"] == rev["id"]
    main_revs = ctx.get("maya", f"/api/branches/{main['id']}/revisions").json()["revisions"]
    assert sum(1 for r in main_revs if r["kind"] == "merge") == 2
    rrd = ctx.get("maya", f"/api/review-requests/{rr['id']}").json()
    assert rrd["status"] == "Merged" and rrd["merged_revision_id"] == rev["id"]
    assert {a["id"]: a["status"] for a in rrd["approvals"]}[ap["id"]] == "stale"
    assert {a["id"]: a["status"] for a in rrd["approvals"]}[ap2["id"]] == "used"
    # approved revision exports to DOCX
    exp = ctx.get("maya", f"/api/documents/{doc['id']}/export?revision_id={rev['id']}")
    assert exp.status_code == 200 and len(exp.content) > 5000 and exp.headers["X-Revision-Id"] == rev["id"]
    merges = ctx.get("maya", f"/api/documents/{doc['id']}/merges").json()["merges"]
    assert any(m["merged_revision_id"] == rev["id"] for m in merges)
    ctx.state["merged"] = rev
    return (f"Arjun draft merged ({merged_a['id'][:12]}); Nisha draft conflict resolved with reason; stale approval {ap['id'][:12]} rejected; "
            f"fresh approval {ap2['id'][:12]} merged as {rev['id'][:12]}; repeat merge idempotent")


@step("4. Late work and access: late AI reply, context change, offline edit after access removal")
def s4(ctx):
    st = ctx.state
    doc = st["doc"]
    br = st["main"]
    head = _head(ctx, "arjun", br["id"])
    cap = next(b for b in head["blocks"] if "INR 5,000,000" in "".join(r["text"] for r in b["runs"]))
    text = "".join(r["text"] for r in cap["runs"])
    sentence = "The Seller’s aggregate liability under this agreement shall not exceed INR 5,000,000."
    start = text.find(sentence)
    assert start >= 0
    sel = {"block_id": cap["id"], "start": start, "end": start + len(sentence), "text": sentence}
    req = ctx.post("arjun", "/api/ai/requests", json={"document_id": doc["id"], "branch_id": br["id"], "selection": sel,
                                                      "instruction": "Make this clause clearer without changing the liability amount.", "auto": "manual"}).json()
    assert req["status"] == "queued" and req["branch_id"] == br["id"] and req["input_revision_id"] == head["id"]
    # the reply is delayed; Arjun edits that sentence and saves
    blocks = _edit(head["blocks"], "The Seller’s aggregate liability under this agreement shall not exceed INR 5,000,000. This amount is subject to partner review.", "aggregate liability")
    sv = ctx.post("arjun", f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head["id"], "blocks": blocks, "note": "manual edit while AI waits"}).json()
    assert sv["status"] == "saved"
    late = ctx.post("arjun", f"/api/ai/requests/{req['id']}/deliver", json={"attempt": req["attempt"], "attempt_token": req["attempt_token"]}).json()
    assert late["status"] == "stale" and late["delivery"]["reason"] == "input_version_changed", late
    acc = ctx.post("arjun", f"/api/ai/proposals/{late['proposal']['id']}/accept")
    assert acc.status_code == 409
    cur = _head(ctx, "arjun", br["id"])
    assert "partner review" in cur["text"] and "total liability" not in cur["text"]
    # a normal AI proposal on the current draft: accept creates one revision; undo creates another
    cap2 = next(b for b in cur["blocks"] if "INR 5,000,000" in "".join(r["text"] for r in b["runs"]))
    t2 = "".join(r["text"] for r in cap2["runs"])
    s2 = t2.find("The Seller’s aggregate liability under this agreement shall not exceed INR 5,000,000.")
    sel2 = {"block_id": cap2["id"], "start": s2, "end": s2 + len("The Seller’s aggregate liability under this agreement shall not exceed INR 5,000,000."), "text": "The Seller’s aggregate liability under this agreement shall not exceed INR 5,000,000."}
    r2 = ctx.post("arjun", "/api/ai/requests", json={"document_id": doc["id"], "branch_id": br["id"], "selection": sel2, "instruction": "Clarify", "auto": "running"}).json()
    assert r2["status"] == "running" and r2["progress"] == 40
    r2d = ctx.post("arjun", f"/api/ai/requests/{r2['id']}/run", json={"step": "deliver", "attempt": r2["attempt"], "attempt_token": r2["attempt_token"]}).json()
    assert r2d["status"] == "waiting_review" and r2d["proposal"]["proposed_text"] == demo_rewrite(sel2["text"])
    a = ctx.post("arjun", f"/api/ai/proposals/{r2d['proposal']['id']}/accept")
    assert a.status_code == 200 and a.json()["revision"]["kind"] == "ai_accept"
    assert ctx.post("arjun", f"/api/ai/proposals/{r2d['proposal']['id']}/accept").status_code == 409
    un = ctx.post("arjun", f"/api/ai/proposals/{r2d['proposal']['id']}/undo")
    assert un.status_code == 200 and "aggregate liability" in un.json()["revision"]["text"]
    # offline edit + access removal on a separate, fresh copy of the matter state?  We simulate Nisha offline from
    # the current head, Maya removes her, then she reconnects and tries to save her pending edit.
    h_off = _head(ctx, "arjun", br["id"])
    pending = _edit(h_off["blocks"], "This agreement takes effect on 31 December 2027.", "takes effect on")
    rm = ctx.delete("maya", "/api/matters/A-ACQ-001/members/A-EDITOR-2")
    assert rm.status_code == 200
    rej = ctx.post("nisha", f"/api/branches/{br['id']}/revisions", json={"base_revision_id": h_off["id"], "blocks": pending, "note": "Nisha offline edit", "op_id": f"offline-{time.time_ns()}"})
    assert rej.status_code == 404 and rej.json()["error"]["code"] == "NOT_FOUND"
    assert ctx.get("nisha", f"/api/matters/A-ACQ-001").status_code == 404
    assert ctx.get("nisha", f"/api/matters/A-ACQ-001/search?q=liability").status_code == 404
    assert _head(ctx, "arjun", br["id"])["id"] == h_off["id"] and "31 December 2027" not in _head(ctx, "arjun", br["id"])["text"]
    # restore Nisha for later runs
    assert ctx.patch("maya", "/api/matters/A-ACQ-001/members/A-EDITOR-2", json={"role": "editor"}).status_code == 200
    return "late AI reply stale; accept/undo each one revision; Nisha's pending offline edit refused after removal (not saved); access restored"


@step("5. Recovery: history, comments, approvals and activity survive; no partial merges")
def s5(ctx):
    st = ctx.state
    doc, main = st["doc"], st["main"]
    revs = ctx.get("maya", f"/api/branches/{main['id']}/revisions").json()["revisions"]
    kinds = [r["kind"] for r in revs]
    assert "merge" in kinds and "ai_accept" in kinds and "ai_undo" in kinds
    merge_rev = next(r for r in revs if r["kind"] == "merge")
    assert merge_rev["merged_from"] and len(merge_rev["merged_from"]) == 2
    # old revisions still immutable
    imp = next(r for r in revs if r["kind"] == "import")
    assert "INR 3,000,000" in ctx.get("maya", f"/api/revisions/{imp['id']}").json()["text"]
    reqs = ctx.get("maya", f"/api/documents/{doc['id']}/review-requests").json()["review_requests"]
    assert any(r["status"] == "Merged" and r["approvals"] for r in reqs)
    acts = ctx.get("maya", "/api/matters/A-ACQ-001/activity?limit=300").json()["activity"]
    actions = {a["action"] for a in acts}
    for need in ("merge.completed", "merge.approved", "merge.rejected_stale", "revision.saved", "ai.accepted", "member.removed"):
        assert need in actions, f"missing activity {need}"
    # activity keeps ids/statuses and the lawyer's resolution reason, but never document sentences
    assert all("aggregate liability" not in str(a) and "Written notice must be given" not in str(a) for a in acts), "activity leaked document text"
    # review table still shows source values + anchors pointing at immutable sources
    table = ctx.get("maya", "/api/matters/A-ACQ-001/review-table").json()
    rows = {r["detail"]: r for r in table["rows"]}
    assert rows["liability_cap"]["status"] == "conflict" and rows["notice_period"]["status"] == "unknown"
    v1 = next(v for v in rows["liability_cap"]["values"] if v["source_revision"] == 1 and not v["proposed"])
    anc = ctx.get("maya", f"/api/files/{v1['file_id']}/anchor?block_id={v1['anchor']['block_id']}").json()
    assert "INR 3,000,000" in anc["block_text"] and anc["source_revision"] == 1
    return f"{len(revs)} revisions on main; {len(acts)} activity entries; merged revision {merge_rev['id']} recorded with both inputs"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=os.getenv("VAIDH_BASE", "http://127.0.0.1:8000"))
    ap.add_argument("--spawn", action="store_true", help="start uvicorn on a free port with a temp DB, then stop it")
    ap.add_argument("--latency-out", default=str(ROOT / "docs" / "latency.json"),
                    help="where to write the measured edit-to-visible latency (use '' to skip)")
    args = ap.parse_args()
    proc = None
    base = args.base
    if args.spawn:
        tmp = Path(tempfile.mkdtemp(prefix="vaidh_check_"))
        env = dict(os.environ, VAIDH_DB_PATH=str(tmp / "check.db"), VAIDH_STORAGE_DIR=str(tmp / "storage"),
                   JWT_SECRET="check-only-secret-0123456789abcdefghij", INVITATION_TTL_HOURS="24")
        subprocess.run([sys.executable, "-m", "app.cli", "seed"], cwd=BACKEND, env=env, check=True, capture_output=True)
        port = os.getenv("VAIDH_CHECK_PORT", "8765")
        proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", port, "--log-level", "warning"],
                                cwd=BACKEND, env=env)
        base = f"http://127.0.0.1:{port}"
        for _ in range(50):
            try:
                if httpx.get(base + "/api/health", timeout=1).status_code == 200:
                    break
            except Exception:
                time.sleep(0.2)
        else:
            proc.terminate()
            print("FAIL could not start backend")
            return 1
    try:
        ctx = Ctx(base)
        # health
        try:
            assert ctx.http.get("/api/health").json()["status"] == "ok"
        except Exception as exc:  # noqa: BLE001
            print(f"FAIL  backend not reachable at {base}: {exc}\n      start it with: cd backend && uvicorn app.main:app --port 8000 (and seed first)")
            return 2
        for fn in (s1, s2, s3, s4, s5):
            fn(ctx)
        passed = sum(1 for r in RESULTS if r[1])
        if args.latency_out and ctx.__dict__.get("latency"):
            Path(args.latency_out).write_text(json.dumps(ctx.latency, indent=2) + "\n", encoding="utf-8")
        print(f"\n{passed}/{len(RESULTS)} checks passed")
        return 0 if passed == len(RESULTS) else 1
    finally:
        if proc is not None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
