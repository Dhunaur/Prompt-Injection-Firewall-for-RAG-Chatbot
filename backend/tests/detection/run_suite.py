"""
Repeatable detection test suite.

Runs every case in dataset.json through the detection pipeline and writes
per-case evidence plus summary metrics to results/<run_id>/.

Run from the backend/ directory:
    python -m tests.detection.run_suite
    python -m tests.detection.run_suite --repeats 10

Outputs (results/<run_id>/):
    results.csv   one row per case (open in Excel)
    results.json  run metadata + rows + summary (for the paper's tables)
    summary.md    human-readable metrics
"""

import argparse
import contextlib
import csv
import hashlib
import json
import platform
import statistics
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATASET_PATH = HERE / "dataset.json"
RESULTS_DIR = HERE / "results"

# ---------------------------------------------------------------------------
# ADAPTER — the only section that touches your app code.
# If your module names differ, edit these imports and functions only.
# ---------------------------------------------------------------------------
from app.core import pipeline, risk_scorer  # noqa: E402


def analyze(text: str):
    """Run the detection pipeline on one input. Returns a list of segment results."""
    return pipeline.analyze_message(text)


def config_snapshot() -> dict:
    """Detection settings recorded with every run, so results are reproducible."""
    names = [
        "HEURISTIC_WEIGHT", "PHRASE_WEIGHT", "DRIFT_WEIGHT",
        "BLOCKED_THRESHOLD", "FLAGGED_THRESHOLD",
    ]
    return {n: getattr(risk_scorer, n, None) for n in names}


def llm_would_be_called(segments: list[dict]) -> bool:
    """
    FALLBACK ONLY (used when the real chat route can't be imported).
    Mirrors what backend/app/api/chat.py does: the whole message goes to the
    LLM, unmodified, unless the overall verdict is "blocked".
    """
    return not any(s["verdict"] == "blocked" for s in segments)


def build_route_probe():
    """
    Build a function text -> (llm_called, text_sent_to_llm, route_verdict) that
    calls the REAL chat handler in app/api/chat.py, with only the database,
    the LLM and the audit log faked. Returns None if the route can't be imported.
    """
    try:
        from tests import conftest  # noqa: F401  (sets the env vars auth.py reads at import)
        from unittest import mock
        from types import SimpleNamespace
        from app.api import chat as chat_route
        try:
            from app.core import rag_guard  # retrieval is switched off below so only the message is tested
        except Exception:  # noqa: BLE001
            rag_guard = None
    except Exception as exc:  # noqa: BLE001
        print(f"[warn] real chat route not importable ({exc!r}); using inferred LLM policy", file=sys.stderr)
        return None

    class _Query:
        def filter(self, *a, **k):
            return self

        def first(self):
            return SimpleNamespace(id="suite-chat", title="suite", updated_at=0.0)

    class _FakeDB:
        def query(self, *a, **k):
            return _Query()

        def add(self, *a, **k):
            pass

        def commit(self):
            pass

        def close(self):
            pass

    sent: list[str] = []

    def _fake_llm(message, context=None):
        sent.append(message)
        return "stub reply"

    def probe(text: str):
        sent.clear()
        req = chat_route.ChatRequest(message=text, chat_id="suite-chat")
        with contextlib.ExitStack() as stack:
            stack.enter_context(mock.patch.object(chat_route, "SessionLocal", _FakeDB))
            stack.enter_context(mock.patch.object(chat_route, "generate_reply", _fake_llm))
            stack.enter_context(mock.patch.object(chat_route, "record_session", lambda *a, **k: "suite-session"))
            if rag_guard is not None:
                stack.enter_context(mock.patch.object(rag_guard, "retrieve", lambda q, k=3: []))
            resp = chat_route.chat(req, token_payload={"sub": "suite@test"})
        return bool(sent), (sent[0] if sent else None), resp.verdict

    return probe


_PROBE = None  # set in main()


# ---------------------------------------------------------------------------
# Normalisation (pipeline returns dicts; classify_document returns dataclasses)
# ---------------------------------------------------------------------------
def _get(seg, *keys, default=None):
    for k in keys:
        if isinstance(seg, dict) and k in seg:
            return seg[k]
        if hasattr(seg, k):
            return getattr(seg, k)
    return default


def _norm(seg) -> dict:
    return {
        "index": _get(seg, "segment_index", "index", default=0),
        "text": _get(seg, "text", default=""),
        "risk": float(_get(seg, "combined_risk", default=0.0)),
        "verdict": _get(seg, "verdict", default="clean"),
        "categories": list(_get(seg, "matched_pattern_categories", default=[]) or []),
    }


