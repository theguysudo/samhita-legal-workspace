"""Upload/import pipeline: validate -> encrypt -> store immutable original -> extract blocks."""
import io
import os
import zipfile

from sqlalchemy.orm import Session

from .config import get_settings
from .doc_service import new_id, save_revision
from .docx_io import blocks_from_docx, block_text, doc_text
from .models import Branch, Document, DocumentSourceLink, StoredFile
from .pdf_io import blocks_from_pdf_pages, pdf_pages
from .security import save_encrypted, sha256_bytes

EXTENSIONS = {".docx": ("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
              ".pdf": ("pdf", "application/pdf")}

# A DOCX is a ZIP. 38KB sample files expand to ~830KB, so cap entries/expanded size well above that.
_MAX_ZIP_ENTRIES = 500
_MAX_ZIP_UNCOMPRESSED = 64 * 1024 * 1024
_MAX_PDF_PAGES = 500


class UploadError(ValueError):
    pass


def _clean_filename(filename: str) -> str:
    """Display-only basename; strips paths and control chars so names never carry traversal."""
    name = (filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(ch for ch in name if ord(ch) >= 32 and ch != "\x7f").strip()
    return name[:200] or "upload"


def _check_docx_zip(data: bytes) -> None:
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise UploadError("File is not a valid DOCX document") from exc
    infos = zf.infolist()
    if len(infos) > _MAX_ZIP_ENTRIES:
        raise UploadError("DOCX archive has too many entries")
    if sum(i.file_size for i in infos) > _MAX_ZIP_UNCOMPRESSED:
        raise UploadError("DOCX archive expands beyond the size limit")
    if not any(i.filename == "word/document.xml" for i in infos):
        raise UploadError("File is not a valid DOCX document")
    # Reject path tricks and encrypted members before python-docx opens the archive.
    for i in infos:
        if (i.filename.startswith("/") or ".." in i.filename.replace("\\", "/").split("/")
                or (i.flag_bits & 0x1)):
            raise UploadError("File is not a valid DOCX document")


def validate_and_extract(filename: str, data: bytes) -> dict:
    settings = get_settings()
    if len(data) == 0:
        raise UploadError("File is empty")
    if len(data) > settings.max_upload_bytes:
        raise UploadError(f"File exceeds the {settings.max_upload_bytes // (1024 * 1024)} MB limit")
    ext = os.path.splitext(filename)[1].lower()
    if ext not in EXTENSIONS:
        raise UploadError("Only .docx and .pdf files are accepted")
    kind, mime = EXTENSIONS[ext]
    try:
        if kind == "docx":
            _check_docx_zip(data)
            blocks, pages = blocks_from_docx(data)
            text = doc_text(blocks)
        else:
            if not data.lstrip()[:5] == b"%PDF-":
                raise UploadError("File is not a valid PDF document")
            pages = pdf_pages(data)
            if len(pages) > _MAX_PDF_PAGES:
                raise UploadError("PDF has too many pages")
            blocks = blocks_from_pdf_pages(pages)
            text = "\n".join(pages)
    except UploadError:
        raise
    except Exception as exc:
        raise UploadError(f"File is not a valid {kind.upper()} document") from exc
    return {"kind": kind, "mime": mime, "blocks": blocks, "pages": pages, "text": text}


def store_file(db: Session, matter_id: str, filename: str, data: bytes, uploaded_by: str, *,
               display_name: str | None = None, folder_id: str | None = None, source_id: str | None = None,
               source_revision: int | None = None, replaces_file_id: str | None = None) -> StoredFile:
    filename = _clean_filename(filename)
    if display_name is not None:
        display_name = _clean_filename(display_name)
    info = validate_and_extract(filename, data)
    enc_path, _enc_sha = save_encrypted(data)
    if source_revision is None:
        source_revision = 1
    f = StoredFile(
        id=new_id("file"), matter_id=matter_id, folder_id=folder_id, name=display_name or filename,
        original_name=filename, mime=info["mime"], kind=info["kind"], size=len(data),
        sha256=sha256_bytes(data), enc_path=enc_path, extracted_blocks=info["blocks"],
        extracted_text=info["text"], pages=info["pages"], source_id=source_id,
        source_revision=source_revision, replaces_file_id=replaces_file_id, archived=False,
        uploaded_by=uploaded_by,
    )
    db.add(f)
    db.flush()
    if replaces_file_id:
        old = db.get(StoredFile, replaces_file_id)
        if old is not None and old.matter_id == matter_id:
            old.archived = True  # bytes and row stay untouched; it is only labelled older version
    return f


def create_document_from_file(db: Session, file: StoredFile, title: str, user_id: str,
                              *, relation: str = "initial", replaces_doc: Document | None = None) -> Document:
    """Import a DOCX file as an editable document with a default 'main' branch and first revision."""
    if file.kind != "docx":
        raise UploadError("Only DOCX files can be opened as editable documents")
    doc = Document(id=new_id("doc"), matter_id=file.matter_id, title=title, file_id=file.id,
                   source_id=file.source_id, source_revision=file.source_revision, created_by=user_id)
    db.add(doc)
    db.flush()
    db.add(DocumentSourceLink(document_id=doc.id, file_id=file.id, source_id=file.source_id,
                              source_revision=file.source_revision, relation=relation))
    branch = Branch(id=new_id("br"), document_id=doc.id, name="main", is_default=True, created_by=user_id)
    db.add(branch)
    db.flush()
    rev = save_revision(db, branch, user_id, file.extracted_blocks or [], kind="import",
                        note=f"Imported from {file.original_name} (source revision {file.source_revision})",
                        parent_id=None)
    branch.base_revision_id = rev.id
    return doc


def import_replacement_agreement(db: Session, matter_id: str, user_id: str, path) -> dict:
    """Import the later Sahyadri draft (07_acquisition_agreement_v2.docx) as a source replacement."""
    from pathlib import Path

    old = (db.query(StoredFile).filter(StoredFile.matter_id == matter_id, StoredFile.source_id == "SRC-AGREEMENT",
                                       StoredFile.source_revision == 1).order_by(StoredFile.created_at).first())
    if old is None:
        raise UploadError("Original SRC-AGREEMENT revision 1 is not imported in this matter")
    existing = db.query(StoredFile).filter(StoredFile.matter_id == matter_id, StoredFile.source_id == "SRC-AGREEMENT",
                                           StoredFile.source_revision == 2).first()
    if existing is not None:
        raise UploadError("Later agreement is already imported")
    data = Path(path).read_bytes()
    f = store_file(db, matter_id, "07_acquisition_agreement_v2.docx", data, user_id, source_id="SRC-AGREEMENT",
                   source_revision=2, replaces_file_id=old.id)
    doc = create_document_from_file(db, f, "Acquisition agreement — replacement source V2", user_id,
                                    relation="replacement")
    return {"file": f, "document": doc, "old_file": old}
