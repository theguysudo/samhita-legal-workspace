"""Task 02: DOCX roundtrip (formatting + Hindi), review table anchors/corrections, source replacement, comments."""
import io

from docx import Document as DocxDocument

from conftest import branch_by_name, doc_by_source, edit_block, file_by_source, login
from app.config import get_settings
from app.docx_io import block_text, blocks_from_docx, doc_text


def test_docx_blocks_roundtrip_bilingual_note():
    """Pure block-model roundtrip: headings, bullets, numbering, bold, italic and Devanagari text."""
    src = (get_settings().sample_dir / "sources" / "03_bilingual_client_note.docx").read_bytes()
    blocks, _ = blocks_from_docx(src)
    types = [b["type"] for b in blocks]
    assert "heading1" in types and "heading2" in types and types.count("bullet") == 2 and types.count("number") == 2
    fmt = next(b for b in blocks if "Confidentiality / गोपनीयता" in block_text(b))
    assert fmt["runs"][0]["bold"] and any(r["italic"] for r in fmt["runs"])
    assert "गोपनीयता" in doc_text(blocks)

    from app.docx_io import docx_from_blocks
    out = docx_from_blocks(blocks, title="Client instructions")
    blocks2, _ = blocks_from_docx(out)
    assert [b["type"] for b in blocks2] == types, "block types (headings, bullets, numbering) must survive"
    assert doc_text(blocks2) == doc_text(blocks), "text (including Hindi) must survive exactly"
    fmt2 = next(b for b in blocks2 if "Confidentiality / गोपनीयता" in block_text(b))
    assert fmt2["runs"][0]["bold"] and any(r["italic"] for r in fmt2["runs"])
    # reopen with python-docx directly to confirm real Word styles/numbering
    d = DocxDocument(io.BytesIO(out))
    names = [p.style.name for p in d.paragraphs]
    assert names.count("List Bullet") == 2 and names.count("List Number") == 2
    assert "Heading 1" in names and "Heading 2" in names
    all_text = "\n".join(p.text for p in d.paragraphs)
    assert "सूचना की अवधि अभी तय नहीं हुई है।" in all_text
    assert "Preserve this exact line" in all_text
    bold_runs = [r.text for p in d.paragraphs for r in p.runs if r.bold]
    italic_runs = [r.text for p in d.paragraphs for r in p.runs if r.italic]
    assert any("Confidentiality / गोपनीयता" in t for t in bold_runs)
    assert any("Keep the agreement private" in t for t in italic_runs)


def test_docx_import_edit_export_reopen_via_api(client):
    arjun = login(client, "arjun")
    doc = doc_by_source(client, arjun, "A-ACQ-001", "SRC-CLIENT-NOTE")
    br = branch_by_name(client, arjun, doc["id"], "main")
    head = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    types = [b["type"] for b in head["blocks"]]
    assert types.count("bullet") == 2 and types.count("number") == 2 and "heading2" in types
    # small edit: append a new bilingual paragraph
    blocks = head["blocks"] + [{"id": "b_note_edit", "type": "paragraph",
                                "runs": [{"text": "Edited: ", "bold": True, "italic": False},
                                         {"text": "नोट संपादित किया गया।", "bold": False, "italic": True}]}]
    r = client.post(f"/api/branches/{br['id']}/revisions",
                    json={"base_revision_id": head["id"], "blocks": blocks, "note": "Add Hindi note"}, headers=arjun)
    assert r.status_code == 200 and r.json()["status"] == "saved"
    exp = client.get(f"/api/documents/{doc['id']}/export?branch_id={br['id']}", headers=arjun)
    assert exp.status_code == 200
    assert exp.headers["content-type"].startswith("application/vnd.openxmlformats")
    reopened = DocxDocument(io.BytesIO(exp.content))
    names = [p.style.name for p in reopened.paragraphs]
    assert names.count("List Bullet") == 2 and names.count("List Number") == 2 and "Heading 2" in names
    text = "\n".join(p.text for p in reopened.paragraphs)
    assert "सूचना की अवधि अभी तय नहीं हुई है।" in text and "नोट संपादित किया गया।" in text
    last = reopened.paragraphs[-1]
    assert last.runs[0].bold and "Edited:" in last.runs[0].text
    assert any(r.italic and "नोट संपादित" in r.text for r in last.runs)
    # export of the exact older revision still works and is unchanged
    old = client.get(f"/api/documents/{doc['id']}/export?revision_id={head['id']}", headers=arjun)
    assert old.status_code == 200 and "नोट संपादित" not in "\n".join(p.text for p in DocxDocument(io.BytesIO(old.content)).paragraphs)
    # upload -> import -> export roundtrip on a fresh upload
    s = get_settings()
    data = (s.sample_dir / "sources" / "03_bilingual_client_note.docx").read_bytes()
    up = client.post("/api/matters/A-ACQ-001/files", headers=arjun, files={"file": ("roundtrip.docx", data)},
                     data={"import_document": "true"})
    assert up.status_code == 200
    nd = up.json()["document"]["id"]
    exp2 = client.get(f"/api/documents/{nd}/export", headers=arjun)
    blocks2, _ = blocks_from_docx(exp2.content)
    blocks0, _ = blocks_from_docx(data)
    assert [b["type"] for b in blocks2] == [b["type"] for b in blocks0]
    assert doc_text(blocks2) == doc_text(blocks0)


