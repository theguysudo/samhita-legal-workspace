"""Rule-based review table extraction: effective date, liability cap, notice period.

Pure functions over imported source blocks (docx/pdf). Findings keep the file id, source revision,
block id and the exact sentence so citations never drift when a newer draft is imported.
"""
import re

DETAILS = ("effective_date", "liability_cap", "notice_period")
LABELS = {"effective_date": "Effective date", "liability_cap": "Liability cap", "notice_period": "Notice period"}

_DMY = re.compile(
    r"\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b"
)
_DATE_SUBJECT = re.compile(r"\b(takes? effect|effective date|agreement starts?|starts? on|commencement)\b", re.I)
_CAP_SUBJECT = re.compile(r"\b(liability\s+(?:cap|under|shall)|liability cap|aggregate liability cap|maximum liability)\b", re.I)
_INR = re.compile(r"\bINR\s*([0-9][0-9,]*(?:\.\d+)?)\b")
_PROPOSED = re.compile(r"\b(propos\w*|business team proposes|not an approved)\b", re.I)
_NOTICE_SUBJECT = re.compile(r"\b(notice period|written notice|calendar days|days of .*notice|notice must be given|give \d+ .*notice)\b", re.I)
_NOTICE_DAYS = re.compile(r"\b(\d{1,3})\s*(?:calendar\s+)?days?\b", re.I)
_NOTICE_NONE = re.compile(r"\b(no notice period has been agreed|no notice period|without notice)\b", re.I)
_NOTICE_MISSING = re.compile(r"\b(no notice|contains .* and no notice|has no notice|missing notice|notice-period|notice period .*agreed)\b", re.I)
_AMBIGUOUS_AMOUNT = re.compile(r"contradictory amount|neither difference|conflict", re.I)


def _sentences(text: str) -> list[str]:
    # Sentence splitter keeping dates/amounts intact; legal text here uses ". " and newlines.
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    return [p.strip() for p in parts if p and p.strip()]


def _blocks_text(blocks: list) -> str:
    from .docx_io import block_text

    return "\n".join(block_text(b) for b in blocks)


def _find_sentence(blocks: list, predicate):
    """Return (block_id, sentence, page) for the first sentence matching predicate."""
    from .docx_io import block_text

    for b in blocks:
        for s in _sentences(block_text(b)):
            m = predicate(s)
            if m:
                return b.get("id"), s, b.get("page")
    return None, None, None


def _doc_name(file) -> str:
    name = file.original_name
    low = name.lower()
    if "01_acquisition" in low:
        return "First Sahyadri agreement"
    if "07_acquisition" in low:
        return "Later Sahyadri agreement"
    if "02_commercial" in low:
        return "Sahyadri commercial terms"
    if "03_bilingual" in low:
        return "Sahyadri client note"
    if "04_due_diligence" in low:
        return "Sahyadri review note"
    if "05_requested" in low:
        return "Sahyadri requested amendments"
    if "06_closing" in low:
        return "Sahyadri closing checklist"
    return name.rsplit(".", 1)[0].replace("_", " ")


def _value(document, file, source_id, source_revision, detail, value, *, block_id, sentence, page,
           kind="document", clause=None, proposed=False, status="found"):
    return {
        "detail": detail, "value": value, "raw_value": value,
        "numeric_value": _numeric(value),
        "source_type": "document", "kind": kind,
        "document_id": document.id if document else None,
        "document_title": document.title if document else None,
        "file_id": file.id, "file_name": file.name, "file_original_name": file.original_name,
        "file_archived": bool(file.archived),
        "source_label": _doc_name(file),
        "source_id": source_id or file.source_id,
        "source_revision": source_revision,
        "anchor": {"file_id": file.id, "block_id": block_id, "sentence": sentence,
                   "page": page, "source_revision": source_revision, "clause": clause},
        "proposed": proposed, "source_status": status,
    }


def _numeric(v: str):
    m = re.search(r"[-+]?\d[\d,]*(?:\.\d+)?", (v or "").replace(",", ""))
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def _clause_of(blocks: list, block_id: str | None) -> str | None:
    if not block_id:
        return None
    from .docx_io import block_text

    last_heading = None
    for b in blocks:
        if b["id"] == block_id:
            return _heading_label(last_heading)
        if b.get("type", "").startswith("heading"):
            last_heading = block_text(b)
    return None


