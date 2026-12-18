"""DOCX block model import/export using python-docx.

Block: {"id", "type": paragraph|heading1|heading2|heading3|bullet|number, "runs": [{"text","bold","italic"}]}
A block's text is the concatenation of its runs. Fonts, margins and page breaks may differ on export.
"""
import io
import uuid

from docx import Document as DocxDocument
from docx.shared import Pt

_HEADING = {"Heading 1": "heading1", "Heading 2": "heading2", "Heading 3": "heading3"}
_STYLE = {"heading1": "Heading 1", "heading2": "Heading 2", "heading3": "Heading 3",
          "bullet": "List Bullet", "number": "List Number"}


def new_block_id() -> str:
    return "b_" + uuid.uuid4().hex[:12]


def block_text(block: dict) -> str:
    return "".join(r.get("text", "") for r in block.get("runs", []))


def doc_text(blocks: list) -> str:
    return "\n".join(block_text(b) for b in blocks)


def normalize_block(block: dict) -> dict:
    block.setdefault("id", new_block_id())
    block.setdefault("runs", [])
    return {"id": block["id"], "type": block.get("type", "paragraph"), "runs": block["runs"]}


def blocks_from_docx(data: bytes) -> tuple[list, list | None]:
    doc = DocxDocument(io.BytesIO(data))
    blocks = []
    for p in doc.paragraphs:
        name = p.style.name if p.style is not None else "Normal"
        btype = "paragraph"
        if name == "Title":
            btype = "heading1"
        elif name in _HEADING:
            btype = _HEADING[name]
        elif name == "List Bullet":
            btype = "bullet"
        elif name == "List Number":
            btype = "number"
        runs = [{"text": r.text, "bold": bool(r.bold), "italic": bool(r.italic)} for r in p.runs if r.text]
        if not runs:
            runs = [{"text": p.text, "bold": False, "italic": False}] if p.text else []
        blocks.append({"id": new_block_id(), "type": btype, "runs": runs})
    return blocks, None


def _set_font(run, east_asia: str = "Arial Unicode MS") -> None:
    run.font.name = "Calibri"
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}rFonts")
    if rfonts is None:
        from docx.oxml.ns import qn
        from docx.oxml import OxmlElement

        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    from docx.oxml.ns import qn

    rfonts.set(qn("w:eastAsia"), east_asia)
    rfonts.set(qn("w:ascii"), "Calibri")
    rfonts.set(qn("w:hAnsi"), "Calibri")


def docx_from_blocks(blocks: list, title: str = "Document") -> bytes:
    doc = DocxDocument()
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.font.size = Pt(11)
    doc.core_properties.title = title
    for b in blocks:
        btype = b.get("type", "paragraph")
        p = doc.add_paragraph(style=_STYLE.get(btype, "Normal"))
        for r in b.get("runs", []):
            run = p.add_run(r.get("text", ""))
            run.bold = bool(r.get("bold")) or None
            run.italic = bool(r.get("italic")) or None
            _set_font(run)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
