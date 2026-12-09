"""
Admin endpoints for the Settings, Security Alerts and Pipeline Monitor pages.

  GET  /api/admin/settings            current thresholds + module switches
  PUT  /api/admin/settings            change them (applies immediately, persisted)
  GET  /api/admin/alerts              alerts derived from the stored sessions
  POST /api/admin/alerts/{id}/ack     acknowledge one alert
  GET  /api/admin/pipeline/latest     replay the most recent request, with timings
  GET  /api/admin/drift               how observed attack phrasings drift from the known ones

Alerts are not a separate log: they are computed from the same `sessions` /
`segments` rows the Chat Logs page reads, so they can never disagree with it.
Only the acknowledgements are stored on their own (`alert_acks`).
"""

import hashlib
import time
from collections import Counter, defaultdict
from datetime import datetime
from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.admin import CATEGORY_LABELS, _split
from app.auth import require_admin
from app.core import drift_monitor, risk_scorer, settings_store
from app.core.pipeline import analyze_message, get_modules, overall_verdict
from app.db.database import SessionLocal
from app.db.models import AlertAck, ChatSession, Segment

router = APIRouter(prefix="/api/admin", tags=["admin"])


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
class ModuleFlags(BaseModel):
    phrase: bool
    drift: bool


class DetectionSettings(BaseModel):
    blockThreshold: float = Field(gt=0, le=1)
    flagThreshold: float = Field(gt=0, lt=1)
    modules: ModuleFlags


@router.get("/settings", response_model=DetectionSettings, dependencies=[Depends(require_admin)])
def get_settings():
    return settings_store.current()


