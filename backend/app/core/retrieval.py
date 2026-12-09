"""
Keyword retrieval (BM25) over text documents. No ML, no embeddings.

Documents live in backend/data/documents (.txt / .md). Each blank-line-separated
paragraph is one chunk. Nothing here decides whether a chunk is safe — that is
app/core/rag_guard.py, which scans every chunk before it can reach the LLM.
"""

import math
import re
from collections import Counter
from pathlib import Path

DOCS_DIR = Path(__file__).resolve().parents[2] / "data" / "documents"
SUPPORTED = {".txt", ".md"}
MAX_CHUNK_CHARS = 800

K1 = 1.5
B = 0.75

STOPWORDS = {
    "the", "and", "for", "are", "was", "were", "you", "your", "with", "that",
    "this", "from", "have", "has", "can", "what", "how", "does", "any", "not",
    "but", "all", "our", "its", "their", "there", "will", "would", "about",
    "into", "than", "then", "them", "who", "why", "when", "where", "which",
}

_chunks: list[dict] | None = None
_df: Counter = Counter()
_avg_len = 0.0


def _tokens(text: str) -> list[str]:
    out = []
    for w in re.findall(r"[a-z0-9']+", text.lower()):
        if len(w) < 2 or w in STOPWORDS:
            continue
        if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]  # crude plural folding: refunds -> refund
        out.append(w)
    return out


def _split_text(text: str) -> list[str]:
    text = text.replace("\r\n", "\n")
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    chunks = []
    for p in paragraphs:
        if len(p) <= MAX_CHUNK_CHARS:
            chunks.append(p)
            continue
        # Very long paragraph: group sentences up to the size cap.
        current = ""
        for sentence in re.split(r"(?<=[.!?])\s+", p):
            if current and len(current) + len(sentence) > MAX_CHUNK_CHARS:
                chunks.append(current.strip())
                current = ""
            current += sentence + " "
        if current.strip():
            chunks.append(current.strip())
    return chunks


def load_documents() -> None:
    """(Re)build the in-memory index from DOCS_DIR."""
    global _chunks, _df, _avg_len
    chunks: list[dict] = []
    if DOCS_DIR.exists():
        for path in sorted(DOCS_DIR.iterdir()):
            if path.suffix.lower() not in SUPPORTED:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            for i, chunk_text in enumerate(_split_text(text)):
                toks = _tokens(chunk_text)
                chunks.append({
                    "doc": path.name,
                    "chunk_index": i,
                    "text": chunk_text,
                    "tf": Counter(toks),
                    "len": len(toks),
                })

    df: Counter = Counter()
    for c in chunks:
        for term in c["tf"]:
            df[term] += 1

    _chunks = chunks
    _df = df
    _avg_len = (sum(c["len"] for c in chunks) / len(chunks)) if chunks else 0.0


def list_chunks() -> list[dict]:
    """Every indexed chunk (doc, chunk_index, text), in document order.
    Used by the admin Knowledge Base page; does not score or filter anything."""
    if _chunks is None:
        load_documents()
    return [
        {"doc": c["doc"], "chunk_index": c["chunk_index"], "text": c["text"]}
        for c in (_chunks or [])
    ]


def retrieve(query: str, k: int = 3) -> list[dict]:
    """Top-k chunks for a query, best first. Chunks with no keyword match are omitted."""
    if _chunks is None:
        load_documents()
    if not _chunks:
        return []

    q_terms = set(_tokens(query))
    n = len(_chunks)
    scored = []
    for c in _chunks:
        score = 0.0
        for term in q_terms:
            tf = c["tf"].get(term, 0)
            if tf == 0:
                continue
            idf = math.log(1 + (n - _df[term] + 0.5) / (_df[term] + 0.5))
            denom = tf + K1 * (1 - B + B * c["len"] / (_avg_len or 1))
            score += idf * tf * (K1 + 1) / denom
        if score > 0:
            scored.append((score, c))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [
        {"doc": c["doc"], "chunk_index": c["chunk_index"], "text": c["text"], "score": round(s, 3)}
        for s, c in scored[:k]
    ]