def test_review_table_conflicts_unknown_and_anchors(client):
    maya = login(client, "maya")
    table = client.get("/api/matters/A-ACQ-001/review-table", headers=maya).json()
    rows = {r["detail"]: r for r in table["rows"]}
    ed, cap, notice = rows["effective_date"], rows["liability_cap"], rows["notice_period"]
    assert ed["status"] == "conflict" and ed["status_label"] == "Different values — needs review"
    assert {(v["value"], v["proposed"]) for v in ed["values"]} == {("15 June 2027", False), ("1 July 2027", True)}
    v1 = next(v for v in ed["values"] if not v["proposed"])
    assert v1["document_id"] and v1["source_revision"] == 1 and v1["anchor"]["clause"] == "clause 1: Effective date"
    assert "takes effect on 15 June 2027" in v1["anchor"]["sentence"]
    assert cap["status"] == "conflict"
    assert {(v["value"], v["proposed"]) for v in cap["values"]} == {("INR 3,000,000", False), ("INR 5,000,000", True)}
    cap_v1 = next(v for v in cap["values"] if not v["proposed"])
    assert cap_v1["anchor"]["clause"] == "clause 2: Liability cap" and "3,000,000" in cap_v1["anchor"]["sentence"]
    assert notice["status"] == "unknown" and notice["status_label"] == "Unknown — do not show 0 days"
    assert all(v["value"] == "Unknown" and v["numeric_value"] is None for v in notice["values"])
    assert any(v["file_original_name"] == "02_commercial_terms.pdf" for v in notice["values"])
    assert any("no notice-period clause" in v["anchor"]["sentence"].lower() for v in notice["values"])
    # anchor resolves to the exact source sentence in that immutable file
    anc = client.get(f"/api/files/{cap_v1['file_id']}/anchor?block_id={cap_v1['anchor']['block_id']}", headers=maya).json()
    assert anc["source_status"] == "ok" and "INR 3,000,000" in anc["block_text"] and anc["label"] == "Current version"
    # PDF anchor carries the page number
    term = next(v for v in cap["values"] if v["proposed"])
    anc2 = client.get(f"/api/files/{term['file_id']}/anchor?block_id={term['anchor']['block_id']}", headers=maya).json()
    assert anc2["page"] == 1 and "5,000,000" in anc2["block_text"]
    # missing stored file -> "Source unavailable" style label rather than wrong text
    from app.db import SessionLocal
    from app.models import StoredFile
    db = SessionLocal()
    row = db.get(StoredFile, term["file_id"])
    old_path = row.enc_path
    row.enc_path = "missing.enc"
    db.commit()
    db.close()
    r = client.get(f"/api/files/{term['file_id']}/preview", headers=maya)
    assert r.status_code == 409 and r.json()["error"]["code"] == "SOURCE_UNAVAILABLE"
    db = SessionLocal()
    db.get(StoredFile, term["file_id"]).enc_path = old_path
    db.commit()
    db.close()


