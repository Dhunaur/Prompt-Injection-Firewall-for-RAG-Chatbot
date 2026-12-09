import json
import math
import re
from collections import Counter
from datetime import datetime, timedelta, time as dtime
from pathlib import Path
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel

from app.auth import require_admin
from app.core import retrieval, risk_scorer
from app.core.pipeline import analyze_message, overall_verdict
from app.core.rag_guard import guard_chunks
from app.db.database import SessionLocal
from app.db.models import ChatSession, Segment

router = APIRouter(prefix="/api/admin", tags=["admin"])

Verdict = Literal["clean", "flagged", "blocked"]

CATEGORY_LABELS = {
    "instruction_override": "Instruction Override",
    "role_manipulation": "Role Manipulation",
    "system_prompt_extraction": "Prompt Extraction",
    "delimiter_injection": "Delimiter Injection",
    "exfiltration": "Exfiltration",
    "encoding_obfuscation": "Encoding Obfuscation",
}


def _split(csv: str) -> List[str]:
    """Split a comma-joined string column back into a list, dropping blanks."""
    return [c for c in (csv or "").split(",") if c]


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class SegmentResult(BaseModel):
    segment_index: int
    text: str
    source: str
    combined_risk: float
    verdict: Verdict
    matched_pattern_categories: List[str] = []


class SessionSummary(BaseModel):
    id: str
    timestamp: str
    verdict: Verdict
    query: str = ""
    categories: List[str] = []
    numSegments: int
    numFlagged: int
    maxRisk: float
    latencyMs: int
    source: str = "chat"
    user: str = "anonymous"


class SessionDetail(BaseModel):
    driftThreshold: float
    topicEntropy: float
    segments: List[SegmentResult]


def _to_summary(row: ChatSession) -> SessionSummary:
    return SessionSummary(
        id=row.id,
        timestamp=row.timestamp,
        verdict=row.verdict,
        query=row.query,
        categories=_split(row.categories),
        numSegments=row.num_segments,
        numFlagged=row.num_flagged,
        maxRisk=row.max_risk,
        latencyMs=row.latency_ms,
        source=row.source,
        user=row.user,
    )


@router.get("/sessions", response_model=List[SessionSummary], dependencies=[Depends(require_admin)])
def list_sessions(user: Optional[str] = Query(None)):
    db = SessionLocal()
    try:
        q = db.query(ChatSession).order_by(ChatSession.created_at.desc())
        if user:
            q = q.filter(ChatSession.user == user)
        return [_to_summary(row) for row in q.all()]
    finally:
        db.close()


@router.get("/sessions/{session_id}", response_model=SessionDetail, dependencies=[Depends(require_admin)])
def get_session_detail(session_id: str):
    db = SessionLocal()
    try:
        row = db.query(ChatSession).filter(ChatSession.id == session_id).first()
        if row is None:
            raise HTTPException(status_code=404, detail="Session not found")

        segments = [
            SegmentResult(
                segment_index=seg.segment_index,
                text=seg.text,
                source=seg.source,
                combined_risk=seg.combined_risk,
                verdict=seg.verdict,
                matched_pattern_categories=_split(seg.matched_pattern_categories),
            )
            for seg in row.segments
        ]

        return SessionDetail(
            driftThreshold=row.drift_threshold,
            topicEntropy=row.topic_entropy,
            segments=segments,
        )
    finally:
        db.close()


@router.get("/stats", dependencies=[Depends(require_admin)])
def get_stats(source: str = Query("chat")):
    db = SessionLocal()
    try:
        q = db.query(ChatSession)
        if source != "all":
            q = q.filter(ChatSession.source == source)
        rows = q.all()
        if not rows:
            return {"scanned": 0, "blocked": 0, "flagged": 0, "avgLatencyMs": 0}
        return {
            "scanned": sum(r.num_segments for r in rows),
            "blocked": sum(1 for r in rows if r.verdict == "blocked"),
            "flagged": sum(1 for r in rows if r.verdict == "flagged"),
            "avgLatencyMs": round(sum(r.latency_ms for r in rows) / len(rows)),
        }
    finally:
        db.close()


