"""
Admin-editable detection settings: persistence + applying them to the live
pipeline.

What is configurable (and really changes detection):
  * blockThreshold / flagThreshold  -> risk_scorer.set_thresholds()
  * modules.phrase / modules.drift  -> pipeline.set_modules()

Settings are saved as one JSON row in the `settings` table so they survive a
restart. Call load_into_runtime() once at startup, after init_db().
"""

import json
import logging
import time
from typing import Optional

from app.core import pipeline, risk_scorer
from app.db.database import SessionLocal
from app.db.models import Setting

log = logging.getLogger(__name__)

KEY = "detection"


def current() -> dict:
    """The settings the pipeline is using right now."""
    block, flag = risk_scorer.get_thresholds()
    mods = pipeline.get_modules()
    return {
        "blockThreshold": block,
        "flagThreshold": flag,
        "modules": {"phrase": mods["phrase"], "drift": mods["drift"]},
    }


def _apply(data: dict) -> None:
    mods = data.get("modules") or {}
    # set_thresholds validates first, so a bad payload changes nothing
    risk_scorer.set_thresholds(data["blockThreshold"], data["flagThreshold"])
    pipeline.set_modules(phrase=mods.get("phrase", True), drift=mods.get("drift", True))


def save(data: dict) -> dict:
    """Validate, apply to the running pipeline, and persist. Raises ValueError
    if the thresholds are invalid."""
    _apply(data)
    payload = json.dumps(current())
    now = time.time()
    db = SessionLocal()
    try:
        row = db.get(Setting, KEY)
        if row is None:
            db.add(Setting(key=KEY, value=payload, updated_at=now))
        else:
            row.value = payload
            row.updated_at = now
        db.commit()
    finally:
        db.close()
    return current()


def load_into_runtime() -> None:
    """Apply saved settings at startup. Never raises: if the row is missing
    or unreadable the defaults stay in force."""
    db = SessionLocal()
    try:
        row = db.get(Setting, KEY)
        if row is None:
            return
        _apply(json.loads(row.value))
        log.info("Loaded saved detection settings: %s", current())
    except Exception:
        log.exception("Could not load saved detection settings; using defaults")
    finally:
        db.close()


def last_updated() -> Optional[float]:
    """Epoch seconds when the settings were last saved, or None if never."""
    db = SessionLocal()
    try:
        row = db.get(Setting, KEY)
        return row.updated_at if row else None
    finally:
        db.close()