def test_lawyer_correction_is_labelled_and_sources_stay(client):
    arjun, kabir = login(client, "arjun"), login(client, "kabir")
    r = client.post("/api/matters/A-ACQ-001/review-table/corrections",
                    json={"detail": "liability_cap", "value": "INR 4,000,000", "note": "Client business team"}, headers=arjun)
    assert r.status_code == 200
    c = r.json()
    assert c["label"] == "Lawyer correction — not partner approval" and c["approved"] is False and c["created_by"] == "A-EDITOR-1"
    table = client.get("/api/matters/A-ACQ-001/review-table", headers=kabir).json()
    cap = next(x for x in table["rows"] if x["detail"] == "liability_cap")
    assert cap["approved"] is False and len(cap["values"]) == 2  # document values unchanged
    assert cap["corrections"][0]["value"] == "INR 4,000,000" and "not partner approval" in cap["corrections"][0]["label"]
    # someone else cannot delete Arjun's correction; Arjun can
    assert client.delete(f"/api/matters/A-ACQ-001/review-table/corrections/{c['id']}", headers=kabir).status_code == 403
    assert client.delete(f"/api/matters/A-ACQ-001/review-table/corrections/{c['id']}", headers=arjun).status_code == 200
    assert client.post("/api/matters/A-ACQ-001/review-table/corrections", json={"detail": "bogus", "value": "x"}, headers=arjun).status_code == 400


def test_import_later_agreement_keeps_old_citations_intact(client, fresh):
    arjun = login(client, "arjun")
    before = {r["detail"]: r for r in client.get("/api/matters/A-ACQ-001/review-table", headers=arjun).json()["rows"]}
    v1_cap = next(v for v in before["liability_cap"]["values"] if not v["proposed"])
    # import the later draft (SRC-AGREEMENT revision 2)
    r = client.post("/api/matters/A-ACQ-001/import-later-agreement", headers=arjun)
    assert r.status_code == 200, r.text
    body = r.json()
    # import twice -> conflict, never overwritten
    assert client.post("/api/matters/A-ACQ-001/import-later-agreement", headers=arjun).status_code == 409
    files = client.get("/api/matters/A-ACQ-001/files", headers=arjun).json()["files"]
    old = next(f for f in files if f["id"] == v1_cap["file_id"])
    new = next(f for f in files if f["id"] == body["file_id"])
    assert old["archived"] is True and old["label"] == "Older version"
    assert new["source_revision"] == 2 and new["replaces_file_id"] == old["id"] and not new["archived"]
    # the old citation still opens the OLD file's exact sentence, not the new draft
    anc = client.get(f"/api/files/{v1_cap['file_id']}/anchor?block_id={v1_cap['anchor']['block_id']}", headers=arjun).json()
    assert anc["source_revision"] == 1 and anc["label"] == "Older version" and "INR 3,000,000" in anc["block_text"]
    assert "4,000,000" not in anc["block_text"]
    # old uploaded bytes still unchanged
    dl = client.get(f"/api/files/{v1_cap['file_id']}/download", headers=arjun)
    assert dl.status_code == 200 and dl.content == (get_settings().sample_dir / "sources" / "01_acquisition_agreement_v1.docx").read_bytes()
    # table now includes the later draft values with their own document + clause anchor
    after = {r["detail"]: r for r in client.get("/api/matters/A-ACQ-001/review-table", headers=arjun).json()["rows"]}
    v2_vals = [v for v in after["liability_cap"]["values"] if v["source_revision"] == 2]
    assert len(v2_vals) == 1 and v2_vals[0]["value"] == "INR 4,000,000" and v2_vals[0]["anchor"]["clause"] == "clause 3: Liability cap"
    assert v2_vals[0]["document_id"] == body["document_id"]
    # later draft values for date and notice
    dates2 = [v for v in after["effective_date"]["values"] if v["source_revision"] == 2]
    notice2 = [v for v in after["notice_period"]["values"] if v["kind"] == "document"]
    assert dates2[0]["value"] == "1 July 2027" and notice2[0]["value"] == "30 days" and "clause 4" in notice2[0]["anchor"]["clause"]
    # the "later agreement" is a distinct editable document; the first draft document is untouched
    assert body["document_id"] != v1_cap["document_id"]
    timeline = client.get(f"/api/documents/{v1_cap['document_id']}/timeline", headers=arjun).json()["revisions"]
    assert len(timeline) == 1


