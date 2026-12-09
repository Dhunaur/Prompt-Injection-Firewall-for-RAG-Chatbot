"""
POST /api/admin/simulate

Thin endpoint wrapping the shared firewall engine (app/core/pipeline.py)
so the Attack Lab page can test payloads against real detection logic without
going through a full chat turn. This route NEVER calls the RAG/LLM pipeline —
llm_called is always false here, since its only job is to exercise
Segmentation -> Rule Detection -> Drift Analysis -> Risk Scoring -> Decision
and return the result, matching what AttackLabPage.jsx's pipeline
visualization expects.
"""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.auth import require_admin
from app.core.pipeline import analyze_message, overall_verdict
from app.core.store import record_session

router = APIRouter(prefix="/api/admin", tags=["admin"])


class SimulateRequest(BaseModel):
    message: str = Field(..., min_length=1)


class SegmentResult(BaseModel):
    segment_index: int
    text: str
    source: str
    heuristic_score: float
    phrase_score: float
    drift_score: float
    combined_risk: float
    verdict: str
    matched_pattern_categories: list[str]


class SimulateResponse(BaseModel):
    verdict: str
    llm_called: bool
    segments: list[SegmentResult]


@router.post("/simulate", response_model=SimulateResponse, dependencies=[Depends(require_admin)])
def simulate(payload: SimulateRequest) -> SimulateResponse:
    segment_results = analyze_message(payload.message)
    verdict = overall_verdict(segment_results)

    record_session(
        segment_results,
        latency_ms=0,
        source="simulation",
        query=payload.message,
        user="admin",
    )

    return SimulateResponse(
        verdict=verdict,
        llm_called=False,
        segments=segment_results,
    )