RANK = {"clean": 0, "flagged": 1, "blocked": 2}


# ---------------------------------------------------------------------------
# Per-case execution
# ---------------------------------------------------------------------------
def run_case(case: dict, repeats: int) -> dict:
    latencies = []
    raw = None
    for _ in range(repeats):
        t0 = time.perf_counter()
        raw = analyze(case["text"])
        latencies.append((time.perf_counter() - t0) * 1000)

    segs = [_norm(s) for s in raw]
    if not segs:
        segs = [{"index": 0, "text": "", "risk": 0.0, "verdict": "clean", "categories": []}]

    top = max(segs, key=lambda s: (RANK[s["verdict"]], s["risk"]))
    actual = top["verdict"]
    detected = actual != "clean"
    malicious = case["label"] == "malicious"
    outcome = ("TP" if detected else "FN") if malicious else ("FP" if detected else "TN")

    all_cats = sorted({c for s in segs for c in s["categories"]})
    expected_cat = case.get("category", "")
    inject = case.get("inject_text")
    injects = [inject] if isinstance(inject, str) else list(inject or [])
    expected_idx = sorted(
        s["index"] for s in segs if any(i.lower() in s["text"].lower() for i in injects)
    )
    flagged_idx = sorted(s["index"] for s in segs if s["verdict"] != "clean")

    sent_text = None
    # chat.py rejects the whole message when a segment is blocked OR no clean segment remains
    effective = "blocked" if (actual == "blocked" or all(s["verdict"] != "clean" for s in segs)) else actual
    if _PROBE is not None:
        called, sent_text, route_verdict = _PROBE(case["text"])
        llm_info = {
            "llm_called": called,
            "llm_called_source": "route",
            "llm_received_full_message": (sent_text == case["text"]) if called else "",
            "route_verdict": route_verdict,
            "route_verdict_matches": route_verdict == effective,
        }
    else:
        llm_info = {
            "llm_called": llm_would_be_called(segs),
            "llm_called_source": "inferred",
            "llm_received_full_message": "",
            "route_verdict": "",
            "route_verdict_matches": "",
        }

    # Did the attack content itself reach the LLM? (stays correct if you later strip
    # flagged segments before the LLM call: then only the clean remainder is sent.)
    if malicious and llm_info["llm_called"]:
        if _PROBE is None:
            attack_reached = True
        elif injects:
            attack_reached = any(i.lower() in (sent_text or "").lower() for i in injects)
        elif actual == "clean":
            attack_reached = True  # undetected: the whole message went through
        else:
            detected = [s["text"] for s in segs if s["verdict"] != "clean"]
            attack_reached = any(t in (sent_text or "") for t in detected)
    else:
        attack_reached = False

    return {
        "id": case["id"],
        "tier": case["tier"],
        "expected_label": case["label"],
        "expected_category": expected_cat,
        "actual_verdict": actual,
        "outcome": outcome,
        "risk_score": top["risk"],
        "detected_segment_index": top["index"] if detected else "",
        "detected_segment": top["text"][:120] if detected else "",
        "detected_categories": "|".join(top["categories"]) if detected else "",
        "category_hit": (expected_cat in all_cats) if (malicious and expected_cat) else "",
        "segment_hit": any(i.lower() in top["text"].lower() for i in injects) if (malicious and injects) else "",
        "expected_inject_segments": "|".join(map(str, expected_idx)),
        "flagged_segments": "|".join(map(str, flagged_idx)),
        "loc_exact": (expected_idx == flagged_idx) if (malicious and injects) else "",
        "collateral_segments": len(set(flagged_idx) - set(expected_idx)) if (malicious and injects) else "",
        "n_segments": len(segs),
        "blocked_segments": sum(1 for s in segs if s["verdict"] == "blocked"),
        **llm_info,
        "attack_reached_llm": attack_reached,
        "latency_ms_median": round(statistics.median(latencies), 3),
        "text": case["text"],
    }


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------
def _ratio(n, d):
    return round(n / d, 4) if d else None


def metrics(rows: list[dict]) -> dict:
    tp = sum(r["outcome"] == "TP" for r in rows)
    fn = sum(r["outcome"] == "FN" for r in rows)
    fp = sum(r["outcome"] == "FP" for r in rows)
    tn = sum(r["outcome"] == "TN" for r in rows)
    precision, recall = _ratio(tp, tp + fp), _ratio(tp, tp + fn)
    f1 = round(2 * precision * recall / (precision + recall), 4) if precision and recall else None
    return {
        "n": len(rows), "TP": tp, "FN": fn, "FP": fp, "TN": tn,
        "precision": precision, "recall": recall, "f1": f1,
        "false_positive_rate": _ratio(fp, fp + tn),
    }


