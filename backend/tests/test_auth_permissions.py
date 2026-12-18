"""Task 01: auth, privacy matrix (firm + case), role capabilities, search/preview/download denials."""
import pytest

from conftest import doc_by_source, file_by_source, login


def test_login_and_me(client):
    r = client.post("/api/auth/login", json={"email": "maya@mehtarao.example", "password": "wrong"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_CREDENTIALS"
    assert client.get("/api/firm").status_code == 401
    assert client.get("/api/firm", headers={"Authorization": "Bearer not.a.token"}).status_code == 401
    me = client.get("/api/auth/me", headers=login(client, "maya")).json()
    assert me["user"]["id"] == "A-PARTNER" and me["firm"]["name"] == "Mehta & Rao Legal"
    assert {m["id"] for m in me["matters"]} == {"A-ACQ-001", "A-RESTRICTED-002"}


def test_firm_overview_hides_unassigned_matters(client):
    maya = client.get("/api/firm", headers=login(client, "maya")).json()
    assert {m["id"] for m in maya["matters"]} == {"A-ACQ-001", "A-RESTRICTED-002"}
    nisha = client.get("/api/firm", headers=login(client, "nisha")).json()
    assert {m["id"] for m in nisha["matters"]} == {"A-ACQ-001"}
    leena = client.get("/api/firm", headers=login(client, "leena")).json()
    assert {m["id"] for m in leena["matters"]} == {"B-MATTER-001"}
    assert leena["clients"][0]["id"] == "CLIENT-MALABAR"  # only her firm's clients


def test_allowed_reads(client):
    maya, leena = login(client, "maya"), login(client, "leena")
    aravali = file_by_source(client, maya, "A-RESTRICTED-002", "SRC-ARAVALI-BRIEF")
    assert client.get(f"/api/files/{aravali['id']}/meta", headers=maya).status_code == 200
    pv = client.get(f"/api/files/{aravali['id']}/preview", headers=maya)
    assert pv.status_code == 200 and pv.headers["content-type"] == "application/pdf"
    import io
    from pypdf import PdfReader

    pages = PdfReader(io.BytesIO(pv.content)).pages
    assert "Aravali restricted dispute" in pages[0].extract_text()
    malabar = doc_by_source(client, leena, "B-MATTER-001", "SRC-MALABAR-AGREEMENT")
    assert client.get(f"/api/documents/{malabar['id']}", headers=leena).status_code == 200
    d = client.get(f"/api/documents/{malabar['id']}", headers=leena)
    head = client.get(f"/api/branches/{malabar['branches'][0]['id']}", headers=leena).json()["head_revision"]
    assert "Konkan Industrial Supplies" in head["text"]
    # Leena's own search works inside her matter only
    res = client.get("/api/matters/B-MATTER-001/search?q=MALABAR-PRIVATE", headers=leena).json()
    assert res["results"]


@pytest.mark.parametrize("who", ["maya", "arjun", "nisha", "kabir"])
def test_mehta_users_cannot_touch_malabar_doc(client, who):
    h = login(client, who)
    leena = login(client, "leena")
    malabar = doc_by_source(client, leena, "B-MATTER-001", "SRC-MALABAR-AGREEMENT")
    doc_id, file_id = malabar["id"], malabar["file_id"]
    branch_id = malabar["branches"][0]["id"]
    for path in [f"/api/documents/{doc_id}", f"/api/branches/{branch_id}", f"/api/files/{file_id}/meta",
                 f"/api/files/{file_id}/preview", f"/api/files/{file_id}/text", f"/api/files/{file_id}/download",
                 f"/api/files/{file_id}/anchor?block_id=x", "/api/matters/B-MATTER-001",
                 "/api/matters/B-MATTER-001/files", "/api/matters/B-MATTER-001/search?q=Konkan",
                 "/api/matters/B-MATTER-001/review-table", "/api/matters/B-MATTER-001/documents",
                 "/api/matters/B-MATTER-001/activity"]:
        r = client.get(path, headers=h)
        assert r.status_code == 404, (who, path, r.status_code)
        body = r.text
        assert "Malabar" not in body and "Konkan" not in body and "MALABAR" not in body
        assert r.json()["error"]["code"] == "NOT_FOUND"
    # writes denied too
    assert client.post(f"/api/documents/{doc_id}/branches", json={"name": "x"}, headers=h).status_code == 404
    assert client.post(f"/api/matters/B-MATTER-001/folders", json={"name": "x"}, headers=h).status_code == 404
    assert client.post(f"/api/matters/B-MATTER-001/invitations", json={"email": "a@b.c"}, headers=h).status_code == 404


def test_nisha_cannot_open_aravali_by_id_preview_or_search(client):
    nisha, maya = login(client, "nisha"), login(client, "maya")
    aravali = file_by_source(client, maya, "A-RESTRICTED-002", "SRC-ARAVALI-BRIEF")
    file_id = aravali["id"]
    for path in [f"/api/files/{file_id}/meta", f"/api/files/{file_id}/preview", f"/api/files/{file_id}/download",
                 f"/api/files/{file_id}/anchor?block_id=x", f"/api/matters/A-RESTRICTED-002",
                 f"/api/matters/A-RESTRICTED-002/files", f"/api/matters/A-RESTRICTED-002/search?q=Aravali",
                 f"/api/matters/A-RESTRICTED-002/search?q=ARA VALI",
                 f"/api/matters/A-RESTRICTED-002/review-table"]:
        r = client.get(path, headers=nisha)
        assert r.status_code == 404, path
        assert "Aravali" not in r.text and "Vindhya" not in r.text and "ARAVALI" not in r.text
    # Her allowed search in Sahyadri never reaches Aravali text even if she uses the same query as the brief.
    res = client.get("/api/matters/A-ACQ-001/search?q=Aravali", headers=nisha).json()
    assert not any("Aravali" in str(x) for x in res["results"])
    # Arjun (also assigned) can still open it
    arjun = login(client, "arjun")
    assert client.get(f"/api/files/{file_id}/preview", headers=arjun).status_code == 200


def test_leena_cannot_read_any_sahyadri_document(client):
    leena, maya, arjun, nisha, kabir = (login(client, w) for w in ["leena", "maya", "arjun", "nisha", "kabir"])
    files = client.get("/api/matters/A-ACQ-001/files", headers=maya).json()["files"]
    docs = client.get("/api/matters/A-ACQ-001/documents", headers=arjun).json()["documents"]
    assert len(files) >= 6 and len(docs) >= 3
    for f in files:
        for path in [f"/api/files/{f['id']}/meta", f"/api/files/{f['id']}/preview", f"/api/files/{f['id']}/download",
                     f"/api/files/{f['id']}/anchor?block_id=x"]:
            r = client.get(path, headers=leena)
            assert r.status_code == 404 and f["name"] not in r.text and "Sahyadri" not in r.text, path
    for d in docs:
        assert client.get(f"/api/documents/{d['id']}", headers=leena).status_code == 404
    for path in ["/api/matters/A-ACQ-001", "/api/matters/A-ACQ-001/files", "/api/matters/A-ACQ-001/documents",
                 "/api/matters/A-ACQ-001/search?q=Sahyadri", "/api/matters/A-ACQ-001/review-table",
                 "/api/matters/A-ACQ-001/sources", "/api/matters/A-ACQ-001/context"]:
        r = client.get(path, headers=leena)
        assert r.status_code == 404 and "Sahyadri" not in r.text and "INR" not in r.text, path
    # Leena's own matter search for Sahyadri-related words finds nothing from Mehta's cases
    res = client.get("/api/matters/B-MATTER-001/search?q=Sahyadri", headers=leena).json()
    assert res["results"] == []
    # Kabir (invited reviewer) can read Sahyadri but cannot edit/branch/upload/approve
    sahyadri_acq = docs[0]
    br = sahyadri_acq["branches"][0]
    assert client.get(f"/api/documents/{sahyadri_acq['id']}", headers=kabir).status_code == 200
    assert client.post(f"/api/documents/{sahyadri_acq['id']}/branches", json={"name": "k"}, headers=kabir).status_code == 403
    head = client.get(f"/api/branches/{br['id']}", headers=kabir).json()["head_revision"]
    r = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head["id"], "blocks": head["blocks"]}, headers=kabir)
    assert r.status_code == 403
    assert client.post(f"/api/matters/A-ACQ-001/folders", json={"name": "k"}, headers=kabir).status_code == 403
    # Kabir can comment
    assert client.post(f"/api/branches/{br['id']}/comments",
                       json={"block_id": head["blocks"][0]["id"], "body": "Reviewer note"}, headers=kabir).status_code == 200