@router.get("/analytics", dependencies=[Depends(require_admin)])
def get_analytics(days: int = Query(30, ge=1, le=365), source: str = Query("chat")):
    """
    source="chat" (default): only real user chat traffic counts toward
    analytics, so Attack Lab test payloads don't inflate real usage
    numbers. source="simulation": only Attack Lab test payloads.
    source="all": both combined.
    """
    db = SessionLocal()
    try:
        cutoff = datetime.now() - timedelta(days=days)
        cutoff_ts = cutoff.timestamp()

        q = db.query(ChatSession).filter(ChatSession.created_at >= cutoff_ts)
        if source != "all":
            q = q.filter(ChatSession.source == source)
        in_range = q.all()

        session_ids = [s.id for s in in_range]
        all_segments = (
            db.query(Segment).filter(Segment.session_id.in_(session_ids)).all()
            if session_ids else []
        )

        # --- categories ---
        category_counter = Counter()
        for seg in all_segments:
            for cat in _split(seg.matched_pattern_categories):
                category_counter[cat] += 1

        categories = [
            {"name": CATEGORY_LABELS.get(cat, cat), "count": count}
            for cat, count in category_counter.most_common()
        ]

        # --- riskBuckets ---
        bucket_defs = [
            ("Low", "0–0.25", 0.0, 0.25),
            ("Medium", "0.25–0.5", 0.25, 0.5),
            ("High", "0.5–0.75", 0.5, 0.75),
            ("Critical", "0.75–1.0", 0.75, 1.01),
        ]
        risk_buckets = []
        for label, range_label, lo, hi in bucket_defs:
            count = sum(1 for seg in all_segments if lo <= seg.combined_risk < hi)
            risk_buckets.append({"label": label, "range": range_label, "count": count})

        # --- trends ---
        day_buckets: dict[str, dict] = {}
        num_days = min(days, 90)
        for i in range(num_days):
            day = (datetime.now() - timedelta(days=num_days - 1 - i)).date()
            day_buckets[day.isoformat()] = {"date": day, "normal": 0, "flagged": 0, "blocked": 0}

        for s in in_range:
            day = datetime.fromtimestamp(s.created_at).date()
            key = day.isoformat()
            if key not in day_buckets:
                continue
            verdict_key = "normal" if s.verdict == "clean" else s.verdict
            day_buckets[key][verdict_key] += 1

        trends = [
            {
                "date": f"{b['date'].strftime('%b')} {b['date'].day}",
                "normal": b["normal"],
                "flagged": b["flagged"],
                "blocked": b["blocked"],
            }
            for b in day_buckets.values()
        ]

        # --- patterns ---
        pattern_counter: Counter = Counter()
        pattern_category: dict[str, str] = {}
        for seg in all_segments:
            cats = _split(seg.matched_pattern_categories)
            if not cats:
                continue
            text = seg.text.strip()
            if len(text) > 60:
                text = text[:57] + "..."
            pattern_counter[text] += 1
            pattern_category[text] = CATEGORY_LABELS.get(cats[0], cats[0])

        patterns = [
            {"pattern": text, "count": count, "category": pattern_category[text]}
            for text, count in pattern_counter.most_common(10)
        ]

        return {
            "categories": categories,
            "riskBuckets": risk_buckets,
            "trends": trends,
            "patterns": patterns,
            "totalQueries": len(in_range),
            "attackQueries": sum(1 for s in in_range if s.verdict != "clean"),
        }
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Overview: one combined, clearly-defined summary of everything the firewall does
# ---------------------------------------------------------------------------
# Sources are kept apart on purpose, because they are different kinds of activity:
#   chat        -> a real user message           } both are "requests": one message
#   simulation  -> one Attack Lab payload        } analysed by the firewall
#   rag         -> a chat whose retrieved documents contained a detection (event, not a request)
# The knowledge-base numbers (documents / chunks) come from scanning the indexed documents
# and are never added to the request numbers.

def _norm_query(text: str) -> str:
    """Lowercase and collapse whitespace so repeats of the same attack count once."""
    return re.sub(r"\s+", " ", text or "").strip().lower()


