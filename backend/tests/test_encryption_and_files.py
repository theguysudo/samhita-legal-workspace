"""Encryption at rest, upload validation, nested folders, move/rename, search, preview, download, activity."""
import io

from conftest import file_by_source, login
from app.config import get_settings
from app.security import load_encrypted


def _upload(client, headers, matter_id, name, data, **fields):
    return client.post(f"/api/matters/{matter_id}/files", headers=headers,
                       files={"file": (name, data)}, data=fields)


def test_files_are_encrypted_at_rest_and_originals_unchanged(fresh):
    client = fresh
    s = get_settings()
    maya = login(client, "maya")
    f = file_by_source(client, maya, "A-ACQ-001", "SRC-AGREEMENT", 1)
    src = (s.sample_dir / "sources" / "01_acquisition_agreement_v1.docx").read_bytes()
    # stored blob is ciphertext, does not contain plaintext markers or a zip header
    enc = (s.storage_dir / "files" / f["sha256"]).exists()
    import os
    enc_files = os.listdir(s.storage_dir / "files")
    assert len(enc_files) >= 8
    all_blobs = b"".join((s.storage_dir / "files" / n).read_bytes() for n in enc_files)
    assert b"PK\x03\x04" not in all_blobs and b"%PDF" not in all_blobs
    assert b"The Seller" not in all_blobs and b"Aravali" not in all_blobs and b"Konkan" not in all_blobs
    # download decrypts to the exact original bytes
    d = client.get(f"/api/files/{f['id']}/download", headers=maya)
    assert d.status_code == 200 and d.content == src
    assert d.headers["cache-control"] == "private, no-store"
    assert d.headers["content-disposition"].startswith("attachment;")
    # encrypted blob does not match plaintext
    from app.db import SessionLocal
    from app.models import StoredFile
    db = SessionLocal()
    row = db.get(StoredFile, f["id"])
    blob = (s.storage_dir / "files" / row.enc_path).read_bytes()
    assert blob != src and src not in blob
    assert load_encrypted(row.enc_path) == src
    db.close()


def test_upload_validation_type_and_size(client):
    maya = login(client, "maya")
    r = _upload(client, maya, "A-ACQ-001", "notes.txt", b"hello")
    assert r.status_code == 400 and r.json()["error"]["code"] == "UPLOAD_REJECTED"
    r = _upload(client, maya, "A-ACQ-001", "fake.docx", b"not a zip")
    assert r.status_code == 400
    r = _upload(client, maya, "A-ACQ-001", "fake.pdf", b"%PDF-broken")
    assert r.status_code == 400
    r = _upload(client, maya, "A-ACQ-001", "empty.pdf", b"")
    assert r.status_code == 400
    s = get_settings()
    old = s.max_upload_bytes
    s.max_upload_bytes = 100
    try:
        r = _upload(client, maya, "A-ACQ-001", "big.pdf", b"%PDF" + b"0" * 200)
        assert r.status_code == 400 and "limit" in r.json()["error"]["message"]
    finally:
        s.max_upload_bytes = old
    # editor can upload; reviewer cannot
    arjun, kabir = login(client, "arjun"), login(client, "kabir")
    pdf = (s.sample_dir / "sources" / "06_closing_checklist.pdf").read_bytes()
    assert _upload(client, kabir, "A-ACQ-001", "x.pdf", pdf).status_code == 403
    r = _upload(client, arjun, "A-ACQ-001", "extra checklist.pdf", pdf)
    assert r.status_code == 200
    new_id = r.json()["file"]["id"]
    pv = client.get(f"/api/files/{new_id}/preview", headers=arjun)
    assert pv.status_code == 200 and pv.headers["content-type"] == "application/pdf"
    txt = client.get(f"/api/files/{new_id}/text", headers=arjun).json()
    assert "Closing checklist" in txt["text"] and txt["pages"]
    # archive -> old link keeps working and is labelled
    r = client.post(f"/api/files/{new_id}/archive", json={"archived": True}, headers=arjun)
    assert r.status_code == 200 and r.json()["archived"] and r.json()["label"] == "Older version"
    assert client.get(f"/api/files/{new_id}/preview", headers=arjun).status_code == 200


