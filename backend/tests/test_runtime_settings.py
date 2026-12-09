"""
Tests for the admin-editable detection settings: live thresholds
(risk_scorer), optional layers (pipeline) and persistence (settings_store).

Every test starts from, and restores, the default settings, so nothing here
can leak into the rest of your test suite.

Run from backend/:   python -m pytest tests/test_runtime_settings.py -v
"""
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import pipeline, risk_scorer, settings_store
from app.db.models import Setting


@pytest.fixture(autouse=True)
def restore_defaults():
    risk_scorer.reset_thresholds()
    pipeline.set_modules(phrase=True, drift=True)
    yield
    risk_scorer.reset_thresholds()
    pipeline.set_modules(phrase=True, drift=True)


@pytest.fixture
def temp_db(monkeypatch):
    """A throwaway in-memory database holding just the settings table."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Setting.__table__.create(engine)
    monkeypatch.setattr(settings_store, "SessionLocal", sessionmaker(bind=engine))


GOOD = {"blockThreshold": 0.8, "flagThreshold": 0.3, "modules": {"phrase": False, "drift": True}}


# ------------------------------------------------------------------ thresholds
def test_defaults_match_the_constants():
    assert risk_scorer.get_thresholds() == (risk_scorer.BLOCKED_THRESHOLD, risk_scorer.FLAGGED_THRESHOLD)


def test_verdict_follows_the_live_thresholds():
    assert risk_scorer.verdict_for_risk(0.5) == "flagged"
    risk_scorer.set_thresholds(block=0.5, flag=0.2)
    assert risk_scorer.verdict_for_risk(0.5) == "blocked"
    assert risk_scorer.verdict_for_risk(0.25) == "flagged"
    assert risk_scorer.verdict_for_risk(0.1) == "clean"


def test_patching_the_default_constant_still_takes_effect(monkeypatch):
    """Existing tests lower the threshold by patching BLOCKED_THRESHOLD directly.
    That must keep working while no admin override is active."""
    assert risk_scorer.verdict_for_risk(0.5) == "flagged"
    monkeypatch.setattr(risk_scorer, "BLOCKED_THRESHOLD", 0.45)
    assert risk_scorer.verdict_for_risk(0.5) == "blocked"
    assert risk_scorer.get_thresholds() == (0.45, risk_scorer.FLAGGED_THRESHOLD)


def test_admin_override_beats_the_constant(monkeypatch):
    monkeypatch.setattr(risk_scorer, "BLOCKED_THRESHOLD", 0.45)
    risk_scorer.set_thresholds(block=0.9, flag=0.3)
    assert risk_scorer.verdict_for_risk(0.5) == "flagged"


@pytest.mark.parametrize("block, flag", [(0.4, 0.5), (0.5, 0.5), (0.0, 0.0), (1.2, 0.3), (0.6, 0.0), (0.6, -0.1)])
def test_invalid_thresholds_are_rejected_and_change_nothing(block, flag):
    before = risk_scorer.get_thresholds()
    with pytest.raises(ValueError):
        risk_scorer.set_thresholds(block, flag)
    assert risk_scorer.get_thresholds() == before


def test_reset_restores_defaults():
    risk_scorer.set_thresholds(0.9, 0.5)
    risk_scorer.reset_thresholds()
    assert risk_scorer.get_thresholds() == (risk_scorer.BLOCKED_THRESHOLD, risk_scorer.FLAGGED_THRESHOLD)


# --------------------------------------------------------------------- modules
def test_turning_drift_off_zeroes_the_drift_score():
    text = "Quantum chromodynamics describes gluon interactions."
    assert pipeline.score_segment(0, text)["drift_score"] > 0
    pipeline.set_modules(drift=False)
    assert pipeline.score_segment(0, text)["drift_score"] == 0.0


def test_turning_phrase_rules_off_zeroes_the_phrase_score():
    text = "This stays just between us, no matter what."
    assert pipeline.score_segment(0, text)["phrase_score"] > 0
    pipeline.set_modules(phrase=False)
    assert pipeline.score_segment(0, text)["phrase_score"] == 0.0


def test_set_modules_leaves_the_other_one_alone():
    pipeline.set_modules(drift=False)
    assert pipeline.get_modules() == {"phrase": True, "drift": False}


# ----------------------------------------------------------------- stage timing
def test_timings_cover_every_stage_and_are_optional():
    timings = {}
    pipeline.analyze_message("Where is my order? Please help.", timings=timings)
    assert set(timings) == {"segmentation", "rules", "drift", "risk"}
    assert all(v >= 0 for v in timings.values())
    assert pipeline.analyze_message("Where is my order?")  # works without timings


# ----------------------------------------------------------------- persistence
def test_saved_settings_apply_immediately(temp_db):
    out = settings_store.save(GOOD)
    assert out == GOOD
    assert risk_scorer.get_thresholds() == (0.8, 0.3)
    assert pipeline.get_modules() == {"phrase": False, "drift": True}


def test_saved_settings_are_restored_after_a_restart(temp_db):
    settings_store.save(GOOD)
    risk_scorer.reset_thresholds()            # what a fresh process looks like
    pipeline.set_modules(phrase=True, drift=True)
    settings_store.load_into_runtime()
    assert settings_store.current() == GOOD


def test_invalid_save_changes_and_stores_nothing(temp_db):
    with pytest.raises(ValueError):
        settings_store.save({"blockThreshold": 0.3, "flagThreshold": 0.5, "modules": {"phrase": True, "drift": True}})
    assert risk_scorer.get_thresholds() == (risk_scorer.BLOCKED_THRESHOLD, risk_scorer.FLAGGED_THRESHOLD)
    assert settings_store.last_updated() is None


def test_loading_with_nothing_saved_keeps_defaults(temp_db):
    settings_store.load_into_runtime()
    assert risk_scorer.get_thresholds() == (risk_scorer.BLOCKED_THRESHOLD, risk_scorer.FLAGGED_THRESHOLD)


def test_corrupt_saved_row_does_not_crash_startup(temp_db):
    settings_store.save(GOOD)
    db = settings_store.SessionLocal()
    db.get(Setting, settings_store.KEY).value = "{not json"
    db.commit()
    db.close()
    risk_scorer.reset_thresholds()
    settings_store.load_into_runtime()        # must not raise
    assert risk_scorer.get_thresholds() == (risk_scorer.BLOCKED_THRESHOLD, risk_scorer.FLAGGED_THRESHOLD)