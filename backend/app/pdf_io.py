"""PDF text/page extraction and PDF preview bytes. pypdf only; no rendering to images."""
import io


def pdf_pages(data: bytes) -> list[str]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    return [(page.extract_text() or "") for page in reader.pages]


def blocks_from_pdf_pages(pages: list[str]) -> list:
    """Split extracted lines into paragraph blocks so findings can anchor to a page/sentence."""
    from .docx_io import new_block_id

    blocks = []
    for pno, page in enumerate(pages, start=1):
        for line in [ln.strip() for ln in page.splitlines()]:
            if not line:
                continue
            blocks.append({"id": new_block_id(), "type": "paragraph", "page": pno,
                           "runs": [{"text": line, "bold": False, "italic": False}]})
    return blocks