def test_nested_folders_move_rename_search_activity(client):
    arjun = login(client, "arjun")
    r1 = client.post("/api/matters/A-ACQ-001/folders", json={"name": "Drafts"}, headers=arjun)
    assert r1.status_code == 200
    parent = r1.json()["id"]
    child = client.post("/api/matters/A-ACQ-001/folders", json={"name": "Closing", "parent_id": parent}, headers=arjun).json()
    assert child["parent_id"] == parent
    # blocks cycles
    bad = client.post(f"/api/folders/{parent}/move", json={"parent_id": child["id"]}, headers=arjun)
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "FOLDER_CYCLE"
    # upload a docx into the child folder and import it as an editable document
    data = (get_settings().sample_dir / "sources" / "05_requested_amendments.docx").read_bytes()
    up = _upload(client, arjun, "A-ACQ-001", "amendments copy.docx", data, folder_id=child["id"], import_document="true")
    assert up.status_code == 200, up.text
    fid, did = up.json()["file"]["id"], up.json()["document"]["id"]
    assert up.json()["file"]["folder_id"] == child["id"]
    # folder tree nests folder inside folder
    tree = client.get("/api/matters/A-ACQ-001/tree", headers=arjun).json()["tree"]
    drafts = next(n for n in tree if n.get("kind") != "file" and n["id"] == parent)
    closing = drafts["folders"][0]
    assert closing["id"] == child["id"] and closing["files"][0]["id"] == fid
    # rename + move
    assert client.patch(f"/api/files/{fid}", json={"name": "Renamed amendments.docx"}, headers=arjun).json()["name"] == "Renamed amendments.docx"
    assert client.post(f"/api/files/{fid}/move", json={"folder_id": None}, headers=arjun).json()["folder_id"] is None
    assert client.patch(f"/api/folders/{child['id']}", json={"name": "Closing docs"}, headers=arjun).json()["name"] == "Closing docs"
    # non-empty folder cannot be deleted
    assert client.delete(f"/api/folders/{parent}", headers=arjun).status_code == 409
    assert client.delete(f"/api/folders/{child['id']}", headers=arjun).status_code == 200  # now empty (file moved out)
    # search inside the matter finds file name and editable doc text, never returns other matters
    res = client.get("/api/matters/A-ACQ-001/search?q=liability", headers=arjun).json()
    kinds = {x["type"] for x in res["results"]}
    assert "document" in kinds
    assert all("matter_id" not in x or x.get("matter_id") == "A-ACQ-001" for x in res["results"])
    res2 = client.get("/api/matters/B-MATTER-001/search?q=Konkan", headers=arjun)
    assert res2.status_code == 404
    # another matter's search cannot see this matter's content
    res3 = client.get("/api/matters/A-ACQ-001/search?q=Konkan", headers=arjun).json()
    assert res3["results"] == []
    # a valid folder move (into a sibling folder) is recorded
    other = client.post("/api/matters/A-ACQ-001/folders", json={"name": "Archive"}, headers=arjun).json()
    mvd = client.post(f"/api/folders/{parent}/move", json={"parent_id": other["id"]}, headers=arjun)
    assert mvd.status_code == 200 and mvd.json()["parent_id"] == other["id"]
    # activity records upload, rename, move, folder move — without document text
    acts = client.get("/api/matters/A-ACQ-001/activity", headers=arjun).json()["activity"]
    actions = {a["action"] for a in acts}
    assert {"file.uploaded", "file.renamed", "file.moved", "folder.created", "folder.moved"} <= actions
    assert all("Seller" not in str(a) and "INR" not in str(a) and "Konkan" not in str(a) for a in acts)