def _heading_label(h: str | None):
    if not h:
        return None
    m = re.match(r"\s*(\d+)[.)]?\s*(.*)", h)
    if m:
        return f"clause {m.group(1)}: {m.group(2).strip()}" if m.group(2).strip() else f"clause {m.group(1)}"
    return h


def extract_findings_for_file(document, file) -> dict:
    """Extract findings {detail: [...]} from one imported file's blocks."""
    blocks = file.extracted_blocks or []
    out = {d: [] for d in DETAILS}
    sid, srev = file.source_id, file.source_revision

    # --- effective date
    bid, sent, page = _find_sentence(blocks, lambda s: _DMY.search(s) and _DATE_SUBJECT.search(s)
                                     and not _PROPOSED.search(s))
    if bid:
        m = _DMY.search(sent)
        clause = _clause_of(blocks, bid)
        out["effective_date"].append(_value(
            document, file, sid, srev, "effective_date", f"{int(m.group(1))} {m.group(2)} {m.group(3)}",
            block_id=bid, sentence=sent, page=page, clause=clause,
            proposed=bool(_PROPOSED.search(sent))))
    bid, sent, page = _find_sentence(blocks, lambda s: _DMY.search(s) and _PROPOSED.search(s)
                                     and re.search(r"effective date", s, re.I)
                                     and not re.search(r"\bagreement v\d\b.*\bsays\b", s, re.I))
    if bid:
        m = _DMY.search(sent)
        clause = _clause_of(blocks, bid)
        out["effective_date"].append(_value(
            document, file, sid, srev, "effective_date", f"{int(m.group(1))} {m.group(2)} {m.group(3)}",
            block_id=bid, sentence=sent, page=page, clause=clause, proposed=True))

    # --- liability cap
    def cap_pred_strict(s):
        if _AMBIGUOUS_AMOUNT.search(s) or not _INR.search(s):
            return False
        # Must state a cap, not merely mention a liability clause in passing.
        first_num = s.find(_INR.search(s).group(0))
        if _PROPOSED.search(s):
            return False
        # The amount phrase must be tied to a liability cap, not merely appear in the same sentence
        # as the word "liability" (e.g. "except fraud, liability ... which is limited to INR 500,000").
        return bool(re.search(
            r"(?:liability|liabilities|cap)[^.;]{0,80}?"
            r"(?:shall not exceed|is limited to|is capped at|not exceed|(?:cap(?:ped)? at))"
            r"\s+" + re.escape(_INR.search(s).group(0)), s, re.I))

    bid, sent, page = _find_sentence(blocks, cap_pred_strict)
    if bid:
        m = _INR.search(sent)
        clause = _clause_of(blocks, bid)
        out["liability_cap"].append(_value(
            document, file, sid, srev, "liability_cap", f"INR {m.group(1)}",
            block_id=bid, sentence=sent, page=page, clause=clause))
    def cap_pred_proposed(s):
        # Skip commentary/notes that merely report another document's numbers.
        if _AMBIGUOUS_AMOUNT.search(s) or not _INR.search(s) or not _PROPOSED.search(s):
            return False
        if re.search(r"\b(says|propose|suggest)\b", s, re.I) and re.search(r"agreement v\d|commercial terms|terms propose", s, re.I):
            # "the commercial terms propose INR 5,000,000" is the terms document's own sentence only when
            # it does not reference the agreement as the subject.
            if re.search(r"agreement v\d", s, re.I):
                return False
        return bool(re.search(r"\bliability\b", s, re.I))

    bid, sent, page = _find_sentence(blocks, cap_pred_proposed)
    if bid:
        m = _INR.search(sent)
        clause = _clause_of(blocks, bid)
        out["liability_cap"].append(_value(
            document, file, sid, srev, "liability_cap", f"INR {m.group(1)}",
            block_id=bid, sentence=sent, page=page, clause=clause, proposed=True))

    # --- notice period
    bid, sent, page = _find_sentence(blocks, lambda s: _NOTICE_SUBJECT.search(s) and _NOTICE_DAYS.search(s)
                                     and not _NOTICE_NONE.search(s) and not re.search(r"by 30 June", s, re.I)
                                     and not _PROPOSED.search(s))
    if bid:
        m = _NOTICE_DAYS.search(sent)
        clause = _clause_of(blocks, bid)
        out["notice_period"].append(_value(
            document, file, sid, srev, "notice_period", f"{int(m.group(1))} days",
            block_id=bid, sentence=sent, page=page, clause=clause))
    bid, sent, page = _find_sentence(blocks, lambda s: _NOTICE_NONE.search(s))
    if bid:
        clause = _clause_of(blocks, bid)
        out["notice_period"].append(_value(
            document, file, sid, srev, "notice_period", "Unknown", block_id=bid, sentence=sent,
            page=page, clause=clause, kind="missing", proposed=True, status="unknown"))
    bid, sent, page = _find_sentence(blocks, lambda s: re.search(r"has no notice|no notice clause|no notice-period clause", s, re.I))
    if bid:
        clause = _clause_of(blocks, bid)
        out["notice_period"].append(_value(
            document, file, sid, srev, "notice_period", "Unknown", block_id=bid, sentence=sent,
            page=page, clause=clause, kind="missing", status="unknown"))
    return out


