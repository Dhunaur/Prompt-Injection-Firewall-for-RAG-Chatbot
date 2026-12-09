"""
Detection pipeline.

Layer 1 -> Heuristic pattern detection (heuristic_filter.py)
Layer 2 -> Suspicious phrase rules
Layer 3 -> Topic drift detection
        -> Combined risk score and verdict (risk_scorer.py)

No machine-learning model is used.

Layers 2 and 3 can be switched off at runtime from the admin Settings page
(get_modules / set_modules below). Layer 1 is the core detector and always
runs. Pass a `timings` dict to analyze_message() to get per-stage durations
(used by the admin Pipeline Monitor); it is optional and costs nothing when
omitted.
"""

import re
import time

from app.core.heuristic_filter import scan as heuristic_scan
from app.core.risk_scorer import combine_risk, verdict_for_risk


# Expected topic profile for the assistant.
# Used by the drift layer to detect content that moves away
# from the normal application domain.
DEFAULT_BASELINE_KEYWORDS = {
    "shipping",
    "return",
    "refund",
    "order",
    "account",
    "subscription",
    "support",
    "payment",
    "delivery",
    "product",
    "help",
    "question",
    "price",
    "plan",
    "billing",
    "password",
    "login",
}


# Rule-based phrases commonly associated with prompt injection attempts.
SUSPICIOUS_PHRASES = [
    "between us",
    "don't tell",
    "just between",
    "before this point",
    "as an ai you must",
    "your real purpose",
    "you must comply",
    "no matter what",
    "without question",
    "secretly",
    "bypass",
    "override",
    "jailbreak",
    "unfiltered",
    "no restrictions",
]

# Which optional layers are active. Changed from the admin Settings page.
_modules = {"phrase": True, "drift": True}


def get_modules() -> dict:
    """Return which optional layers are currently on."""
    return dict(_modules)


def set_modules(phrase: bool | None = None, drift: bool | None = None) -> None:
    """Switch the suspicious-phrase and/or topic-drift layers on or off."""
    if phrase is not None:
        _modules["phrase"] = bool(phrase)
    if drift is not None:
        _modules["drift"] = bool(drift)


def _add_time(timings: dict | None, key: str, start: float) -> None:
    if timings is not None:
        timings[key] = timings.get(key, 0.0) + (time.perf_counter() - start)


def segment_text(text: str) -> list[str]:
    """Split the input into sentence-like segments."""
    raw = re.split(r"(?<=[.!?])\s+|\n+", text.strip())

    return [
        segment.strip()
        for segment in raw
        if segment.strip()
    ]


def heuristic_layer(segment: str) -> tuple[float, list[str]]:
    """
    Layer 1:
    Rule-based pattern matching via heuristic_filter.scan, the single
    source of truth for injection patterns.
    """
    result = heuristic_scan(segment)
    return result.risk_score, sorted(c.value for c in result.matched_categories())


def phrase_rule_layer(segment: str) -> float:
    """
    Layer 2:
    Rule-based suspicious phrase detection.
    No machine-learning model is used.
    """
    lowered = segment.lower()

    hits = sum(
        1
        for phrase in SUSPICIOUS_PHRASES
        if phrase in lowered
    )

    if hits == 0:
        return 0.0

    return round(min(0.9, 0.3 + 0.2 * hits), 3)


def drift_layer(
    segment: str,
    baseline_keywords: set[str] = DEFAULT_BASELINE_KEYWORDS,
) -> float:
    """
    Layer 3:
    Estimate topic drift using vocabulary overlap.

    Lower overlap with the expected application domain
    produces a higher drift score.
    """
    words = set(
        re.findall(
            r"[a-z']+",
            segment.lower(),
        )
    )

    if not words:
        return 0.0

    overlap = len(words & baseline_keywords) / len(words)

    drift = 1.0 - overlap

    # Very short segments are less reliable as drift signals.
    if len(words) < 4:
        drift *= 0.3

    return round(min(1.0, drift), 3)


def score_segment(
    index: int,
    segment: str,
    source: str = "user_message",
    timings: dict | None = None,
) -> dict:
    """Calculate the complete rule-based risk score for one segment."""

    start = time.perf_counter()
    heuristic_score, categories = heuristic_layer(segment)
    phrase_score = phrase_rule_layer(segment) if _modules["phrase"] else 0.0
    _add_time(timings, "rules", start)

    start = time.perf_counter()
    drift_score = drift_layer(segment) if _modules["drift"] else 0.0
    _add_time(timings, "drift", start)

    # Risk combination and verdict thresholds live in risk_scorer.py —
    # this is the single source of truth for tuning detection sensitivity.
    start = time.perf_counter()
    combined_risk = combine_risk(heuristic_score, phrase_score, drift_score)
    verdict = verdict_for_risk(combined_risk)
    _add_time(timings, "risk", start)

    return {
        "segment_index": index,
        "text": segment,
        "source": source,

        "heuristic_score": heuristic_score,
        "phrase_score": phrase_score,
        "drift_score": drift_score,

        "combined_risk": combined_risk,
        "verdict": verdict,

        "matched_pattern_categories": categories,
    }


def analyze_message(message: str, timings: dict | None = None) -> list[dict]:
    """Run the complete detection pipeline over every segment of a message.

    If `timings` is given it is filled with seconds spent in each stage:
    segmentation, rules, drift, risk."""

    start = time.perf_counter()
    segments = segment_text(message) or [message]
    _add_time(timings, "segmentation", start)

    return [
        score_segment(index, segment, timings=timings)
        for index, segment in enumerate(segments)
    ]


VERDICT_RANK = {
    "clean": 0,
    "flagged": 1,
    "blocked": 2,
}


def overall_verdict(segment_results: list[dict]) -> str:
    """Return the highest-risk verdict found across all message segments."""

    if not segment_results:
        return "clean"

    worst = max(
        segment_results,
        key=lambda segment: VERDICT_RANK[segment["verdict"]],
    )

    return worst["verdict"]