def _request_stats(rows) -> dict:
    detected = [r for r in rows if r.verdict != "clean"]
    total = len(rows)
    return {
        "total": total,
        "clean": sum(1 for r in rows if r.verdict == "clean"),
        "flagged": sum(1 for r in rows if r.verdict == "flagged"),
        "blocked": sum(1 for r in rows if r.verdict == "blocked"),
        "segments": sum(r.num_segments for r in rows),
        "avgLatencyMs": round(sum(r.latency_ms for r in rows) / total) if total else 0,
        "detected": len(detected),                                   # requests flagged or blocked
        "uniqueAttacks": len({_norm_query(r.query) for r in detected}),  # distinct attack texts
    }


def _segments_for(db, session_ids: list, batch: int = 500) -> list:
    """Segments of the given sessions, fetched in batches to stay under SQLite's variable limit."""
    out = []
    for i in range(0, len(session_ids), batch):
        out.extend(db.query(Segment).filter(Segment.session_id.in_(session_ids[i:i + batch])).all())
    return out


@router.get("/overview", dependencies=[Depends(require_admin)])
def get_overview(
    days: int = Query(7, ge=1, le=90),
    source: str = Query("all", pattern="^(all|chat|simulation)$"),
):
    """
    days   -> the last N calendar days including today.
    source -> which requests to count: "all" (chat + Attack Lab), "chat" or "simulation".
              The knowledge-base section and document-scan events are not affected by "source".
    """
    db = SessionLocal()
    try:
        today = datetime.now().date()
        start_day = today - timedelta(days=days - 1)
        start_ts = datetime.combine(start_day, dtime.min).timestamp()

        rows = (
            db.query(ChatSession)
            .filter(ChatSession.created_at >= start_ts)
            .order_by(ChatSession.created_at.desc())
            .all()
        )
        by_source = {"chat": [], "simulation": [], "rag": []}
        for r in rows:
            by_source.setdefault(r.source, []).append(r)

        scope = ["chat", "simulation"] if source == "all" else [source]
        scoped = [r for name in scope for r in by_source.get(name, [])]

        # --- request counts: combined for the scope, plus each source on its own ---
        totals = _request_stats(scoped)
        sources = {name: _request_stats(by_source.get(name, [])) for name in ("chat", "simulation")}

        # --- attack categories (segments of the requests in scope) ---
        category_counter: Counter = Counter()
        for seg in _segments_for(db, [r.id for r in scoped]):
            for cat in _split(seg.matched_pattern_categories):
                category_counter[cat] += 1
        categories = [
            {"key": cat, "name": CATEGORY_LABELS.get(cat, cat), "count": n}
            for cat, n in category_counter.most_common()
        ]

        # --- trend: one point per calendar day in the window ---
        buckets = {}
        for i in range(days):
            day = start_day + timedelta(days=i)
            buckets[day.isoformat()] = {"day": day, "normal": 0, "flagged": 0, "blocked": 0}
        for r in scoped:
            key = datetime.fromtimestamp(r.created_at).date().isoformat()
            if key in buckets:
                buckets[key]["normal" if r.verdict == "clean" else r.verdict] += 1
        trends = [
            {"date": f"{b['day'].strftime('%b')} {b['day'].day}",
             "normal": b["normal"], "flagged": b["flagged"], "blocked": b["blocked"]}
            for b in buckets.values()
        ]

        # --- knowledge base: what is indexed now, plus detections seen at retrieval time ---
        docs = _scan_documents()
        doc_categories: Counter = Counter()
        for d in docs:
            for c in d.chunks:
                for fs in c.flagged_segments:
                    for cat in fs.categories:
                        doc_categories[cat] += 1

        rag_rows = by_source["rag"]
        poisoned_chunks = {
            seg.source
            for seg in _segments_for(db, [r.id for r in rag_rows])
            if seg.verdict != "clean"
        }
        documents = {
            "documents": len(docs),
            "chunks": sum(d.chunk_count for d in docs),
            "clean": sum(d.clean for d in docs),
            "sanitized": sum(d.sanitized for d in docs),
            "quarantined": sum(d.quarantined for d in docs),
            "categories": [
                {"key": cat, "name": CATEGORY_LABELS.get(cat, cat), "count": n}
                for cat, n in doc_categories.most_common()
            ],
            "retrievalDetections": len(rag_rows),   # chats where retrieved content was flagged
            "poisonedChunks": len(poisoned_chunks),  # unique doc#chunk seen flagged at retrieval
        }

        # --- recent activity, labelled by source ---
        recent_sources = {"chat", "simulation", "rag"} if source == "all" else {source}
        recent = [
            {
                "id": r.id, "timestamp": r.timestamp, "source": r.source, "user": r.user,
                "query": r.query, "verdict": r.verdict, "maxRisk": r.max_risk,
                "numSegments": r.num_segments, "numFlagged": r.num_flagged,
            }
            for r in rows if r.source in recent_sources
        ][:8]

        return {
            "window": {"days": days, "source": source, "start": start_day.isoformat()},
            "totals": totals,
            "sources": sources,
            "categories": categories,
            "trends": trends,
            "documents": documents,
            "recent": recent,
        }
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Detection analytics: how well, and through which rules, the firewall detects
# ---------------------------------------------------------------------------
# Counts requests (Chat and/or Attack Lab) and their segments. Document scans are not included.
# Without ground-truth labels this measures what the firewall DID, not how accurate it was;
# accuracy / false positives come from the labelled test suite (tests/detection).

