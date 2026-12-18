"""Task 02: documents, branches, immutable revisions, DOCX export, comments, sources, review table, context."""
import io
import zipfile

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .deps import (
    bad_request, branch_access, comment_access, conflict, doc_access, forbidden, get_current_user, has_cap,
    idem_lookup, idem_remember, log, not_found, require, revision_access,
)
from .doc_service import (
    _comment_reanchor, apply_edit, comment_out, create_branch, new_id, rev_out, save_revision,
)
from .docx_io import docx_from_blocks
from .file_service import UploadError, import_replacement_agreement
from .models import (
    Branch, CaseContext, Comment, Document, DocumentSourceLink, EditConflict, Matter, Revision, ReviewCorrection,
    StoredFile, utcnow,
)
from .realtime import hub
from .review_rules import DETAILS, build_review_table, extract_findings_for_file

router = APIRouter(prefix="/api")


def branch_out(db: Session, b: Branch) -> dict:
    head = db.get(Revision, b.head_revision_id) if b.head_revision_id else None
    return {"id": b.id, "document_id": b.document_id, "name": b.name, "is_default": b.is_default,
            "head_revision_id": b.head_revision_id, "base_revision_id": b.base_revision_id,
            "created_by": b.created_by, "created_at": b.created_at.isoformat() + "Z",
            "head_seq": head.seq if head else None, "created_seq": head.seq if head else None,
            "head_at": head.created_at.isoformat() + "Z" if head else None}


def document_out(db: Session, d: Document, with_branches: bool = True) -> dict:
    f = db.get(StoredFile, d.file_id) if d.file_id else None
    out = {"id": d.id, "matter_id": d.matter_id, "title": d.title, "file_id": d.file_id,
           "source_id": d.source_id, "source_revision": d.source_revision, "created_by": d.created_by,
           "archived": d.archived, "created_at": d.created_at.isoformat() + "Z",
           "source_file": {"id": f.id, "name": f.name, "archived": f.archived,
                           "source_revision": f.source_revision, "label": "Older version" if f.archived else "Current version"} if f else None}
    if with_branches:
        out["branches"] = [branch_out(db, b) for b in db.scalars(
            select(Branch).where(Branch.document_id == d.id).order_by(Branch.created_at)).all()]
    return out