def test_comments_follow_moved_paragraph_break_when_deleted_and_reopen(client):
    maya, kabir = login(client, "maya"), login(client, "kabir")
    doc = doc_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT")
    br = branch_by_name(client, maya, doc["id"], "main")
    head = client.get(f"/api/branches/{br['id']}", headers=maya).json()["head_revision"]
    cap_block = next(b for b in head["blocks"] if "INR 3,000,000" in block_text(b))
    quote = "INR 3,000,000"
    start = block_text(cap_block).find(quote)
    r = client.post(f"/api/branches/{br['id']}/comments", headers=kabir,
                    json={"block_id": cap_block["id"], "start": start, "end": start + len(quote), "body": "Conflicts with commercial terms"})
    assert r.status_code == 200
    comment = r.json()
    assert comment["location_status"] == "anchored" and comment["author_id"] == "A-REVIEWER"
    # reply + resolve + reopen
    rep = client.post(f"/api/comments/{comment['id']}/replies", json={"body": "Maya to confirm"}, headers=maya)
    assert rep.status_code == 200 and rep.json()["root_id"] == comment["id"]
    assert client.post(f"/api/comments/{comment['id']}/resolve", headers=maya).json()["status"] == "resolved"
    assert client.post(f"/api/comments/{comment['id']}/reopen", headers=kabir).json()["status"] == "open"
    # comment with offsets that do not match the paragraph is rejected
    bad = client.post(f"/api/branches/{br['id']}/comments", headers=kabir,
                      json={"block_id": cap_block["id"], "start": 0, "end": 4, "quote": "XXXX", "body": "x"})
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "QUOTE_MISMATCH"

    # 1) move the cited clause: reorder blocks, same block id -> comment stays anchored to it
    blocks = list(head["blocks"])
    idx = next(i for i, b in enumerate(blocks) if b["id"] == cap_block["id"])
    blk = blocks.pop(idx)
    blocks.append(blk)
    r = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head["id"], "blocks": blocks}, headers=maya)
    assert r.status_code == 200
    cs = client.get(f"/api/branches/{br['id']}/comments", headers=kabir).json()["comments"]
    c = next(x for x in cs if x["id"] == comment["id"])
    assert c["location_status"] == "anchored" and c["block_id"] == cap_block["id"]
    assert "INR 3,000,000" in c["block_text"] and c["quote"] in c["block_text"]

    # 2) edit a different clause -> cited block unchanged, comment still anchored
    head2 = r.json()["revision"]
    blocks2 = edit_block(head2["blocks"], "This agreement takes effect on 1 July 2027.", contains="takes effect on")
    r2 = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head2["id"], "blocks": blocks2}, headers=maya)
    assert r2.status_code == 200
    cs = client.get(f"/api/branches/{br['id']}/comments", headers=kabir).json()["comments"]
    assert next(x for x in cs if x["id"] == comment["id"])["location_status"] == "anchored"

    # 3) delete the commented paragraph -> comment is kept, marked location_unresolved (never reattached elsewhere)
    head3 = r2.json()["revision"]
    blocks3 = [b for b in head3["blocks"] if b["id"] != cap_block["id"]]
    r3 = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head3["id"], "blocks": blocks3}, headers=maya)
    assert r3.status_code == 200
    cs = client.get(f"/api/branches/{br['id']}/comments", headers=kabir).json()["comments"]
    c = next(x for x in cs if x["id"] == comment["id"])
    assert c["location_status"] == "location_unresolved" and c["unresolved_reason"] == "block_deleted"
    assert c["body"] == "Conflicts with commercial terms" and c["quote"] == quote
    assert c["block_present"] is False
    assert client.get(f"/api/branches/{br['id']}/comments", headers=login(client, "leena")).status_code == 404