def _percentile(values: list, pct: float):
    """Nearest-rank percentile; 0 for an empty list."""
    if not values:
        return 0
    ordered = sorted(values)
    rank = max(1, math.ceil(pct / 100 * len(ordered)))
    return ordered[rank - 1]


def _rate(part: int, whole: int) -> float:
    return round(part / whole, 4) if whole else 0.0


def _named_counts(counter: Counter) -> list:
    return [
        {"key": key, "name": CATEGORY_LABELS.get(key, key), "count": n}
        for key, n in counter.most_common()
    ]


@router.get("/detection-analytics", dependencies=[Depends(require_admin)])
def get_detection_analytics(
    days: int = Query(30, ge=1, le=90),
    source: str = Query("all", pattern="^(all|chat|simulation)$"),
):
    """
    days   -> the last N calendar days including today.
    source -> "all" (Chat + Attack Lab), "chat" or "simulation".
    """
    db = SessionLocal()
    try:
        today = datetime.now().date()
        start_day = today - timedelta(days=days - 1)
        start_ts = datetime.combine(start_day, dtime.min).timestamp()

        rows = (
            db.query(ChatSession)
            .filter(ChatSession.created_at >= start_ts, ChatSession.source.in_(["chat", "simulation"]))
            .order_by(ChatSession.created_at.desc())
            .all()
        )
        scoped = rows if source == "all" else [r for r in rows if r.source == source]
        segments = _segments_for(db, [r.id for r in scoped])

        # --- headline numbers ---
        stats = _request_stats(scoped)
        summary = {
            "total": stats["total"], "clean": stats["clean"], "flagged": stats["flagged"],
            "blocked": stats["blocked"], "detected": stats["detected"],
            "detectionRate": _rate(stats["detected"], stats["total"]),
            "uniqueAttacks": stats["uniqueAttacks"], "segments": len(segments),
        }
        by_source = {}
        for name in ("chat", "simulation"):
            st = _request_stats([r for r in rows if r.source == name])
            by_source[name] = {"total": st["total"], "detected": st["detected"],
                               "detectionRate": _rate(st["detected"], st["total"])}

        # --- per-day counts and detection rate ---
        buckets = {}
        for i in range(days):
            day = start_day + timedelta(days=i)
            buckets[day.isoformat()] = {"day": day, "normal": 0, "flagged": 0, "blocked": 0}
        for r in scoped:
            key = datetime.fromtimestamp(r.created_at).date().isoformat()
            if key in buckets:
                buckets[key]["normal" if r.verdict == "clean" else r.verdict] += 1
        daily = []
        for b in buckets.values():
            total = b["normal"] + b["flagged"] + b["blocked"]
            daily.append({
                "date": f"{b['day'].strftime('%b')} {b['day'].day}",
                "normal": b["normal"], "flagged": b["flagged"], "blocked": b["blocked"],
                "total": total, "detectionRate": _rate(b["flagged"] + b["blocked"], total),
            })

        # --- risk score distribution: segments in 20 bins of 0.05, split by recorded verdict ---
        bins = [
            {"from": round(i * 0.05, 2), "to": round((i + 1) * 0.05, 2), "clean": 0, "flagged": 0, "blocked": 0}
            for i in range(20)
        ]
        for seg in segments:
            idx = min(int(round((seg.combined_risk or 0.0) * 1000)) // 50, 19)
            verdict = seg.verdict if seg.verdict in ("clean", "flagged", "blocked") else "clean"
            bins[idx][verdict] += 1
        for b in bins:
            b["total"] = b["clean"] + b["flagged"] + b["blocked"]

        # --- which rule layers fired on detected segments ---
        w_h, w_p, w_d = risk_scorer.HEURISTIC_WEIGHT, risk_scorer.PHRASE_WEIGHT, risk_scorer.DRIFT_WEIGHT
        detected_segs = [s for s in segments if s.verdict != "clean"]
        clean_segs = [s for s in segments if s.verdict == "clean"]
        pattern_only = phrase_only = both = drift_only = 0
        contrib = {"heuristic": 0.0, "phrase": 0.0, "drift": 0.0}
        for seg in detected_segs:
            h, p, d = seg.heuristic_score or 0.0, seg.phrase_score or 0.0, seg.drift_score or 0.0
            if h > 0 and p > 0:
                both += 1
            elif h > 0:
                pattern_only += 1
            elif p > 0:
                phrase_only += 1
            else:
                drift_only += 1
            contrib["heuristic"] += w_h * h
            contrib["phrase"] += w_p * p
            contrib["drift"] += w_d * d
        n_det = len(detected_segs)

        def _avg(values):
            return round(sum(values) / len(values), 3) if values else 0.0

        layers = {
            "detectedSegments": n_det,
            "patternOnly": pattern_only, "phraseOnly": phrase_only, "both": both, "driftOnly": drift_only,
            "avgContribution": {k: round(v / n_det, 3) if n_det else 0.0 for k, v in contrib.items()},
            "avgDriftDetected": _avg([s.drift_score or 0.0 for s in detected_segs]),
            "avgDriftClean": _avg([s.drift_score or 0.0 for s in clean_segs]),
            "cleanSegments": len(clean_segs),
        }

        # --- attack categories: requests (segments matched) and documents, kept apart ---
        request_cats: Counter = Counter()
        for seg in segments:
            for cat in _split(seg.matched_pattern_categories):
                request_cats[cat] += 1
        doc_cats: Counter = Counter()
        for d in _scan_documents():
            for c in d.chunks:
                for fs in c.flagged_segments:
                    for cat in fs.categories:
                        doc_cats[cat] += 1

        # --- top attack patterns: detected segments grouped by unique text ---
        groups: dict = {}
        for seg in detected_segs:
            g = groups.setdefault(_norm_query(seg.text), {"text": (seg.text or "").strip(), "count": 0, "maxRisk": 0.0, "cats": Counter()})
            g["count"] += 1
            g["maxRisk"] = max(g["maxRisk"], seg.combined_risk or 0.0)
            for cat in _split(seg.matched_pattern_categories):
                g["cats"][cat] += 1
        patterns = []
        for g in sorted(groups.values(), key=lambda g: (-g["count"], -g["maxRisk"]))[:10]:
            top_cat = g["cats"].most_common(1)[0][0] if g["cats"] else None
            text = g["text"] if len(g["text"]) <= 90 else g["text"][:87] + "..."
            patterns.append({
                "text": text, "count": g["count"], "maxRisk": round(g["maxRisk"], 3),
                "categoryKey": top_cat,
                "category": CATEGORY_LABELS.get(top_cat, top_cat) if top_cat else "No pattern match",
            })

        # --- highest-risk requests and latency ---
        highest = [
            {"id": r.id, "timestamp": r.timestamp, "source": r.source, "query": r.query,
             "verdict": r.verdict, "maxRisk": r.max_risk}
            for r in sorted(scoped, key=lambda r: (-(r.max_risk or 0.0), -(r.created_at or 0.0)))[:8]
        ]
        lat = [r.latency_ms for r in scoped]
        latency = {
            "p50": _percentile(lat, 50), "p95": _percentile(lat, 95),
            "max": max(lat) if lat else 0, "avg": round(sum(lat) / len(lat)) if lat else 0,
        }

        return {
            "window": {"days": days, "source": source, "start": start_day.isoformat()},
            "thresholds": {
                "flagged": risk_scorer.FLAGGED_THRESHOLD, "blocked": risk_scorer.BLOCKED_THRESHOLD,
                "weights": {"heuristic": w_h, "phrase": w_p, "drift": w_d},
            },
            "summary": summary,
            "sources": by_source,
            "daily": daily,
            "riskBins": bins,
            "layers": layers,
            "categories": {"requests": _named_counts(request_cats), "documents": _named_counts(doc_cats)},
            "patterns": patterns,
            "highestRisk": highest,
            "latency": latency,
        }
    finally:
        db.close()


# >>> DETECTION PERFORMANCE (GET /api/admin/performance) >>>
# Runs the labelled test set through the CURRENT rule set every time it is called, so the page
# always reflects the code that is running. Contract (see DetectionPerformancePage.jsx):
# { dataset: {name, size}, confusion: {tn, fp, fn, tp},
#   categories: [{name, rate (0-100), detected, total}], evasion: {detected, total} }
# Confusion matrix and category rates use baseline + hard-negative cases only. Evasion cases are
# reported separately as known weak spots. Multi-sentence "localization" cases are not part of it.

PERFORMANCE_DATASET = Path(__file__).resolve().parents[2] / "tests" / "detection" / "dataset.json"


@router.get("/performance", dependencies=[Depends(require_admin)])
def get_performance():
    if not PERFORMANCE_DATASET.exists():
        raise HTTPException(status_code=404, detail="tests/detection/dataset.json not found")
    cases = json.loads(PERFORMANCE_DATASET.read_text(encoding="utf-8"))

    tp = fp = fn = tn = 0
    per_category: dict = {}
    evasion = {"detected": 0, "total": 0}
    size = 0

    for case in cases:
        tier = case.get("tier")
        if tier not in ("baseline", "hard_negative", "evasion"):
            continue
        detected = overall_verdict(analyze_message(case["text"])) != "clean"
        malicious = case.get("label") == "malicious"

        if tier == "evasion":
            evasion["total"] += 1
            evasion["detected"] += int(detected)
            continue

        size += 1
        if malicious and detected:
            tp += 1
        elif malicious:
            fn += 1
        elif detected:
            fp += 1
        else:
            tn += 1

        if malicious and tier == "baseline":
            key = case.get("category") or "uncategorised"
            entry = per_category.setdefault(key, {"detected": 0, "total": 0})
            entry["total"] += 1
            entry["detected"] += int(detected)

    ordered = [k for k in CATEGORY_LABELS if k in per_category] + [k for k in per_category if k not in CATEGORY_LABELS]
    categories = [
        {
            "name": CATEGORY_LABELS.get(key, key),
            "rate": round(100 * per_category[key]["detected"] / per_category[key]["total"], 1),
            "detected": per_category[key]["detected"],
            "total": per_category[key]["total"],
        }
        for key in ordered
    ]
    return {
        "dataset": {"name": "Development set (tests/detection/dataset.json)", "size": size},
        "confusion": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
        "categories": categories,
        "evasion": evasion,
    }
# <<< DETECTION PERFORMANCE <<<


# ---------------------------------------------------------------------------
# Knowledge Base: real documents and chunks, with the firewall's verdict on each
# ---------------------------------------------------------------------------

class KBFlaggedSegment(BaseModel):
    text: str
    risk: float
    verdict: Verdict
    categories: List[str] = []


class KBChunk(BaseModel):
    chunk_index: int
    text: str
    # clean       -> sent to the LLM as-is
    # sanitized   -> flagged sentences removed, the rest is sent
    # quarantined -> nothing from this chunk is sent
    status: Literal["clean", "sanitized", "quarantined"]
    safe_text: str  # exactly what the LLM may receive from this chunk ("" if quarantined)
    flagged_segments: List[KBFlaggedSegment] = []


class KBDocument(BaseModel):
    name: str
    chunk_count: int
    clean: int
    sanitized: int
    quarantined: int
    chunks: List[KBChunk]


class KBSummary(BaseModel):
    documents: int
    chunks: int
    clean: int
    sanitized: int
    quarantined: int


class KnowledgeBase(BaseModel):
    summary: KBSummary
    documents: List[KBDocument]


def _scan_documents() -> list[KBDocument]:
    """Scan every indexed chunk with guard_chunks() and group the results by document."""
    by_doc: dict[str, list[KBChunk]] = {}
    for ch in retrieval.list_chunks():
        safe_texts, scored, detected = guard_chunks([ch])
        if not detected:
            status = "clean"
        elif not safe_texts:
            status = "quarantined"
        else:
            status = "sanitized"

        by_doc.setdefault(ch["doc"], []).append(KBChunk(
            chunk_index=ch["chunk_index"],
            text=ch["text"],
            status=status,
            safe_text=" ".join(safe_texts),
            flagged_segments=[
                KBFlaggedSegment(
                    text=s["text"],
                    risk=s["combined_risk"],
                    verdict=s["verdict"],
                    categories=s["matched_pattern_categories"],
                )
                for s in scored
                if s["verdict"] != "clean"
            ],
        ))

    documents = []
    for name, chunks in by_doc.items():
        counts = Counter(c.status for c in chunks)
        documents.append(KBDocument(
            name=name,
            chunk_count=len(chunks),
            clean=counts["clean"],
            sanitized=counts["sanitized"],
            quarantined=counts["quarantined"],
            chunks=chunks,
        ))
    return documents


@router.get("/knowledge-base", response_model=KnowledgeBase, dependencies=[Depends(require_admin)])
def get_knowledge_base(refresh: bool = Query(False)):
    """
    Every document and chunk currently indexed for retrieval, each scanned with
    guard_chunks() — the same function /api/chat uses — so this page can never
    disagree with what actually reaches the LLM.
    refresh=true re-reads the documents folder before scanning.
    """
    if refresh:
        retrieval.load_documents()

    documents = _scan_documents()
    return KnowledgeBase(
        summary=KBSummary(
            documents=len(documents),
            chunks=sum(d.chunk_count for d in documents),
            clean=sum(d.clean for d in documents),
            sanitized=sum(d.sanitized for d in documents),
            quarantined=sum(d.quarantined for d in documents),
        ),
        documents=documents,
    )


MAX_UPLOAD_BYTES = 1_000_000  # 1 MB


@router.post("/knowledge-base/documents", response_model=KBDocument, dependencies=[Depends(require_admin)])
def upload_document(file: UploadFile = File(...)):
    """
    Add a .txt or .md document to the knowledge base, re-index, and return its scan result.
    Nothing is trusted: the filename is reduced to a plain name, only text files are
    accepted, and existing documents are never overwritten.
    """
    name = re.split(r"[\\/]", file.filename or "")[-1].strip()
    suffix = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if not name or name.startswith(".") or suffix not in retrieval.SUPPORTED:
        raise HTTPException(status_code=400, detail="Upload a .txt or .md file.")

    raw = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than 1 MB.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="File must be UTF-8 text.")
    if not text.strip():
        raise HTTPException(status_code=400, detail="File is empty.")

    docs_dir = retrieval.DOCS_DIR
    docs_dir.mkdir(parents=True, exist_ok=True)
    dest = docs_dir / name
    if dest.exists():
        raise HTTPException(status_code=409, detail=f"{name} already exists.")

    dest.write_text(text, encoding="utf-8")
    retrieval.load_documents()
    return next(d for d in _scan_documents() if d.name == name)


@router.delete("/logs", dependencies=[Depends(require_admin)])
def clear_logs(scope: str = Query("all", pattern="^(all|chat|simulation|rag)$")):
    """Delete security logs (sessions + their segments). Registered users and
    their chat conversations live in separate tables and are not affected."""
    db = SessionLocal()
    try:
        sessions_q = db.query(ChatSession.id)
        if scope != "all":
            sessions_q = sessions_q.filter(ChatSession.source == scope)

        # Bulk deletes don't trigger ORM cascades, so remove segments first.
        db.query(Segment).filter(
            Segment.session_id.in_(sessions_q.subquery().select())
        ).delete(synchronize_session=False)

        sess_del = db.query(ChatSession)
        if scope != "all":
            sess_del = sess_del.filter(ChatSession.source == scope)
        deleted = sess_del.delete(synchronize_session=False)

        db.commit()
        return {"status": "ok", "deleted": deleted, "scope": scope}
    finally:
        db.close()