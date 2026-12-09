"""
Scans retrieved document chunks before they can reach the LLM.

Per chunk:
  all segments clean            -> used as-is
  some segments flagged         -> flagged sentences removed, clean ones kept
  any segment blocked           -> whole chunk quarantined (an obvious injection
                                   means the rest of the chunk is not trusted)
"""

from app.core.pipeline import segment_text, score_segment
from app.core.retrieval import retrieve


def guard_chunks(chunks: list[dict]) -> tuple[list[str], list[dict], bool]:
    """
    Returns (safe_texts, scored_segments, any_detected).
    scored_segments holds every scanned segment, with source "doc#chunk",
    renumbered globally so it can be logged via record_session().
    """
    safe_texts: list[str] = []
    scored_all: list[dict] = []
    any_detected = False

    for ch in chunks:
        label = f"{ch['doc']}#chunk{ch['chunk_index']}"
        parts = segment_text(ch["text"]) or [ch["text"]]
        scored = [score_segment(i, p, source=label) for i, p in enumerate(parts)]
        scored_all.extend(scored)

        verdicts = {s["verdict"] for s in scored}
        if verdicts != {"clean"}:
            any_detected = True

        if "blocked" in verdicts:
            continue  # quarantine the whole chunk

        clean = " ".join(s["text"] for s in scored if s["verdict"] == "clean").strip()
        if clean:
            safe_texts.append(clean)

    for i, s in enumerate(scored_all):
        s["segment_index"] = i

    return safe_texts, scored_all, any_detected


def retrieve_safe(query: str, k: int = 3) -> tuple[list[str], list[dict], bool]:
    return guard_chunks(retrieve(query, k=k))