@router.put("/settings", response_model=DetectionSettings, dependencies=[Depends(require_admin)])
def put_settings(payload: DetectionSettings):
    try:
        return settings_store.save(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


# ---------------------------------------------------------------------------
# Alerts
# ---------------------------------------------------------------------------
Severity = Literal["high", "medium", "low"]

BURST_WINDOW_SECS = 600   # "repeated blocks" = this many blocked chat messages...
BURST_MIN_BLOCKS = 3      # ...from one user inside this window
MAX_ALERTS = 100


class Alert(BaseModel):
    id: str
    severity: Severity
    title: str
    description: str
    time: str
    acknowledged: bool = False


class AlertList(BaseModel):
    alerts: List[Alert]


def _ago(ts: float) -> str:
    secs = max(0, int(time.time() - ts))
    if secs < 60:
        return "just now"
    for size, unit in ((86400, "day"), (3600, "hour"), (60, "minute")):
        if secs >= size:
            n = secs // size
            return f"{n} {unit}{'' if n == 1 else 's'} ago"
    return "just now"


def _labels(cats: list[str]) -> str:
    return ", ".join(CATEGORY_LABELS.get(c, c) for c in cats)


def _build_alerts(db, days: int) -> list[tuple[float, dict]]:
    """Return (created_at, alert-dict) pairs, unsorted and without `acknowledged`."""
    cutoff = time.time() - days * 86400
    rows = (
        db.query(ChatSession)
        .filter(
            ChatSession.created_at >= cutoff,
            ChatSession.source.in_(("chat", "rag")),  # real traffic; Attack Lab runs are excluded
            ChatSession.verdict != "clean",
        )
        .order_by(ChatSession.created_at.desc())
        .limit(500)
        .all()
    )

    # Flagged/blocked segments of the retrieved-document sessions, to name the file.
    rag_ids = [s.id for s in rows if s.source == "rag"]
    rag_segments: dict[str, list] = defaultdict(list)
    if rag_ids:
        for seg in db.query(Segment).filter(Segment.session_id.in_(rag_ids), Segment.verdict != "clean"):
            rag_segments[seg.session_id].append(seg)

    out: list[tuple[float, dict]] = []
    blocked_by_user: dict[str, list[float]] = defaultdict(list)

    for s in rows:
        cats = _split(s.categories)

        if s.source == "chat":
            if s.verdict == "blocked":
                blocked_by_user[s.user].append(s.created_at)
                matched = f", matching {_labels(cats)}" if cats else ""
                out.append((s.created_at, {
                    "id": f"block:{s.id}", "severity": "medium",
                    "title": "Injection attempt blocked",
                    "description": f"A message from {s.user} was blocked (risk {s.max_risk:.2f}){matched}. It never reached the assistant.",
                }))
            else:
                matched = f" ({_labels(cats)})" if cats else ""
                out.append((s.created_at, {
                    "id": f"flag:{s.id}", "severity": "low",
                    "title": "Message partly flagged",
                    "description": f"Flagged text in a message from {s.user}{matched} was removed before it reached the assistant.",
                }))
            continue

        # source == "rag": retrieved document content had a detection
        by_doc: dict[str, list] = defaultdict(list)
        for seg in rag_segments.get(s.id, []):
            by_doc[seg.source.split("#")[0]].append(seg)

        if not by_doc:
            out.append((s.created_at, {
                "id": f"rag:{s.id}", "severity": "high",
                "title": "Indirect injection found in knowledge base",
                "description": "Retrieved document content matched the detection rules.",
            }))
            continue

        for doc, segs in by_doc.items():
            seg_cats = sorted({c for sg in segs for c in _split(sg.matched_pattern_categories)})
            matched = f" Matched: {_labels(seg_cats)}." if seg_cats else ""
            blocked_chunks = sorted({sg.source for sg in segs if sg.verdict == "blocked"})
            if blocked_chunks:
                out.append((s.created_at, {
                    "id": f"rag:{s.id}:{doc}", "severity": "high",
                    "title": "Indirect injection found in knowledge base",
                    "description": f"{', '.join(blocked_chunks)} was quarantined.{matched} Nothing from it reached the assistant.",
                }))
            else:
                out.append((s.created_at, {
                    "id": f"rag:{s.id}:{doc}", "severity": "medium",
                    "title": "Suspicious text removed from a document",
                    "description": f"{len(segs)} sentence{'' if len(segs) == 1 else 's'} in {doc} {'was' if len(segs) == 1 else 'were'} removed before reaching the assistant.{matched}",
                }))

    # Repeated blocks from the same user: >= BURST_MIN_BLOCKS inside BURST_WINDOW_SECS.
    for user, stamps in blocked_by_user.items():
        stamps.sort()
        per_hour: dict[int, tuple[int, float]] = {}
        j = 0
        for i, t in enumerate(stamps):
            while stamps[j] < t - BURST_WINDOW_SECS:
                j += 1
            count = i - j + 1
            if count >= BURST_MIN_BLOCKS:
                hour = int(t // 3600)
                best = max(count, per_hour[hour][0]) if hour in per_hour else count
                per_hour[hour] = (best, t)
        who = hashlib.sha1(user.encode()).hexdigest()[:8]
        for hour, (count, t) in per_hour.items():
            out.append((t, {
                "id": f"burst:{who}:{hour}", "severity": "high",
                "title": "Multiple blocked injection attempts",
                "description": f"{count} blocked messages from {user} within {BURST_WINDOW_SECS // 60} minutes.",
            }))

    # A settings change is a security-relevant event too.
    updated = settings_store.last_updated()
    if updated and updated >= cutoff:
        cur = settings_store.current()
        mods = cur["modules"]
        out.append((updated, {
            "id": f"settings:{int(updated)}", "severity": "low",
            "title": "Detection settings changed",
            "description": (
                f"Block threshold {cur['blockThreshold']:.2f}, flag threshold {cur['flagThreshold']:.2f}; "
                f"suspicious-phrase rules {'on' if mods['phrase'] else 'off'}, "
                f"topic drift analysis {'on' if mods['drift'] else 'off'}."
            ),
        }))

    return out


@router.get("/alerts", response_model=AlertList, dependencies=[Depends(require_admin)])
def list_alerts(days: int = Query(7, ge=1, le=90)):
    db = SessionLocal()
    try:
        items = _build_alerts(db, days)
        items.sort(key=lambda pair: pair[0], reverse=True)
        items = items[:MAX_ALERTS]

        ids = [a["id"] for _, a in items]
        acked = (
            {r.alert_id for r in db.query(AlertAck).filter(AlertAck.alert_id.in_(ids))}
            if ids else set()
        )
        return AlertList(alerts=[
            Alert(**a, time=_ago(ts), acknowledged=a["id"] in acked) for ts, a in items
        ])
    finally:
        db.close()


@router.post("/alerts/{alert_id}/ack", dependencies=[Depends(require_admin)])
def acknowledge_alert(alert_id: str):
    if not alert_id or len(alert_id) > 200:
        raise HTTPException(status_code=400, detail="Invalid alert id.")
    db = SessionLocal()
    try:
        if db.get(AlertAck, alert_id) is None:
            db.add(AlertAck(alert_id=alert_id, acknowledged_at=time.time()))
            db.commit()
        return {"status": "ok", "id": alert_id}
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Pipeline monitor
# ---------------------------------------------------------------------------
def _ms(seconds: float) -> float:
    return round(seconds * 1000, 2)


@router.get("/pipeline/latest", dependencies=[Depends(require_admin)])
def pipeline_latest():
    """
    Takes the most recent stored request (chat or Attack Lab) and runs it through
    the CURRENT pipeline again with timers on, so every stage shows a real
    duration and real output. The text is rebuilt from the stored segments
    because the session's `query` column is truncated.
    """
    block, flag = risk_scorer.get_thresholds()

    db = SessionLocal()
    try:
        row = (
            db.query(ChatSession)
            .filter(ChatSession.source != "rag")
            .order_by(ChatSession.created_at.desc())
            .first()
        )
        if row is None:
            return {
                "id": None,
                "query": "No requests recorded yet. Send a chat message or run an Attack Lab payload.",
                "decision": "allowed", "score": 0.0, "threshold": block,
                "segments": [], "stages": [],
            }
        session_id, source = row.id, row.source
        text = " ".join(seg.text for seg in row.segments) or row.query
    finally:
        db.close()

    timings: dict[str, float] = {}
    segments = analyze_message(text, timings=timings)

    start = time.perf_counter()
    verdict = overall_verdict(segments)
    decision_time = time.perf_counter() - start

    mods = get_modules()
    score = max((s["combined_risk"] for s in segments), default=0.0)

    matched = sorted({c for s in segments for c in s["matched_pattern_categories"]})
    rules_detail = f"Matched: {_labels(matched)}" if matched else "No injection patterns matched"
    if not mods["phrase"]:
        rules_detail += ". Suspicious-phrase rules are off in Settings"
    else:
        n_phrase = sum(1 for s in segments if s["phrase_score"] > 0)
        if n_phrase:
            rules_detail += f". Suspicious phrases in {n_phrase} segment{'' if n_phrase == 1 else 's'}"

    if mods["drift"]:
        top_drift = max((s["drift_score"] for s in segments), default=0.0)
        drift_detail = f"Highest topic drift {top_drift:.2f} (low overlap with the expected support topics)"
    else:
        drift_detail = "Topic drift analysis is off in Settings"

    if verdict == "blocked":
        decision_detail = f"Blocked (block threshold {block:.2f})"
    elif verdict == "flagged":
        decision_detail = f"Allowed. Flagged text is removed before the assistant sees it (flag threshold {flag:.2f})"
    else:
        decision_detail = "Allowed"

    n = len(segments)
    return {
        "id": session_id,
        "query": text,
        "decision": "blocked" if verdict == "blocked" else "allowed",
        "score": score,
        "threshold": block,
        "segments": [
            {"text": s["text"], "risk": s["combined_risk"], "level": s["verdict"]}
            for s in segments if s["verdict"] != "clean"
        ],
        "stages": [
            {"key": "input", "name": "Input received", "ms": 0.0,
             "detail": f"Replayed from stored {source} request {session_id}"},
            {"key": "segmentation", "name": "Segmentation", "ms": _ms(timings.get("segmentation", 0.0)),
             "detail": f"Split into {n} segment{'' if n == 1 else 's'}"},
            {"key": "rules", "name": "Rule detector", "ms": _ms(timings.get("rules", 0.0)),
             "detail": rules_detail},
            {"key": "drift", "name": "Drift analysis", "ms": _ms(timings.get("drift", 0.0)),
             "detail": drift_detail},
            {"key": "risk", "name": "Risk scorer", "ms": _ms(timings.get("risk", 0.0)),
             "detail": f"Highest segment score {score:.2f}"},
            {"key": "decision", "name": "Decision", "ms": _ms(decision_time),
             "detail": decision_detail},
        ],
    }


# ---------------------------------------------------------------------------
# Semantic drift monitor
# ---------------------------------------------------------------------------
MAX_VARIATIONS_SHOWN = 15
MAX_TIMELINE_POINTS = 6
MAX_VARIATION_CHARS = 140


@router.get("/drift", dependencies=[Depends(require_admin)])
def drift_data(days: int = Query(30, ge=1, le=365), include_tests: bool = Query(False)):
    """
    For each attack family, the distinct sentences from stored traffic that
    matched it, each scored for similarity to the family's reference phrase
    (see app/core/drift_monitor.py). Real chat messages and retrieved documents
    only, unless include_tests=true adds Attack Lab runs.
    """
    sources = ("chat", "rag", "simulation") if include_tests else ("chat", "rag")
    cutoff = time.time() - days * 86400

    db = SessionLocal()
    try:
        rows = (
            db.query(Segment.text, Segment.matched_pattern_categories, ChatSession.created_at)
            .join(ChatSession, Segment.session_id == ChatSession.id)
            .filter(
                ChatSession.created_at >= cutoff,
                ChatSession.source.in_(sources),
                Segment.matched_pattern_categories != "",
            )
            .order_by(ChatSession.created_at.asc())
            .all()
        )
    finally:
        db.close()

    # family -> normalised sentence -> {text, count, first, last}
    seen: dict[str, dict[str, dict]] = {fam: {} for fam in drift_monitor.REFERENCES}
    for text, cats, ts in rows:
        norm = drift_monitor.normalize(text)
        if not norm:
            continue
        for fam in _split(cats):
            bucket = seen.get(fam)
            if bucket is None:
                continue  # a category that has no reference phrase yet
            entry = bucket.get(norm)
            if entry is None:
                bucket[norm] = {"text": text.strip(), "count": 1, "first": ts, "last": ts}
            else:
                entry["count"] += 1
                entry["last"] = ts

    families = []
    for fam, reference in drift_monitor.REFERENCES.items():
        entries = list(seen[fam].items())
        scored = [(drift_monitor.similarity(norm, reference), entry) for norm, entry in entries]
        mean = sum(sim for sim, _ in scored) / len(scored) if scored else 0.0

        newest_first = sorted(scored, key=lambda pair: pair[1]["last"], reverse=True)
        variations = [
            {
                "text": e["text"] if len(e["text"]) <= MAX_VARIATION_CHARS else e["text"][: MAX_VARIATION_CHARS - 1].rstrip() + "…",
                "similarity": round(sim * 100),
                "count": e["count"],
                "lastSeen": _ago(e["last"]),
            }
            for sim, e in newest_first[:MAX_VARIATIONS_SHOWN]
        ]

        # Timeline: the days on which new phrasings first appeared.
        per_day = Counter(datetime.fromtimestamp(e["first"]).date() for _, e in scored)
        days_sorted = sorted(per_day)
        shown = days_sorted[-MAX_TIMELINE_POINTS:]
        timeline = []
        for i, day in enumerate(shown):
            n = per_day[day]
            if i == 0 and len(shown) == len(days_sorted):
                label = "First seen" + ("" if n == 1 else f" ({n} phrasings)")
            else:
                label = f"{n} new phrasing{'' if n == 1 else 's'}"
            timeline.append({"date": f"{day.strftime('%b')} {day.day}", "label": label})

        families.append({
            "id": fam,
            "label": CATEGORY_LABELS.get(fam, fam),
            "original": reference,
            "similarity": round(mean * 100),
            "level": drift_monitor.drift_level(mean, len(entries)),
            "variations": variations,
            "totalVariations": len(entries),
            "timeline": timeline,
        })

    # Families with observations first, so the page opens on something with data.
    order = {fam: i for i, fam in enumerate(drift_monitor.REFERENCES)}
    families.sort(key=lambda f: (-f["totalVariations"], order[f["id"]]))
    return {"days": days, "families": families}