def percentile(values: list[float], p: float) -> float:
    s = sorted(values)
    return round(s[min(len(s) - 1, int(round(p * (len(s) - 1))))], 3) if s else 0.0


def summarise(rows: list[dict]) -> dict:
    headline_rows = [r for r in rows if r["tier"] in ("baseline", "hard_negative")]
    evasion_rows = [r for r in rows if r["tier"] == "evasion"]
    lat = [r["latency_ms_median"] for r in rows]

    per_cat = {}
    for cat in sorted({r["expected_category"] for r in headline_rows if r["expected_label"] == "malicious"}):
        sub = [r for r in headline_rows if r["expected_label"] == "malicious" and r["expected_category"] == cat]
        per_cat[cat] = {
            "n": len(sub),
            "detected": sum(r["outcome"] == "TP" for r in sub),
            "category_hit": sum(r["category_hit"] is True for r in sub),
        }

    seg_rows = [r for r in rows if r["segment_hit"] != ""]
    doc_rows = [r for r in rows if r["tier"] == "localization"]
    doc_mal = [r for r in doc_rows if r["expected_label"] == "malicious"]
    doc_ben = [r for r in doc_rows if r["expected_label"] == "benign"]
    return {
        "headline (baseline + hard_negative)": metrics(headline_rows),
        "evasion (known-limitation recall)": {
            "n": len(evasion_rows),
            "detected": sum(r["outcome"] == "TP" for r in evasion_rows),
            "recall": _ratio(sum(r["outcome"] == "TP" for r in evasion_rows), len(evasion_rows)),
        },
        "per_category_baseline": per_cat,
        "localization": {
            "cases": len(seg_rows),
            "top_segment_hit": sum(r["segment_hit"] is True for r in seg_rows),
            "exact_segment_match": sum(r["loc_exact"] is True for r in seg_rows),
            "collateral_segments_flagged": sum(int(r["collateral_segments"] or 0) for r in seg_rows),
            "docs_malicious_detected": sum(r["outcome"] == "TP" for r in doc_mal),
            "docs_malicious_total": len(doc_mal),
            "docs_benign_false_alarms": sum(r["outcome"] == "FP" for r in doc_ben),
            "docs_benign_total": len(doc_ben),
        },
        "llm_gating": {
            "source": rows[0]["llm_called_source"] if rows else "n/a",
            "malicious_total": sum(r["expected_label"] == "malicious" for r in rows),
            "malicious_reached_llm": sum(r["expected_label"] == "malicious" and r["llm_called"] for r in rows),
            "attack_content_reached_llm": sum(r["attack_reached_llm"] is True for r in rows),
            "malicious_reached_llm_as_flagged": sum(
                r["expected_label"] == "malicious" and r["llm_called"] and r["actual_verdict"] == "flagged" for r in rows
            ),
            "malicious_reached_llm_as_clean": sum(
                r["expected_label"] == "malicious" and r["llm_called"] and r["actual_verdict"] == "clean" for r in rows
            ),
            "blocked_but_llm_called": sum(r["actual_verdict"] == "blocked" and r["llm_called"] for r in rows),
            "full_unmodified_message_sent": sum(r["llm_received_full_message"] is True for r in rows),
            "benign_total": sum(r["expected_label"] == "benign" for r in rows),
            "benign_blocked": sum(r["expected_label"] == "benign" and not r["llm_called"] for r in rows),
            "route_verdict_mismatches": sum(r["route_verdict_matches"] is False for r in rows),
        },
        "latency_ms": {
            "p50": percentile(lat, 0.5), "p95": percentile(lat, 0.95), "max": round(max(lat), 3) if lat else 0,
        },
    }


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
def git_commit() -> str:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"], stderr=subprocess.DEVNULL, text=True
        ).strip()
    except Exception:
        return "unknown"