@router.get("/matters/{matter_id}/documents")
def list_documents(matter_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    docs = db.scalars(select(Document).where(Document.matter_id == matter_id).order_by(Document.created_at)).all()
    return {"documents": [document_out(db, d) for d in docs]}


@router.get("/documents/{doc_id}")
def get_document(doc_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d = doc_access(db, user, doc_id, "view")
    out = document_out(db, d)
    out["can"] = {"edit": has_cap(m, "edit"), "comment": has_cap(m, "comment"), "branch": has_cap(m, "branch"),
                  "approve": has_cap(m, "approve"), "request_review": has_cap(m, "request_review")}
    out["sources"] = []
    for s in db.scalars(select(DocumentSourceLink).where(DocumentSourceLink.document_id == d.id)).all():
        f = db.get(StoredFile, s.file_id)
        out["sources"].append({"file_id": s.file_id, "source_id": s.source_id, "source_revision": s.source_revision,
                               "relation": s.relation, "file_name": f.name if f else None,
                               "archived": f.archived if f else None})
    return out


@router.get("/documents/{doc_id}/branches")
def list_branches(doc_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    doc_access(db, user, doc_id, "view")
    return {"branches": [branch_out(db, b) for b in db.scalars(
        select(Branch).where(Branch.document_id == doc_id).order_by(Branch.created_at)).all()]}


@router.post("/documents/{doc_id}/branches")
async def post_branch(doc_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d = doc_access(db, user, doc_id, "branch")
    name = (body.get("name") or "").strip()
    if not name or len(name) > 60 or "/" in name or "\\" in name or any(ord(ch) < 32 for ch in name):
        raise bad_request("INVALID_NAME", "Branch name is required (max 60 chars, no slashes)")
    # Default: branch from the document's default branch head (or a specific saved revision if given).
    from_rev = body.get("from_revision_id")
    if not from_rev:
        default = db.scalar(select(Branch).where(Branch.document_id == doc_id, Branch.is_default.is_(True))) or \
            db.scalar(select(Branch).where(Branch.document_id == doc_id).order_by(Branch.created_at))
        if default is None or not default.head_revision_id:
            raise not_found()
        from_rev = default.head_revision_id
    existing = db.scalar(select(Branch).where(Branch.document_id == doc_id, Branch.name == name))
    if existing is not None:
        raise conflict("BRANCH_EXISTS", "A branch with this name already exists in the document")
    try:
        b = create_branch(db, d, name, from_rev, user.id)
    except ValueError:
        raise bad_request("REVISION_NOT_FOUND", "Starting revision was not found in this document")
    log(db, matter.id, user.id, "branch.created", "branch", b.id, {"document_id": d.id, "from_revision": from_rev})
    db.commit()
    out = branch_out(db, b)
    out["head_revision"] = rev_out(db.get(Revision, b.head_revision_id))
    return out


@router.get("/branches/{branch_id}")
def get_branch(branch_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b = branch_access(db, user, branch_id, "view")
    head = db.get(Revision, b.head_revision_id) if b.head_revision_id else None
    out = branch_out(db, b)
    out["document"] = {"id": d.id, "title": d.title, "matter_id": d.matter_id}
    out["head_revision"] = rev_out(head) if head else None
    out["can"] = {"edit": has_cap(m, "edit"), "comment": has_cap(m, "comment"), "branch": has_cap(m, "branch")}
    return out


@router.get("/branches/{branch_id}/revisions")
def list_revisions(branch_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    branch_access(db, user, branch_id, "view")
    revs = db.scalars(select(Revision).where(Revision.branch_id == branch_id).order_by(Revision.seq.desc())).all()
    return {"revisions": [rev_out(r, full=False) for r in revs]}


@router.get("/revisions/{revision_id}")
def get_revision(revision_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b, r = revision_access(db, user, revision_id, "view")
    out = rev_out(r, b)
    out["is_head"] = b.head_revision_id == r.id
    out["merged_from_revisions"] = [rev_out(db.get(Revision, x), full=False) for x in (r.merged_from or []) if db.get(Revision, x)]
    return out


@router.post("/branches/{branch_id}/revisions/{revision_id}/restore")
async def restore_revision(branch_id: str, revision_id: str, body: dict | None = None, user=Depends(get_current_user),
                           db: Session = Depends(get_db)):
    """Restore old text as a NEW revision after the current head (history stays immutable)."""
    matter, m, d, b = branch_access(db, user, branch_id, "edit")
    old = db.get(Revision, revision_id)
    if old is None or old.document_id != d.id:
        raise not_found()
    head = db.get(Revision, b.head_revision_id) if b.head_revision_id else None
    r = save_revision(db, b, user.id, [dict(x) for x in old.blocks], kind="restore",
                      note=(body or {}).get("note") or f"Restored text from revision {old.id}",
                      parent_id=head.id if head else None)
    _comment_reanchor(db, d.id, b.id, r)
    log(db, matter.id, user.id, "revision.restored", "revision", r.id,
        {"restored_from": old.id, "branch_id": b.id, "parent_id": r.parent_id})
    db.commit()
    await hub.broadcast(b.id, {"type": "revision_saved", "branch_id": b.id, "revision_id": r.id,
                               "revision": rev_out(r), "author_id": user.id, "editor_id": None})
    return rev_out(r)


# ---- save edit (idempotent, offline friendly) ---------------------------------

@router.post("/branches/{branch_id}/revisions")
async def save_edit(branch_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Save a full-block snapshot edit against base_revision_id.

    Body: {base_revision_id, blocks, note, op_id}. A repeated op_id returns the original response once.
    """
    matter, m, d, b = branch_access(db, user, branch_id, "edit")
    blocks = body.get("blocks")
    if not isinstance(blocks, list):
        raise bad_request("INVALID_BLOCKS", "blocks must be a list")
    for blk in blocks:
        if (not isinstance(blk, dict) or not isinstance(blk.get("runs"), list)
                or not isinstance(blk.get("id", ""), str) or not isinstance(blk.get("type", "paragraph"), str)):
            raise bad_request("INVALID_BLOCKS", "Each block needs id, type and runs")
        for run in blk["runs"]:
            if not isinstance(run, dict) or not isinstance(run.get("text", ""), str):
                raise bad_request("INVALID_BLOCKS", "Each run needs text")
    op_id = body.get("op_id")
    if op_id is not None and (not isinstance(op_id, str) or not op_id.strip() or len(op_id) > 128):
        raise bad_request("INVALID_OP_ID", "op_id must be a non-empty string (max 128 chars)")
    if op_id:
        op_id = op_id.strip()
    payload = {"branch_id": branch_id, "base_revision_id": body.get("base_revision_id"), "blocks": blocks,
               "note": body.get("note", "")}
    cached = idem_lookup(db, op_id, user, "edit", payload)
    if cached is not None:
        cached = dict(cached)
        cached["idempotent_replay"] = True
        cached["current_head_revision_id"] = b.head_revision_id
        return cached
    try:
        res = apply_edit(db, b, user.id, body.get("base_revision_id"), blocks, note=body.get("note") or "")
    except ValueError as exc:
        raise conflict("UNKNOWN_BASE", "The base revision does not belong to this branch's history; refresh and try again")
    if res["status"] == "saved":
        r = res["revision"]
        log(db, matter.id, user.id, "revision.saved", "revision", r.id,
            {"branch_id": b.id, "parent_id": r.parent_id, "kind": r.kind, "op_id": op_id,
             "auto_merged": bool(res.get("auto_merged"))})
        out = {"status": "saved", "revision": rev_out(r, b), "idempotent_replay": False,
               "conflict": None, "auto_merged": bool(res.get("auto_merged")),
               "anchored_changes": res.get("anchored_changes", []),
               "note": "Saved" if not res.get("auto_merged") else "Saved — your offline edit was combined with newer changes on this branch."}
        try:
            idem_remember(db, op_id, user, matter.id, "edit", payload, out)
            db.commit()
        except IntegrityError:
            # Two concurrent requests with the same op_id: one wins; the loser replays the stored result
            # (or gets OP_ID_REUSED if the payload differs) and never creates a second revision.
            db.rollback()
            cached = idem_lookup(db, op_id, user, "edit", payload)
            if cached is not None:
                cached = dict(cached)
                cached["idempotent_replay"] = True
                cached["current_head_revision_id"] = b.head_revision_id
                return cached
            raise
        await hub.broadcast(b.id, {"type": "revision_saved", "branch_id": b.id, "revision_id": r.id,
                                   "revision": rev_out(r), "author_id": user.id, "editor_id": op_id,
                                   "auto_merged": bool(res.get("auto_merged"))})
        return out
    c = res["conflict"]
    merge = res["merge"]
    out = {"status": "conflict", "revision": None, "head_revision_id": b.head_revision_id,
           "conflict": {"id": c.id, "base_revision_id": c.base_revision_id, "head_revision_id": c.head_revision_id,
                        "conflicts": [{k: v for k, v in x.items() if k not in ("ours_blocks", "theirs_blocks", "ours", "theirs")}
                                      | {"ours_text": x.get("ours_text"), "theirs_text": x.get("theirs_text")}
                                      for x in merge["conflicts"]]},
           "message": "Your edit changed text that someone else also changed. Nothing was overwritten: both versions are saved for you to resolve."}
    log(db, matter.id, user.id, "edit.conflict", "conflict", c.id, {"branch_id": b.id, "op_id": op_id})
    try:
        idem_remember(db, op_id, user, matter.id, "edit", payload, out)
        db.commit()
    except IntegrityError:
        db.rollback()
        cached = idem_lookup(db, op_id, user, "edit", payload)
        if cached is not None:
            cached = dict(cached)
            cached["idempotent_replay"] = True
            cached["current_head_revision_id"] = b.head_revision_id
            return cached
        raise
    await hub.broadcast(b.id, {"type": "conflict_created", "branch_id": b.id, "conflict_id": c.id,
                               "author_id": user.id, "editor_id": op_id})
    return out


@router.get("/branches/{branch_id}/conflicts")
def list_conflicts(branch_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    branch_access(db, user, branch_id, "view")
    rows = db.scalars(select(EditConflict).where(EditConflict.branch_id == branch_id, EditConflict.status == "open")
                      .order_by(EditConflict.created_at.desc())).all()
    return {"conflicts": [edit_conflict_out(c) for c in rows]}


def edit_conflict_out(c: EditConflict, db: Session | None = None, full: bool = False) -> dict:
    out = {"id": c.id, "branch_id": c.branch_id, "document_id": c.document_id,
           "base_revision_id": c.base_revision_id, "head_revision_id": c.head_revision_id,
           "author_id": c.author_id, "op_id": c.op_id, "status": c.status,
           "resolved_revision_id": c.resolved_revision_id, "created_at": c.created_at.isoformat() + "Z",
           "conflicts": [{k: v for k, v in x.items() if k not in ("ours_blocks", "theirs_blocks", "ours", "theirs")}
                         | {"ours_text": x.get("ours_text"), "theirs_text": x.get("theirs_text")}
                         for x in (c.conflicts or [])]}
    if full:
        out["draft_blocks"] = c.draft_blocks
        out["incoming_blocks"] = c.incoming_blocks
    return out


@router.get("/conflicts/{conflict_id}")
def get_conflict(conflict_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    c = db.get(EditConflict, conflict_id)
    if c is None:
        raise not_found()
    matter, m, d, b = branch_access(db, user, c.branch_id, "view")
    out = edit_conflict_out(c, full=True)
    base = db.get(Revision, c.base_revision_id)
    head = db.get(Revision, b.head_revision_id) if b.head_revision_id else None
    out["base_blocks"] = base.blocks if base else []
    out["head_revision"] = rev_out(head, b) if head else None
    out["can_resolve"] = has_cap(m, "edit") and c.status == "open"
    return out


@router.post("/conflicts/{conflict_id}/resolve")
async def resolve_conflict(conflict_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Resolve an offline edit conflict. Resolutions: [{conflict_id, choice: current|incoming|custom|base, text?, reason?}]."""
    c = db.get(EditConflict, conflict_id)
    if c is None:
        raise not_found()
    matter, m, d, b = branch_access(db, user, c.branch_id, "edit")
    if c.status != "open":
        raise conflict("ALREADY_RESOLVED", "This conflict was already resolved", revision_id=c.resolved_revision_id)
    if b.head_revision_id != c.head_revision_id:
        c.status = "superseded"
        db.commit()
        raise conflict("CONFLICT_SUPERSEDED", "The branch changed since this conflict was recorded; reload to see the latest conflicts")
    from .merge import apply_resolutions, three_way_merge
    base = db.get(Revision, c.base_revision_id)
    head = db.get(Revision, b.head_revision_id)
    if base is None or head is None:
        raise not_found()
    if not isinstance(body.get("resolutions") or [], list):
        raise bad_request("RESOLUTION_REQUIRED", "resolutions must be a list")
    res = three_way_merge(base.blocks, head.blocks, c.incoming_blocks,
                          ours_label="current draft", theirs_label="your edit")
    res_by_id = {r["conflict_id"]: r for r in (body.get("resolutions") or []) if isinstance(r, dict)}
    mapped = []
    for cf in res["conflicts"]:
        r = res_by_id.get(cf["id"]) or res_by_id.get(cf["block_id"])
        if not r or r.get("choice") not in ("current", "incoming", "custom", "base"):
            raise bad_request("RESOLUTION_REQUIRED", "Every conflict needs a resolution choice: current, incoming, custom or base")
        choice = {"current": "ours", "incoming": "theirs"}.get(r["choice"], r["choice"])
        mapped.append({"conflict_id": cf["id"], "choice": choice, "text": r.get("text"),
                       "reason": r.get("reason", ""), "by": user.id, "at": utcnow().isoformat() + "Z"})
    ap = apply_resolutions(res, mapped)
    if ap["conflicts"]:
        raise bad_request("RESOLUTION_REQUIRED", "Some conflicts are still unresolved")
    r = save_revision(db, b, user.id, ap["blocks"], kind="conflict_resolution",
                      note=body.get("note") or "Resolved offline edit conflict", parent_id=head.id)
    c.status = "resolved"
    c.resolved_revision_id = r.id
    _comment_reanchor(db, d.id, b.id, r)
    log(db, matter.id, user.id, "conflict.resolved", "conflict", c.id,
        {"revision_id": r.id, "resolutions": [{"choice": x["choice"]} for x in ap["resolved"]]})
    db.commit()
    await hub.broadcast(b.id, {"type": "revision_saved", "branch_id": b.id, "revision_id": r.id,
                               "revision": rev_out(r, b), "author_id": user.id, "editor_id": None})
    return {"ok": True, "revision": rev_out(r, b), "resolved": ap["resolved"]}


@router.post("/conflicts/{conflict_id}/dismiss")
def dismiss_conflict(conflict_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """User chooses to discard their conflicting unsent edit (explicit action, not silent)."""
    c = db.get(EditConflict, conflict_id)
    if c is None:
        raise not_found()
    matter, m, d, b = branch_access(db, user, c.branch_id, "edit")
    if c.status == "open":
        c.status = "superseded"
        log(db, matter.id, user.id, "conflict.dismissed", "conflict", c.id)
        db.commit()
    return {"ok": True}


@router.get("/documents/{doc_id}/timeline")
def document_timeline(doc_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    doc_access(db, user, doc_id, "view")
    revs = db.scalars(select(Revision).where(Revision.document_id == doc_id).order_by(Revision.created_at.desc())).all()
    branches = {b.id: b.name for b in db.scalars(select(Branch).where(Branch.document_id == doc_id)).all()}
    return {"revisions": [rev_out(r, full=False) | {"branch_name": branches.get(r.branch_id)} for r in revs]}


# ---- export DOCX ---------------------------------------------------------------

@router.get("/documents/{doc_id}/export")
def export_docx(doc_id: str, revision_id: str | None = None, branch_id: str | None = None,
                user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d = doc_access(db, user, doc_id, "view")
    rev = None
    if revision_id:
        rev = db.get(Revision, revision_id)
        if rev is None or rev.document_id != d.id:
            raise not_found()
    elif branch_id:
        b = db.get(Branch, branch_id)
        if b is None or b.document_id != d.id:
            raise not_found()
        rev = db.get(Revision, b.head_revision_id)
    else:
        b = db.scalar(select(Branch).where(Branch.document_id == d.id, Branch.is_default.is_(True)))
        rev = db.get(Revision, b.head_revision_id) if b and b.head_revision_id else None
    if rev is None:
        raise not_found()
    data = docx_from_blocks(rev.blocks, title=d.title)
    log(db, matter.id, user.id, "document.exported", "revision", rev.id, {"document_id": d.id})
    db.commit()
    from urllib.parse import quote
    fname = quote(f"{d.title}.docx", safe="")
    return Response(content=data,
                    media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{fname}",
                             "X-Revision-Id": rev.id, "X-Content-SHA256": rev.content_hash})


# ---- comments --------------------------------------------------------------------

@router.get("/branches/{branch_id}/comments")
def list_comments(branch_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b = branch_access(db, user, branch_id, "view")
    head = db.get(Revision, b.head_revision_id) if b.head_revision_id else None
    rows = db.scalars(select(Comment).where(Comment.branch_id == branch_id).order_by(Comment.created_at)).all()
    tops = [c for c in rows if c.root_id is None]
    replies = [c for c in rows if c.root_id is not None]
    threads = []
    for c in tops:
        t = comment_out(c, head)
        t["replies"] = [comment_out(r, head) for r in replies if r.root_id == c.id]
        threads.append(t)
    return {"comments": threads, "head_revision_id": b.head_revision_id}


@router.post("/branches/{branch_id}/comments")
async def create_comment(branch_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b = branch_access(db, user, branch_id, "comment")
    from .docx_io import block_text
    text = (body.get("body") or "").strip()
    if not text:
        raise bad_request("EMPTY_COMMENT", "Comment text is required")
    head = db.get(Revision, b.head_revision_id) if b.head_revision_id else None
    block_id, start, end, quote = body.get("block_id"), body.get("start"), body.get("end"), body.get("quote") or ""
    if body.get("revision_id"):
        rev = db.get(Revision, body["revision_id"])
        if rev is None or rev.document_id != d.id or rev.branch_id != b.id:
            # A revision from another branch/document must not be addressable through this branch's URL.
            raise not_found()
        if not block_id:
            head = rev  # comment on an older version keeps that version's location
    if block_id and head is not None:
        blk = next((x for x in head.blocks if x["id"] == block_id), None)
        if blk is None:
            raise bad_request("BLOCK_NOT_FOUND", "The paragraph for this comment was not found in that saved revision")
        btxt = block_text(blk)
        if start is None or end is None:
            start, end, quote = 0, len(btxt), btxt
        if not (type(start) is int and type(end) is int and 0 <= start < end <= len(btxt)):
            raise bad_request("INVALID_RANGE", "Comment offsets are outside the paragraph")
        if not quote:
            quote = btxt[start:end]
        if btxt[start:end] != quote:
            raise bad_request("QUOTE_MISMATCH", "The quoted passage no longer matches the paragraph at those offsets")
        loc_status = "anchored"
    elif block_id:
        raise bad_request("NO_REVISION", "Branch has no saved revision to anchor the comment to")
    else:
        loc_status = "anchored"  # document-level comment
    c = Comment(id=new_id("cmt"), document_id=d.id, branch_id=b.id,
                origin_revision_id=(body.get("revision_id") if not block_id else None) or (head.id if head else None),
                block_id=block_id, start=start, end=end, quote=quote, body=text, author_id=user.id,
                location_status=loc_status)
    db.add(c)
    log(db, matter.id, user.id, "comment.created", "comment", c.id, {"branch_id": b.id, "block_id": block_id})
    db.commit()
    out = comment_out(c, head)
    await hub.broadcast(b.id, {"type": "comment_created", "branch_id": b.id, "comment": out})
    return out


@router.post("/comments/{comment_id}/replies")
async def reply_comment(comment_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b, parent = comment_access(db, user, comment_id, "comment")
    text = (body.get("body") or "").strip()
    if not text:
        raise bad_request("EMPTY_COMMENT", "Reply text is required")
    root = db.get(Comment, parent.root_id) if parent.root_id else parent
    c = Comment(id=new_id("cmt"), document_id=d.id, branch_id=b.id, root_id=root.id if root else parent.id,
                parent_id=parent.id, block_id=parent.block_id, start=parent.start, end=parent.end,
                quote=parent.quote, body=text, author_id=user.id, origin_revision_id=parent.origin_revision_id,
                location_status=parent.location_status)
    db.add(c)
    db.commit()
    out = comment_out(c)
    await hub.broadcast(b.id, {"type": "comment_created", "branch_id": b.id, "comment": out})
    return out


@router.post("/comments/{comment_id}/resolve")
async def resolve_comment(comment_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b, c = comment_access(db, user, comment_id, "comment")
    c.status = "resolved"
    c.resolved_by = user.id
    c.resolved_at = utcnow()
    log(db, matter.id, user.id, "comment.resolved", "comment", c.id)
    db.commit()
    out = comment_out(c)
    await hub.broadcast(b.id, {"type": "comment_updated", "branch_id": b.id, "comment": out})
    return out


@router.post("/comments/{comment_id}/reopen")
async def reopen_comment(comment_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d, b, c = comment_access(db, user, comment_id, "comment")
    c.status = "open"
    c.resolved_by = None
    c.resolved_at = None
    log(db, matter.id, user.id, "comment.reopened", "comment", c.id)
    db.commit()
    out = comment_out(c)
    await hub.broadcast(b.id, {"type": "comment_updated", "branch_id": b.id, "comment": out})
    return out


# ---- sources & review table ----------------------------------------------------------

@router.get("/matters/{matter_id}/sources")
def list_sources(matter_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    files = db.scalars(select(StoredFile).where(StoredFile.matter_id == matter_id).order_by(StoredFile.created_at)).all()
    docs = db.scalars(select(Document).where(Document.matter_id == matter_id)).all()
    doc_by_file = {d.file_id: d for d in docs if d.file_id}
    out = []
    for f in files:
        d = doc_by_file.get(f.id)
        findings = {k: len(v) for k, v in extract_findings_for_file(d, f).items()}
        out.append({"id": f.id, "name": f.name, "original_name": f.original_name, "kind": f.kind,
                    "source_id": f.source_id, "source_revision": f.source_revision,
                    "replaces_file_id": f.replaces_file_id, "archived": f.archived,
                    "label": "Older version" if f.archived else "Current version",
                    "document_id": d.id if d else None,
                    "findings_count": findings, "pages": len(f.pages) if f.pages else None,
                    "sha256": f.sha256, "size": f.size, "created_at": f.created_at.isoformat() + "Z",
                    "preview_url": f"/api/files/{f.id}/preview", "download_url": f"/api/files/{f.id}/download"})
    return {"sources": out}


@router.get("/matters/{matter_id}/review-table")
def review_table(matter_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m = require(db, user, matter_id, "view")
    rows = build_review_table(db, matter_id)
    return {"matter_id": matter_id, "rows": rows,
            "note": "A lawyer correction is labelled as the lawyer's own value, not partner approval. Source values stay visible."}


@router.post("/matters/{matter_id}/review-table/corrections")
def save_correction(matter_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    # Review-table corrections are lawyer edits; invited reviewers may read the table but not author corrections.
    matter, m = require(db, user, matter_id, "edit")
    detail = body.get("detail")
    value = (body.get("value") or "").strip()
    if detail not in DETAILS:
        raise bad_request("INVALID_DETAIL", f"detail must be one of {', '.join(DETAILS)}")
    if not value or len(value) > 200:
        raise bad_request("INVALID_VALUE", "A correction value is required (max 200 chars)")
    note = (body.get("note") or "").strip()[:500]
    corr = db.scalar(select(ReviewCorrection).where(ReviewCorrection.matter_id == matter_id,
                                                    ReviewCorrection.detail == detail,
                                                    ReviewCorrection.created_by == user.id))
    if corr is None:
        corr = ReviewCorrection(id=new_id("corr"), matter_id=matter_id, detail=detail, value=value,
                                note=note, created_by=user.id)
        db.add(corr)
    else:
        corr.value = value
        corr.note = note
        corr.updated_at = utcnow()
    log(db, matter_id, user.id, "review_table.correction", "correction", corr.id, {"detail": detail})
    db.commit()
    return {"id": corr.id, "detail": corr.detail, "value": corr.value, "note": corr.note,
            "created_by": corr.created_by, "label": "Lawyer correction — not partner approval",
            "approved": False, "created_at": corr.created_at.isoformat() + "Z"}


@router.delete("/matters/{matter_id}/review-table/corrections/{corr_id}")
def delete_correction(matter_id: str, corr_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "comment")
    corr = db.get(ReviewCorrection, corr_id)
    if corr is None or corr.matter_id != matter_id:
        raise not_found()
    if corr.created_by != user.id:
        require(db, user, matter_id, "manage_members")  # only the author or a partner may delete
    db.delete(corr)
    db.commit()
    return {"ok": True}


@router.post("/matters/{matter_id}/import-later-agreement")
async def import_later_agreement(matter_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Source-replacement check: import sample_data/sources/07_acquisition_agreement_v2.docx as SRC-AGREEMENT rev 2."""
    matter, m = require(db, user, matter_id, "manage_files")
    path = get_settings().sample_dir / "sources" / "07_acquisition_agreement_v2.docx"
    if not path.exists():
        raise bad_request("SOURCE_MISSING", "07_acquisition_agreement_v2.docx was not found in sample_data/sources")
    try:
        res = import_replacement_agreement(db, matter_id, user.id, path)
    except UploadError as exc:
        raise conflict("IMPORT_REJECTED", str(exc))
    log(db, matter_id, user.id, "source.replaced", "file", res["file"].id,
        {"replaces_file_id": res["old_file"].id, "document_id": res["document"].id, "source_revision": 2})
    db.commit()
    return {"file_id": res["file"].id, "document_id": res["document"].id, "title": res["document"].title,
            "replaces_file_id": res["old_file"].id, "message": "Later agreement imported. Earlier versions are kept as 'Older version' and existing citations still point at the original files."}


# ---- editable document from uploaded file ----------------------------------------------

@router.post("/documents/{doc_id}/archive")
def archive_document(doc_id: str, body: dict | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, d = doc_access(db, user, doc_id, "manage_files")
    d.archived = bool((body or {}).get("archived", True))
    log(db, matter.id, user.id, "document.archived" if d.archived else "document.unarchived", "document", d.id)
    db.commit()
    return document_out(db, d)


# ---- case context (Task 05 context versioning) -----------------------------------------

def ctx_out(c: CaseContext) -> dict:
    return {"id": c.id, "root_id": c.root_id, "matter_id": c.matter_id, "version": c.version, "title": c.title,
            "text": c.text, "source_ref": c.source_ref, "status": c.status, "created_by": c.created_by,
            "created_at": c.created_at.isoformat() + "Z", "updated_at": c.updated_at.isoformat() + "Z"}


@router.get("/matters/{matter_id}/context")
def list_context(matter_id: str, include_history: bool = False, user=Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "view")
    q = select(CaseContext).where(CaseContext.matter_id == matter_id)
    if not include_history:
        q = q.where(CaseContext.status == "active")
    rows = db.scalars(q.order_by(CaseContext.created_at.desc())).all()
    return {"context": [ctx_out(c) for c in rows]}


@router.post("/matters/{matter_id}/context")
def create_context(matter_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    require(db, user, matter_id, "context")
    title = (body.get("title") or "").strip()
    text = (body.get("text") or "").strip()
    if not title or not text:
        raise bad_request("INVALID_CONTEXT", "title and text are required")
    if len(title) > 200 or len(text) > 4000:
        raise bad_request("INVALID_CONTEXT", "title max 200 chars and text max 4000 chars")
    if body.get("source_file_id"):
        f = db.get(StoredFile, body["source_file_id"])
        if f is None or f.matter_id != matter_id:
            raise not_found()
        source_ref = f"file:{f.id}:rev{f.source_revision}"
    else:
        source_ref = (body.get("source_ref") or "manual:lawyer note").strip()[:200]
    ctx = CaseContext(id=new_id("ctx"), matter_id=matter_id, root_id=new_id("ctxr"), version=1,
                      title=title[:200], text=text[:4000], source_ref=source_ref, status="active", created_by=user.id)
    db.add(ctx)
    # root_id points at this first row's own id for stable grouping
    db.flush()
    ctx.root_id = ctx.id
    log(db, matter_id, user.id, "context.created", "context", ctx.id, {"version": 1})
    db.commit()
    return ctx_out(ctx)


def _ctx_access(db: Session, user, ctx_id: str, cap: str):
    c = db.get(CaseContext, ctx_id)
    if c is None:
        raise not_found()
    matter, m = require(db, user, c.matter_id, cap)
    return matter, m, c


@router.patch("/context/{ctx_id}")
def update_context(ctx_id: str, body: dict, user=Depends(get_current_user), db: Session = Depends(get_db)):
    """Correcting context creates a new version; the old row is kept as superseded history."""
    from .ai_service import update_context as _upd
    matter, m, ctx = _ctx_access(db, user, ctx_id, "context")
    if ctx.status != "active":
        raise conflict("CONTEXT_SUPERSEDED", "Only the active version of a context item can be corrected; reload first")
    text = (body.get("text") or "").strip() or None
    title = (body.get("title") or "").strip() or None
    source_ref = (body.get("source_ref") or "").strip() or None
    if (text is not None and len(text) > 4000) or (title is not None and len(title) > 200) \
            or (source_ref is not None and len(source_ref) > 200):
        raise bad_request("INVALID_CONTEXT", "title max 200 chars and text max 4000 chars")
    new = _upd(db, ctx, text=text, title=title, source_ref=source_ref, user_id=user.id)
    log(db, matter.id, user.id, "context.corrected", "context", new.id, {"root_id": ctx.root_id, "version": new.version})
    db.commit()
    return ctx_out(new)


@router.delete("/context/{ctx_id}")
def delete_context(ctx_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)):
    matter, m, ctx = _ctx_access(db, user, ctx_id, "context")
    ctx.status = "deleted"
    ctx.version += 1  # tombstone version so snapshots holding the old version are detected as changed
    ctx.updated_at = utcnow()
    log(db, matter.id, user.id, "context.deleted", "context", ctx.id, {"root_id": ctx.root_id, "version": ctx.version})
    db.commit()
    return {"ok": True, "id": ctx.id, "version": ctx.version, "status": "deleted"}