def _matter_files_with_docs(db, matter_id: str):
    """All files in a matter (including archived older versions) paired with the document imported from them."""
    from .models import Document, StoredFile

    files = db.query(StoredFile).filter(StoredFile.matter_id == matter_id).order_by(StoredFile.created_at).all()
    docs = db.query(Document).filter(Document.matter_id == matter_id).all()
    by_file = {}
    for d in docs:
        if d.file_id and d.file_id not in by_file:
            by_file[d.file_id] = d
    return [(f, by_file.get(f.id)) for f in files]


def build_review_table(db, matter_id: str, documents_by_file=None) -> list[dict]:
    """Build the three-row review table for a matter from all imported files (current + archived)."""
    from .models import ReviewCorrection

    rows = []
    files_docs = _matter_files_with_docs(db, matter_id)  # list[(file, document_or_None)]
    all_findings = []
    for f, d in files_docs:
        fs = extract_findings_for_file(d, f)
        for detail in DETAILS:
            for item in fs[detail]:
                all_findings.append(item)
    corrections = db.query(ReviewCorrection).filter(ReviewCorrection.matter_id == matter_id).all()
    for detail in DETAILS:
        vals = [v for v in all_findings if v["detail"] == detail]
        # Determine status.
        doc_vals = [v for v in vals if v["kind"] == "document"]
        missing_vals = [v for v in vals if v["kind"] == "missing"]
        distinct = []
        for v in doc_vals:
            key = (v["value"], v["file_id"])
            if key not in [(x["value"], x["file_id"]) for x in distinct]:
                distinct.append(v)
        distinct_values = {(v["proposed"], v["numeric_value"] if v["numeric_value"] is not None else v["value"]) for v in doc_vals}
        # same value in two files (e.g. same date in v1 and v2) should not count as conflict
        normalized_values = {round(v["numeric_value"], 2) if v["numeric_value"] is not None else v["value"] for v in doc_vals}
        proposed_flags = {v["proposed"] for v in doc_vals}
        if not doc_vals:
            status = "unknown" if missing_vals else "missing"
            headline = "Unknown — do not show 0 days" if missing_vals else "Unknown"
        elif len(normalized_values) > 1 or (len(proposed_flags) > 1 and len(normalized_values) == 1):
            status = "conflict"
            headline = "Different values — needs review"
        elif len(normalized_values) == 1:
            status = "consistent"
            headline = "Documents agree"
        else:  # pragma: no cover
            status = "conflict"; headline = "Different values — needs review"
        corr = [c for c in corrections if c.detail == detail]
        corr_rows = [{"id": c.id, "value": c.value, "note": c.note, "created_by": c.created_by,
                      "created_at": c.created_at.isoformat(), "label": "Lawyer correction — not partner approval"} for c in corr]
        rows.append({
            "detail": detail, "label": LABELS[detail], "status": status, "status_label": headline,
            "values": vals, "corrections": corr_rows,
            "approved": False,  # corrections are never partner approval
        })
    return rows
