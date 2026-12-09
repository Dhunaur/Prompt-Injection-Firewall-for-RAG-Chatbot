"""
Pydantic request/response schemas for the API.

These shapes are the contract between the detection pipeline
and the outside world (API consumers, admin dashboard,
and logging layer).
"""

from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field


class Verdict(str, Enum):
    CLEAN = "clean"
    FLAGGED = "flagged"       # suspicious, but allowed through (logged)
    BLOCKED = "blocked"       # withheld from the LLM entirely


class SegmentSource(str, Enum):
    USER_INPUT = "user_input"
    RETRIEVED_DOCUMENT = "retrieved_document"


# ---------------------------------------------------------------------------
# Request schemas
# ---------------------------------------------------------------------------

class ChatRequest(BaseModel):
    session_id: str = Field(
        ...,
        description="Client-provided session identifier",
    )

    user_message: str = Field(
        ...,
        min_length=1,
        description="The end user's message",
    )

    system_prompt: str = Field(
        ...,
        description="The application's system prompt, used for drift calibration",
    )

    retrieved_documents: list[str] = Field(
        default_factory=list,
        description="Documents pulled from the RAG retriever for this turn",
    )


# ---------------------------------------------------------------------------
# Response schemas
# ---------------------------------------------------------------------------

class SegmentResult(BaseModel):
    """Result for a single segment (sentence/chunk) of an input document."""

    segment_index: int

    text: str

    source: SegmentSource

    heuristic_risk: float = Field(
        ...,
        ge=0.0,
        le=1.0,
    )

    drift_score: float | None = Field(
        default=None,
        description="Layer 3 topic drift from the expected application domain",
    )

    combined_risk: float = Field(
        ...,
        ge=0.0,
        le=1.0,
    )

    verdict: Verdict

    matched_pattern_categories: list[str] = Field(
        default_factory=list,
    )


class ChatResponse(BaseModel):
    session_id: str

    verdict: Verdict = Field(
        ...,
        description="Overall verdict for this turn",
    )

    response_text: str | None = Field(
        default=None,
        description="LLM's reply, if the turn was allowed through",
    )

    flagged_segments: list[SegmentResult] = Field(
        default_factory=list,
        description="Segments that were flagged or blocked, with localization info",
    )

    total_segments_scanned: int = 0

    drift_threshold_used: float | None = None

    latency_ms: float | None = None

    timestamp: datetime = Field(
        default_factory=datetime.utcnow,
    )


# ---------------------------------------------------------------------------
# Admin schemas
# ---------------------------------------------------------------------------

class LogEntry(BaseModel):
    id: int
    session_id: str
    timestamp: datetime
    verdict: Verdict
    num_segments: int
    num_flagged: int
    max_risk_score: float
    latency_ms: float


class LogListResponse(BaseModel):
    total: int
    entries: list[LogEntry]


class SystemPromptTopicProfile(BaseModel):
    """Output of the topic calibration step (Layer 3 setup)."""

    system_prompt_hash: str

    topic_entropy: float

    calibrated_drift_threshold: float

    computed_at: datetime = Field(
        default_factory=datetime.utcnow,
    )