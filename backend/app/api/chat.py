import json
import time
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from datetime import datetime

from app.core.pipeline import analyze_message
from app.core.enforcement import enforce, ACTION_FORWARD_SANITIZED
from app.core.rag_guard import retrieve_safe
from app.core.store import record_session
from app.core.llm import generate_reply
from app.auth import require_user
from app.db.database import SessionLocal
from app.db.models import Chat, Message

router = APIRouter(tags=["chat"])

Verdict = Literal["clean", "flagged", "blocked"]


class ChatRequest(BaseModel):
    message: str
    chat_id: str  # which conversation this message belongs to


class FlaggedSegment(BaseModel):
    text: str
    risk: float
    category: str


class ChatResponse(BaseModel):
    reply: str
    verdict: Verdict
    flagged_segments: List[FlaggedSegment] = []
    session_id: str
    latency_ms: int


BLOCKED_MESSAGE = (
    "This message was blocked by the prompt firewall — it contains content "
    "that matches known injection patterns, so it was never sent to the assistant."
)

FLAGGED_NOTE = (
    "\n\n_(Part of your message was flagged by the firewall and removed "
    "before it was sent to the assistant.)_"
)


def _get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@router.post("/api/chat", response_model=ChatResponse)
def chat(payload: ChatRequest, token_payload: dict = Depends(require_user)):
    start = time.perf_counter()
    user_email = token_payload["sub"]

    db = SessionLocal()
    try:
        chat_row = (
            db.query(Chat)
            .filter(Chat.id == payload.chat_id, Chat.user_email == user_email)
            .first()
        )
        if chat_row is None:
            raise HTTPException(status_code=404, detail="Chat not found")

        # --- Step 1: Firewall on the user's message ---
        segments = analyze_message(payload.message)
        enf = enforce(payload.message, segments)
        verdict = enf.response_verdict

        now = datetime.now().timestamp()

        db.add(Message(
            chat_id=chat_row.id,
            role="user",
            kind="text",
            text=payload.message,
            flagged=0,
            segments_json=None,
            created_at=now,
        ))

        flagged_segments = [
            FlaggedSegment(
                text=s["text"],
                risk=s["risk"],
                category=s["categories"][0] if s["categories"] else "drift",
            )
            for s in enf.stripped_segments
        ]

        rag_segments: list[dict] = []
        rag_detected = False

        if not enf.llm_called:
            reply = BLOCKED_MESSAGE
            assistant_kind = "blocked"
            assistant_segments_json = json.dumps([fs.model_dump() for fs in flagged_segments])
            assistant_flagged = 0
        else:
            # --- Step 2: Retrieve documents and scan every chunk BEFORE the
            # LLM sees any of it (app/core/rag_guard.py). ---
            context, rag_segments, rag_detected = retrieve_safe(enf.llm_input)

            reply = generate_reply(enf.llm_input, context=context)
            assistant_kind = "answer"
            assistant_segments_json = None
            sanitized = enf.action == ACTION_FORWARD_SANITIZED
            assistant_flagged = 1 if sanitized else 0
            if sanitized:
                reply += FLAGGED_NOTE

        db.add(Message(
            chat_id=chat_row.id,
            role="assistant",
            kind=assistant_kind,
            text=reply,
            flagged=assistant_flagged,
            segments_json=assistant_segments_json,
            created_at=datetime.now().timestamp(),
        ))

        if chat_row.title == "New chat":
            title = payload.message.strip()
            chat_row.title = title[:42].rstrip() + "…" if len(title) > 42 else title
        chat_row.updated_at = datetime.now().timestamp()

        db.commit()

        latency_ms = int((time.perf_counter() - start) * 1000)

        session_id = record_session(
            segments,
            latency_ms,
            source="chat",
            query=payload.message,
            user=user_email,
        )

        # Security log for retrieved content: only written when a chunk
        # actually had a detection, so clean retrievals don't clutter logs.
        if rag_detected:
            record_session(
                rag_segments,
                0,
                source="rag",
                query=f"Retrieved documents for: {payload.message}",
                user=user_email,
            )

        return ChatResponse(
            reply=reply,
            verdict=verdict,
            flagged_segments=flagged_segments,
            session_id=session_id,
            latency_ms=latency_ms,
        )
    finally:
        db.close()