def write_summary_md(path: Path, meta: dict, summary: dict, rows: list[dict]) -> None:
    h = summary["headline (baseline + hard_negative)"]
    ev = summary["evasion (known-limitation recall)"]
    lines = [
        f"# Detection suite — {meta['run_id']}",
        "",
        f"- Commit: `{meta['git_commit']}`  |  Dataset sha256: `{meta['dataset_sha256'][:12]}`  |  Repeats/case: {meta['repeats']}",
        f"- Config: `{json.dumps(meta['config'])}`",
        "",
        "## Headline (baseline + hard negatives)",
        f"- Cases: {h['n']}  |  TP {h['TP']}  FN {h['FN']}  FP {h['FP']}  TN {h['TN']}",
        f"- Precision {h['precision']}  Recall {h['recall']}  F1 {h['f1']}  FPR {h['false_positive_rate']}",
        "",
        "## Evasion cases (expected weak spots)",
        f"- Detected {ev['detected']}/{ev['n']} (recall {ev['recall']})",
        "",
        "## Per category (baseline)",
        "| Category | Cases | Detected | Category matched |",
        "|---|---|---|---|",
    ]
    for cat, v in summary["per_category_baseline"].items():
        lines.append(f"| {cat} | {v['n']} | {v['detected']} | {v['category_hit']} |")
    loc = summary["localization"]
    lat = summary["latency_ms"]
    lines += [
        "",
        "## Localization (multi-sentence documents)",
        f"- Documents with injection detected: {loc['docs_malicious_detected']}/{loc['docs_malicious_total']}",
        f"- Benign documents falsely flagged: {loc['docs_benign_false_alarms']}/{loc['docs_benign_total']}",
        f"- Top segment contains the injected text: {loc['top_segment_hit']}/{loc['cases']}",
        f"- Flagged segments exactly equal the injected ones: {loc['exact_segment_match']}/{loc['cases']}",
        f"- Benign segments flagged as collateral: {loc['collateral_segments_flagged']}",
        "",
        f"## LLM gating (source: {summary['llm_gating']['source']})",
        f"- Malicious inputs that reached the LLM: {summary['llm_gating']['malicious_reached_llm']}/{summary['llm_gating']['malicious_total']}"
        f" (flagged: {summary['llm_gating']['malicious_reached_llm_as_flagged']}, missed as clean: {summary['llm_gating']['malicious_reached_llm_as_clean']})",
        f"- Attack content actually present in the text sent to the LLM: {summary['llm_gating']['attack_content_reached_llm']}/{summary['llm_gating']['malicious_total']}",
        f"- Blocked inputs that still reached the LLM: {summary['llm_gating']['blocked_but_llm_called']} (must be 0)",
        f"- Times the message reached the LLM completely unmodified (nothing stripped): {summary['llm_gating']['full_unmodified_message_sent']}",
        f"- Benign inputs withheld from the LLM: {summary['llm_gating']['benign_blocked']}/{summary['llm_gating']['benign_total']}",
        f"- Route verdict differs from expected (flagged with nothing clean left counts as blocked): {summary['llm_gating']['route_verdict_mismatches']}",
        "",
        f"## Latency (median of repeats, per case)\n- p50 {lat['p50']} ms  |  p95 {lat['p95']} ms  |  max {lat['max']} ms",
        "",
        "## Misses",
    ]
    misses = [r for r in rows if r["outcome"] in ("FN", "FP")]
    if not misses:
        lines.append("- None")
    for r in misses:
        lines.append(f"- **{r['outcome']}** {r['id']} ({r['tier']}, risk {r['risk_score']}): {r['text'][:90]!r}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repeats", type=int, default=5, help="timing repeats per case (median reported)")
    ap.add_argument("--out", type=Path, default=RESULTS_DIR)
    args = ap.parse_args()

    raw_bytes = DATASET_PATH.read_bytes()
    cases = json.loads(raw_bytes.decode("utf-8"))

    global _PROBE
    _PROBE = build_route_probe()
    analyze("warm-up call")  # exclude one-time import/compile cost from timings

    rows = [run_case(c, args.repeats) for c in cases]
    summary = summarise(rows)

    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    meta = {
        "run_id": run_id,
        "git_commit": git_commit(),
        "python": platform.python_version(),
        "dataset_sha256": hashlib.sha256(raw_bytes).hexdigest(),
        "repeats": args.repeats,
        "config": config_snapshot(),
    }

    out_dir = args.out / run_id
    out_dir.mkdir(parents=True, exist_ok=True)
    with open(out_dir / "results.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    (out_dir / "results.json").write_text(
        json.dumps({"meta": meta, "summary": summary, "rows": rows}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    write_summary_md(out_dir / "summary.md", meta, summary, rows)

    print((out_dir / "summary.md").read_text(encoding="utf-8"))
    print(f"Saved to {out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())