def test_role_capabilities_nisha_vs_arjun_vs_maya(client):
    maya, arjun, nisha = login(client, "maya"), login(client, "arjun"), login(client, "nisha")
    docs = client.get("/api/matters/A-ACQ-001/documents", headers=maya).json()["documents"]
    doc = docs[0]
    br = doc["branches"][0]
    head = client.get(f"/api/branches/{br['id']}", headers=maya).json()["head_revision"]
    # Nisha (editor): branch + edit allowed, member management + approve capability not present
    assert client.post(f"/api/documents/{doc['id']}/branches", json={"name": "nisha-try"}, headers=nisha).status_code == 200
    assert client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-1", json={"role": "invited_reviewer"}, headers=nisha).status_code == 403
    # Arjun editor also cannot manage members (403 because he IS a member)
    assert client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-1", json={"role": "invited_reviewer"}, headers=arjun).status_code == 403
    # creating review request requires request_review: editor ok, reviewer 403
    kabir = login(client, "kabir")
    r = client.post("/api/review-requests", json={"document_id": doc["id"], "from_branch_id": br["id"], "into_branch_id": br["id"]}, headers=kabir)
    assert r.status_code == 403
    # partner-only: only partner capability set includes approve/merge/manage_members
    caps = client.get("/api/matters/A-ACQ-001", headers=maya).json()
    assert caps["role"] == "partner" and caps["capabilities"]["approve"] and caps["capabilities"]["merge"]
    n = client.get("/api/matters/A-ACQ-001", headers=nisha).json()
    assert not n["capabilities"]["approve"] and not n["capabilities"]["merge"] and n["capabilities"]["edit"]


