"""
Persistent session logging via SQLAlchemy + SQLite (backend/app/db/).

Replaces the earlier in-memory SESSIONS / SESSION_DETAILS lists, which
reset on every server restart. record_session() now writes through to a
real database file, so Chat Logs and Analytics survive restarts.

SESSIONS and SESSION_DETAILS are kept as module-level names temporarily
removed — any remaining direct references to them elsewhere (there
shouldn't be any outside admin.py, which is being updated separately)
will need to switch to calling the functions below instead.
"""

import uuid
from datetime import datetime

from app.db.database import SessionLocal
from app.db.models import ChatSession, Segment

MAX_QUERY_PREVIEW_LENGTH = 300

def record_session(
    segments: list[dict],
    latency_ms: int,
    source: str = "chat",
    query: str = "",
    user: str = "anonymous",
) -> str:
    """
    query: the original, full input message (before segmentation). Stored as
    a short preview directly on the session row so admin UI tables (Chat
    Logs) can show what was actually sent without an extra per-row detail
    fetch. Falls back to joining segment texts if a caller doesn't pass the
    original message.

    user: identifier of who sent this message — the logged-in user's email
    for real chat traffic, "admin" for Attack Lab simulations, or whatever
    the caller passes. Defaults to "anonymous".
    """
    db = SessionLocal()
    try:
        session_id = f"sess_{uuid.uuid4().hex[:6]}"
        now = datetime.now()
        timestamp = now.strftime("%H:%M:%S")
        created_at = now.timestamp()

        verdicts = [s["verdict"] for s in segments]
        num_flagged = sum(1 for v in verdicts if v != "clean")
        max_risk = max((s["combined_risk"] for s in segments), default=0.0)
        overall = "clean"
        if "blocked" in verdicts:
            overall = "blocked"
        elif "flagged" in verdicts:
            overall = "flagged"

        query_preview = query.strip() or " ".join(s["text"] for s in segments)
        if len(query_preview) > MAX_QUERY_PREVIEW_LENGTH:
            query_preview = query_preview[: MAX_QUERY_PREVIEW_LENGTH - 1].rstrip() + "…"

        categories = sorted({
            cat for s in segments for cat in s.get("matched_pattern_categories", [])
        })

        avg_drift = (
            sum(s["drift_score"] for s in segments) / len(segments) if segments else 0.0
        )

        session_row = ChatSession(
            id=session_id,
            timestamp=timestamp,
            created_at=created_at,
            source=source,
            user=user or "anonymous",
            query=query_preview,
            categories=",".join(categories),
            verdict=overall,
            num_segments=len(segments),
            num_flagged=num_flagged,
            max_risk=round(max_risk, 3),
            latency_ms=latency_ms,
            drift_threshold=0.5,
            topic_entropy=round(avg_drift, 3),
        )

        for seg in segments:
            session_row.segments.append(
                Segment(
                    segment_index=seg["segment_index"],
                    text=seg["text"],
                    source=seg.get("source", "user_message"),
                    heuristic_score=seg.get("heuristic_score", 0.0),
                    phrase_score=seg.get("phrase_score", 0.0),
                    drift_score=seg.get("drift_score", 0.0),
                    combined_risk=seg["combined_risk"],
                    verdict=seg["verdict"],
                    matched_pattern_categories=",".join(seg.get("matched_pattern_categories", [])),
                )
            )

        db.add(session_row)
        db.commit()

        return session_id
    finally:
        db.close()