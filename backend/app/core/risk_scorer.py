"""
Risk Scorer

Combines signals from the heuristic pattern layer, the suspicious-phrase
layer, and the topic-drift layer into a single combined risk score per
segment, and maps that score onto a CLEAN / FLAGGED / BLOCKED verdict.

This is the one place that owns signal weighting and verdict thresholds,
so tuning detection sensitivity means editing this file only — pipeline.py
just calls into it. No machine-learning model is used; this is pure
rule-based scoring.

The two verdict thresholds can be changed at runtime from the admin
Settings page (see app/core/settings_store.py). BLOCKED_THRESHOLD and
FLAGGED_THRESHOLD below are the DEFAULTS; the live values are held in
_thresholds. Nothing here touches the database, so tests and the offline
detection suite always start from the defaults.
"""

# Signal weights. heuristic_score (direct regex match against known
# injection pattern categories) is the strongest, most reliable signal,
# so it carries the most weight. phrase_score and drift_score are
# supporting signals that catch things heuristic patterns miss, but a
# confident block should not depend on them also firing — a message that
# matches multiple heuristic categories should be blockable on that
# signal alone.
HEURISTIC_WEIGHT = 0.65
PHRASE_WEIGHT = 0.15
DRIFT_WEIGHT = 0.20

# Default verdict thresholds on the combined risk score (0.0-1.0). Tune these
# once you have labeled test data from the Attack Simulation Lab —
# these are reasoned starting points, not empirically calibrated values.
BLOCKED_THRESHOLD = 0.6
FLAGGED_THRESHOLD = 0.35

# Admin override from the Settings page, or None when no override is active.
# While None, the constants above are read at call time, so code that changes
# BLOCKED_THRESHOLD / FLAGGED_THRESHOLD directly (e.g. a test using
# monkeypatch) still takes effect. Stored as one tuple so a reader never sees
# a half-updated pair.
_override: tuple[float, float] | None = None


def get_thresholds() -> tuple[float, float]:
    """Return the live (block, flag) thresholds."""
    if _override is not None:
        return _override
    return (BLOCKED_THRESHOLD, FLAGGED_THRESHOLD)


def set_thresholds(block: float, flag: float) -> None:
    """Override the thresholds. Raises ValueError (and changes nothing)
    unless 0 < flag < block <= 1."""
    global _override
    block, flag = float(block), float(flag)
    if not (0.0 < flag < block <= 1.0):
        raise ValueError("Thresholds must satisfy 0 < flag threshold < block threshold <= 1.")
    _override = (block, flag)


def reset_thresholds() -> None:
    """Drop the override and go back to the defaults above."""
    global _override
    _override = None


def combine_risk(heuristic_score: float, phrase_score: float, drift_score: float) -> float:
    """Combine the three layer signals into a single 0.0-1.0 risk score."""
    return round(
        min(
            1.0,
            HEURISTIC_WEIGHT * heuristic_score
            + PHRASE_WEIGHT * phrase_score
            + DRIFT_WEIGHT * drift_score,
        ),
        3,
    )


def verdict_for_risk(combined_risk: float) -> str:
    """Map a combined risk score onto a CLEAN / FLAGGED / BLOCKED verdict."""
    block, flag = get_thresholds()
    if combined_risk >= block:
        return "blocked"
    if combined_risk >= flag:
        return "flagged"
    return "clean"