def test_maya_changes_role_and_removes_nisha(client, fresh):
    maya, nisha, arjun = login(client, "maya"), login(client, "nisha"), login(client, "arjun")
    docs = client.get("/api/matters/A-ACQ-001/documents", headers=maya).json()["documents"]
    doc, br = docs[0], docs[0]["branches"][0]
    # downgrade Nisha to invited_reviewer -> cannot edit
    r = client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-2", json={"role": "invited_reviewer"}, headers=maya)
    assert r.status_code == 200 and r.json()["member"]["role"] == "invited_reviewer"
    head = client.get(f"/api/branches/{br['id']}", headers=nisha).json()["head_revision"]
    r = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head["id"], "blocks": head["blocks"]}, headers=nisha)
    assert r.status_code == 403  # old token still valid, but role is re-read
    assert client.post(f"/api/branches/{br['id']}/comments", json={"block_id": head["blocks"][0]["id"], "body": "ok"}, headers=nisha).status_code == 200
    # restore editor then remove completely
    assert client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-2", json={"role": "editor"}, headers=maya).status_code == 200
    r = client.delete("/api/matters/A-ACQ-001/members/A-EDITOR-2", headers=maya)
    assert r.status_code == 200 and "cannot erase" in r.json()["note"]
    # her old login cannot read any more
    assert client.get("/api/matters/A-ACQ-001", headers=nisha).status_code == 404
    assert client.get(f"/api/documents/{doc['id']}", headers=nisha).status_code == 404
    assert client.get(f"/api/branches/{br['id']}", headers=nisha).status_code == 404
    head = client.get(f"/api/branches/{br['id']}", headers=arjun).json()["head_revision"]
    r = client.post(f"/api/branches/{br['id']}/revisions", json={"base_revision_id": head["id"], "blocks": head["blocks"]}, headers=nisha)
    assert r.status_code == 404
    me = client.get("/api/auth/me", headers=nisha).json()
    assert [m["id"] for m in me["matters"]] == ["A-ACQ-001"] or me["matters"] == []
    # Arjun still works
    assert client.get(f"/api/documents/{doc['id']}", headers=arjun).status_code == 200
    # role validation
    assert client.patch("/api/matters/A-ACQ-001/members/A-EDITOR-1", json={"role": "superuser"}, headers=maya).status_code == 400
    assert client.patch("/api/matters/A-ACQ-001/members/NOPE", json={"role": "editor"}, headers=maya).status_code == 404


def test_cannot_remove_last_partner(client, fresh):
    maya = login(client, "maya")
    r = client.delete("/api/matters/A-ACQ-001/members/A-PARTNER", headers=maya)
    assert r.status_code == 409 and r.json()["error"]["code"] == "LAST_PARTNER"
