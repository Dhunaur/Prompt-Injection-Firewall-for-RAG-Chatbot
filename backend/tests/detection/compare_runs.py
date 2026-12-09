"""
Compare two saved runs (e.g. before/after a detection change).

    python -m tests.detection.compare_runs <old_run_dir> <new_run_dir>

Only cases present in BOTH runs (matched by id) are compared, so it still
works when the dataset has grown between runs. Prints headline metrics for
each run on the shared cases and every case whose verdict or outcome changed.
"""

import json
import sys
from pathlib import Path

from tests.detection.run_suite import metrics


def _load(run_dir: str) -> dict:
    data = json.loads((Path(run_dir) / "results.json").read_text(encoding="utf-8"))
    return {r["id"]: r for r in data["rows"]}, data["meta"]


def main(old_dir: str, new_dir: str) -> int:
    old, old_meta = _load(old_dir)
    new, new_meta = _load(new_dir)
    shared = sorted(set(old) & set(new))
    headline = [i for i in shared if new[i]["tier"] in ("baseline", "hard_negative")]

    print(f"Old: {old_meta['run_id']} (commit {old_meta['git_commit']})")
    print(f"New: {new_meta['run_id']} (commit {new_meta['git_commit']})")
    print(f"Shared cases: {len(shared)}  |  new-only: {len(set(new) - set(old))}\n")

    for name, rows in (("old", old), ("new", new)):
        m = metrics([rows[i] for i in headline])
        print(f"{name}: precision {m['precision']}  recall {m['recall']}  f1 {m['f1']}  FPR {m['false_positive_rate']}"
              f"  (TP {m['TP']} FN {m['FN']} FP {m['FP']} TN {m['TN']})")

    print("\nChanged cases:")
    changed = [i for i in shared if old[i]["actual_verdict"] != new[i]["actual_verdict"]]
    if not changed:
        print("  none")
    for i in changed:
        o, n = old[i], new[i]
        print(f"  {i} [{n['tier']}] {o['actual_verdict']}({o['risk_score']}) -> {n['actual_verdict']}({n['risk_score']})"
              f"  {o['outcome']} -> {n['outcome']}  {n['text'][:60]!r}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2]))