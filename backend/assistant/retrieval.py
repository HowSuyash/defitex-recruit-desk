"""
Document search for the assistant.

Kept deliberately small: documents are split into passages under their
headings, and passages are ranked with BM25 (the classic keyword-ranking
formula search engines used before embeddings). For a handful of policy
documents this is fast, needs no extra service or API key, and every score
can be explained. Swapping in embeddings later only means replacing `search`.
"""

import io
import math
import re
from collections import Counter
from dataclasses import dataclass

MAX_CHUNK_CHARS = 900

STOPWORDS = set(
    "a an and are as at be by can do does for from has have how i if in is it its me my of on or our "
    "should so that the their them there these they this to was we what when where which who whom why "
    "will with you your about any all also into than then up out no not only more most such per".split()
)


# ---------------------------------------------------------------- extraction

class UnsupportedFile(ValueError):
    pass


W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def docx_text(data: bytes) -> str:
    """Paragraph text from a .docx (Office Open XML) file. Headings become '# ' lines so chunking can use them."""
    import zipfile
    from xml.etree import ElementTree

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            root = ElementTree.fromstring(archive.read("word/document.xml"))
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError) as exc:
        raise UnsupportedFile("That .docx file could not be read.") from exc
    lines = []
    for para in root.iter(f"{W_NS}p"):
        parts = []
        for node in para.iter():
            if node.tag == f"{W_NS}t":
                parts.append(node.text or "")
            elif node.tag == f"{W_NS}tab":
                parts.append("\t")
            elif node.tag in (f"{W_NS}br", f"{W_NS}cr"):
                parts.append("\n")
        text = "".join(parts).strip()
        if not text:
            continue
        style = para.find(f"{W_NS}pPr/{W_NS}pStyle")
        if style is not None and (style.get(f"{W_NS}val") or "").lower().startswith(("heading", "title")):
            text = f"# {text}"
        lines.append(text)
    return "\n".join(lines)


def extract_text(filename: str, data: bytes) -> str:
    name = filename.lower()
    if name.endswith((".md", ".txt", ".markdown")):
        return data.decode("utf-8", errors="replace")
    if name.endswith(".pdf"):
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError

        try:
            reader = PdfReader(io.BytesIO(data))
            return "\n\n".join(page.extract_text() or "" for page in reader.pages)
        except (PdfReadError, ValueError) as exc:
            raise UnsupportedFile("That PDF could not be read.") from exc
    if name.endswith(".docx"):
        return docx_text(data)
    raise UnsupportedFile("Upload a .pdf, .docx, .md or .txt file.")


# ---------------------------------------------------------------- chunking

HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s+(.*)$")


def chunk_text(text: str) -> list[tuple[str, str]]:
    """Split into (heading, passage) pairs. Passages never cross a heading."""
    sections: list[tuple[str, list[str]]] = [("", [])]
    paragraph: list[str] = []

    def flush_paragraph():
        if paragraph:
            sections[-1][1].append(" ".join(paragraph).strip())
            paragraph.clear()

    for line in text.splitlines():
        heading = HEADING_RE.match(line)
        if heading:
            flush_paragraph()
            sections.append((heading.group(1).strip(), []))
        elif not line.strip():
            flush_paragraph()
        else:
            paragraph.append(line.strip())
    flush_paragraph()

    chunks: list[tuple[str, str]] = []
    for heading, paragraphs in sections:
        current = ""
        for para in filter(None, paragraphs):
            if current and len(current) + len(para) > MAX_CHUNK_CHARS:
                chunks.append((heading, current))
                current = ""
            current = f"{current}\n\n{para}".strip()
        if current:
            chunks.append((heading, current))
    return chunks


# ---------------------------------------------------------------- ranking

def _stem(word: str) -> str:
    for suffix in ("ing", "ed", "es", "s"):
        if len(word) > len(suffix) + 3 and word.endswith(suffix):
            return word[: -len(suffix)]
    return word


def tokenize(text: str) -> list[str]:
    return [_stem(w) for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOPWORDS]


@dataclass
class Hit:
    chunk_id: int
    score: float


def bm25_rank(query: str, passages: list[tuple[int, str]], k: int = 3, k1: float = 1.5, b: float = 0.75) -> list[Hit]:
    """Rank (id, text) passages against `query`. Returns only passages sharing at least one term."""
    terms = set(tokenize(query))
    if not terms or not passages:
        return []
    docs = [(pid, Counter(tokenize(text))) for pid, text in passages]
    n = len(docs)
    avg_len = sum(sum(c.values()) for _, c in docs) / n or 1
    df = {t: sum(1 for _, c in docs if t in c) for t in terms}

    hits = []
    for pid, counts in docs:
        length = sum(counts.values())
        score = 0.0
        for t in terms:
            tf = counts.get(t, 0)
            if not tf:
                continue
            idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
            score += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * length / avg_len))
        if score > 0:
            hits.append(Hit(pid, round(score, 3)))
    hits.sort(key=lambda h: h.score, reverse=True)
    return hits[:k]


def search_chunks(query: str, k: int = 3):
    """Search every stored chunk. Returns [(DocumentChunk, score)]."""
    from .models import DocumentChunk

    chunks = {c.id: c for c in DocumentChunk.objects.select_related("document")}
    passages = [(cid, f"{c.heading}\n{c.text}") for cid, c in chunks.items()]
    return [(chunks[h.chunk_id], h.score) for h in bm25_rank(query, passages, k=k)]
