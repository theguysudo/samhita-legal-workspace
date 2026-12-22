"""Seed/reset: load sample_data/seed_data.json + source_manifest.json + sources into a clean local DB."""
import hashlib
import json
import shutil
from pathlib import Path

from sqlalchemy import select

from .config import get_settings
from .db import Base, SessionLocal, engine, init_db
from .docx_io import block_text
from .file_service import create_document_from_file, store_file
from .models import (
    Branch, CaseContext, Client, Document, Firm, Folder, Matter, MatterMembership, Revision, StoredFile, User,
)
from .security import password_hash

TITLES = {
    "01_acquisition_agreement_v1.docx": "Acquisition agreement — first draft (source V1)",
    "03_bilingual_client_note.docx": "Client instructions / ग्राहक के निर्देश",
    "05_requested_amendments.docx": "Requested amendments for review",
    "07_acquisition_agreement_v2.docx": "Acquisition agreement — replacement source V2",
    "09_malabar_supplier_agreement.docx": "Malabar supplier agreement",
}
PDF_FOLDER = "Review sources"


def reset_storage() -> None:
    s = get_settings()
    files = s.storage_dir / "files"
    if files.exists():
        shutil.rmtree(files)
    s.storage_dir.mkdir(parents=True, exist_ok=True)


def reset_db() -> None:
    s = get_settings()
    engine.dispose()
    for suffix in ("", "-wal", "-shm"):
        p = Path(str(s.db_path) + suffix)
        if p.exists():
            p.unlink()
    s.db_path.parent.mkdir(parents=True, exist_ok=True)
    init_db()


def seed(reset: bool = True) -> dict:
    s = get_settings()
    if reset:
        reset_db()
        reset_storage()
    else:
        init_db()
    db = SessionLocal()
    try:
        seed_data = json.loads((s.sample_dir / "seed_data.json").read_text(encoding="utf-8"))
        manifest = json.loads((s.sample_dir / "source_manifest.json").read_text(encoding="utf-8"))
        password = s.demo_password
        if db.get(Firm, seed_data["firms"][0]["id"]) is not None:
            return {"status": "already_seeded", "note": "Database already contains seed data; run with reset to rebuild."}
        for f in seed_data["firms"]:
            db.add(Firm(id=f["id"], name=f["name"]))
        db.flush()
        for c in seed_data["clients"]:
            db.add(Client(id=c["id"], firm_id=c["firm_id"], name=c["name"]))
        db.flush()
        for m in seed_data["matters"]:
            db.add(Matter(id=m["id"], firm_id=m["firm_id"], client_id=m["client_id"], name=m["name"]))
        db.flush()
        # Demo usernames mirror the frontend handles; designation/access tier feed the admin panel.
        _PROFILE = {
            "A-PARTNER": ("maya.sen", "Senior Partner", "full", False),
            "A-EDITOR": ("arjun.rao", "Senior Associate", "executive", False),
            "B-EDITOR": ("nisha.verma", "Associate", "standard", False),
            "B-REVIEWER": ("kabir.das", "Client reviewer", "reviewer", False),
            "C-REVIEWER": ("rohan.iyer", "Client reviewer", "basic", False),
            "B2-PARTNER": ("leena.shah", "Partner", "full", False),
            "B2-EDITOR": ("priya.menon", "Associate", "executive", False),
        }
        for u in seed_data["users"]:
            uname, desig, access, is_admin = _PROFILE.get(u["id"], (u["email"].split("@")[0].replace(".", "-"), "", "standard", False))
            db.add(User(id=u["id"], firm_id=u["firm_id"], name=u["name"], email=u["email"].lower(),
                        username=uname, designation=desig, access_level=access, is_admin=is_admin,
                        role=u["role"], password_hash=password_hash(password), active=True))
        db.flush()
        # Dedicated workspace administrator account — separate password from employee demo accounts.
        first_firm = seed_data["firms"][0]["id"]
        db.add(User(id="A-ADMIN", firm_id=first_firm, name="Platform Admin", email="admin@mehtarao.example",
                    username="admin", designation="Workspace Administrator", access_level="full",
                    is_admin=True, role="partner", password_hash=password_hash(s.admin_password), active=True))
        db.flush()
        for mm in seed_data["matter_memberships"]:
            db.add(MatterMembership(user_id=mm["user_id"], matter_id=mm["matter_id"], role=mm["role"], added_by=None))
        db.flush()

        # Map manifest file path -> source metadata; the later agreement (rev 2) is intentionally NOT imported.
        src_meta = {}
        for item in manifest["logical_source_revisions"]:
            for f in item["files"]:
                src_meta[f["path"]] = {"source_id": item["source_id"], "source_revision": item["source_revision"],
                                       "matter_id": item["matter_id"], "sha256": f["sha256"]}
        admin = "A-PARTNER"
        imported = []
        folders: dict[tuple[str, str], Folder] = {}

        def folder(matter_id: str, name: str) -> Folder:
            key = (matter_id, name)
            if key not in folders:
                f = Folder(id=f"fld_{hashlib.sha1(f'{matter_id}:{name}'.encode()).hexdigest()[:10]}",
                           matter_id=matter_id, parent_id=None, name=name, created_by=admin)
                db.add(f)
                db.flush()
                folders[key] = f
            return folders[key]

        for item in manifest["logical_source_revisions"]:
            if item.get("replaces_source_revision"):
                continue  # later Sahyadri agreement stays out until the source-replacement check imports it
            for f in item["files"]:
                path = s.sample_dir / f["path"]
                data = path.read_bytes()
                assert hashlib.sha256(data).hexdigest() == f["sha256"], f"hash mismatch for {f['path']}"
                filename = path.name
                is_docx = filename.endswith(".docx")
                fld = None if is_docx else folder(item["matter_id"], PDF_FOLDER)
                sf = store_file(db, item["matter_id"], filename, data, admin,
                                display_name=TITLES.get(filename, filename),
                                folder_id=fld.id if fld else None,
                                source_id=item["source_id"], source_revision=item["source_revision"])
                doc = None
                if is_docx:
                    doc = create_document_from_file(db, sf, TITLES.get(filename, filename), admin)
                imported.append({"file_id": sf.id, "document_id": doc.id if doc else None,
                                 "source_id": sf.source_id, "source_revision": sf.source_revision})
        db.flush()

        # One case instruction for the Sahyadri matter (context-versioning / AI context-removal demo).
        note_file = db.scalar(select(StoredFile).where(StoredFile.matter_id == "A-ACQ-001",
                                                       StoredFile.source_id == "SRC-CLIENT-NOTE"))
        ctx_text = "Preserve the confidentiality clause. The partner must approve the final document. Send the revised draft for review by 30 June 2027 at 17:00 Asia/Kolkata. The notice period is not yet agreed."
        ctx = CaseContext(id="ctx_client_note", matter_id="A-ACQ-001", root_id="ctx_client_note", version=1,
                          title="Client instruction — 18 June 2027", text=ctx_text,
                          source_ref=f"file:{note_file.id}:rev{note_file.source_revision}" if note_file else "manual",
                          status="active", created_by=admin)
        db.add(ctx)
        db.commit()
        from .services_config import refresh_runtime
        refresh_runtime(db)
        return {"status": "seeded", "password": password, "imported": imported,
                "users": [u["email"] for u in seed_data["users"]],
                "admin": "admin@mehtarao.example"}
    finally:
        db.close()
