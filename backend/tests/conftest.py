"""Test config: isolated DB/storage under tmp, seeded once per test session, reset helper per test."""
import os
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

_TMP = Path(tempfile.mkdtemp(prefix="vaidh_test_"))
os.environ["VAIDH_DB_PATH"] = str(_TMP / "test.db")
os.environ["VAIDH_STORAGE_DIR"] = str(_TMP / "storage")
os.environ["DEMO_PASSWORD"] = "samhita-demo"
os.environ["ADMIN_PASSWORD"] = "Admin-Test@2027"
os.environ["JWT_SECRET"] = "test-only-jwt-secret-0123456789abcdefghijklmnop"
os.environ["INVITATION_TTL_HOURS"] = "24"
# Keep tests offline/deterministic even when a developer's backend/.env has real AI keys:
# config._load_dotenv uses setdefault, so explicitly blank keys win over the local .env file.
os.environ["AI_ALLOWED_SERVICES"] = "demo,nvidia,groq"
os.environ["GROQ_API_KEY"] = ""
os.environ["NVIDIA_API_KEY"] = ""
os.environ["WRITING_PROVIDER"] = "groq"
os.environ["EXA_API_KEY"] = ""
os.environ["EXA_ENABLED"] = "0"
os.environ["BREVO_API_KEY"] = ""
os.environ["RESEND_API_KEY"] = ""
os.environ["EMAIL_FROM"] = ""
os.environ["EMAIL_ENABLED"] = "0"
os.environ["PUBLIC_BASE_URL"] = "http://localhost:3000"

from fastapi.testclient import TestClient  # noqa: E402

from app.config import reload_settings  # noqa: E402
from app.db import SessionLocal, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import reset_db, reset_storage, seed  # noqa: E402

reload_settings()

PASSWORD = "samhita-demo"
_ACCOUNTS = {
    "maya": "maya@mehtarao.example", "arjun": "arjun@mehtarao.example", "nisha": "nisha@mehtarao.example",
    "kabir": "kabir@reviewer.example", "leena": "leena@iyermenon.example",
}


@pytest.fixture(scope="session")
def client():
    seed(reset=True)
    return TestClient(app)


def _reset_all():
    engine.dispose()
    reset_db()
    reset_storage()
    seed(reset=False)


@pytest.fixture()
def fresh(client):
    """Reset DB + encrypted storage before AND after a test that mutates lasting state."""
    _reset_all()
    yield client
    _reset_all()


def login(client, who: str) -> dict:
    email = _ACCOUNTS.get(who, who)
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def login_as_new(client, email, name, role=None):
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def doc_by_source(client, headers, matter_id, source_id, archived=False):
    r = client.get(f"/api/matters/{matter_id}/documents", headers=headers)
    assert r.status_code == 200, r.text
    for d in r.json()["documents"]:
        if d["source_id"] == source_id and bool(d["archived"]) == archived:
            return d
    raise AssertionError(f"no document for {source_id}")


def file_by_source(client, headers, matter_id, source_id, source_revision=None, archived=False):
    r = client.get(f"/api/matters/{matter_id}/files", headers=headers)
    assert r.status_code == 200, r.text
    for f in r.json()["files"]:
        if f["source_id"] == source_id and (source_revision is None or f["source_revision"] == source_revision):
            if bool(f["archived"]) == archived:
                return f
    raise AssertionError(f"no file for {source_id}")


def branch_by_name(client, headers, doc_id, name="main"):
    r = client.get(f"/api/documents/{doc_id}/branches", headers=headers)
    assert r.status_code == 200, r.text
    for b in r.json()["branches"]:
        if b["name"] == name:
            return b
    raise AssertionError(f"no branch {name}")


def edit_block(blocks, text, block_id=None, contains=None):
    """Return a copy of blocks with one block's text replaced (single plain run)."""
    out = []
    done = False
    for b in blocks:
        txt = "".join(r["text"] for r in b["runs"])
        if not done and ((block_id and b["id"] == block_id) or (contains and contains in txt)):
            out.append({**b, "runs": [{"text": text, "bold": False, "italic": False}]})
            done = True
        else:
            out.append({**b})
    assert done, "block to edit not found"
    return out


def append_block(blocks, text, block_id="new_block_1"):
    return blocks + [{"id": block_id, "type": "paragraph", "runs": [{"text": text, "bold": False, "italic": False}]}]


def delete_block(blocks, block_id):
    return [b for b in blocks if b["id"] != block_id]
