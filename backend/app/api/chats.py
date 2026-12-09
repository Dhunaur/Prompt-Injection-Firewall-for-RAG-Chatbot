"""
GET    /api/chats                 — list the current user's chats
POST   /api/chats                 — create a new, empty chat
GET    /api/chats/{chat_id}       — get one chat with its full message history
PATCH  /api/chats/{chat_id}       — rename a chat
DELETE /api/chats/{chat_id}       — delete a chat and its messages

Every route derives the owner from the verified JWT (require_user), not a
client-supplied field, and every lookup is scoped to that owner — a user
can never read, rename or delete another user's chat, even by guessing an id.
"""

import json
import uuid
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.auth import require_user
from app.db.database import SessionLocal
from app.db.models import Chat, Message

router = APIRouter(prefix="/api/chats", tags=["chats"])


def _get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class ChatSummary(BaseModel):
    id: str
    title: str
    createdAt: float
    updatedAt: float


class MessageOut(BaseModel):
    role: str
    kind: str
    text: str
    flagged: bool
    segments: Optional[list] = None
    createdAt: float


class ChatDetail(BaseModel):
    id: str
    title: str
    createdAt: float
    updatedAt: float
    messages: List[MessageOut]


class CreateChatRequest(BaseModel):
    title: Optional[str] = None


class RenameChatRequest(BaseModel):
    title: str


def _owned_chat_or_404(db, chat_id: str, user_email: str) -> Chat:
    chat = db.query(Chat).filter(Chat.id == chat_id, Chat.user_email == user_email).first()
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    return chat


def _message_to_out(m: Message) -> MessageOut:
    return MessageOut(
        role=m.role,
        kind=m.kind,
        text=m.text,
        flagged=bool(m.flagged),
        segments=json.loads(m.segments_json) if m.segments_json else None,
        createdAt=m.created_at,
    )


@router.get("", response_model=List[ChatSummary])
def list_chats(token_payload: dict = Depends(require_user)):
    db = SessionLocal()
    try:
        user_email = token_payload["sub"]
        rows = (
            db.query(Chat)
            .filter(Chat.user_email == user_email)
            .order_by(Chat.updated_at.desc())
            .all()
        )
        return [
            ChatSummary(id=c.id, title=c.title, createdAt=c.created_at, updatedAt=c.updated_at)
            for c in rows
        ]
    finally:
        db.close()


@router.post("", response_model=ChatSummary)
def create_chat(payload: CreateChatRequest, token_payload: dict = Depends(require_user)):
    db = SessionLocal()
    try:
        user_email = token_payload["sub"]
        now = datetime.now().timestamp()
        chat = Chat(
            id=f"chat_{uuid.uuid4().hex[:8]}",
            user_email=user_email,
            title=(payload.title or "New chat").strip() or "New chat",
            created_at=now,
            updated_at=now,
        )
        db.add(chat)
        db.commit()
        return ChatSummary(id=chat.id, title=chat.title, createdAt=chat.created_at, updatedAt=chat.updated_at)
    finally:
        db.close()


@router.get("/{chat_id}", response_model=ChatDetail)
def get_chat(chat_id: str, token_payload: dict = Depends(require_user)):
    db = SessionLocal()
    try:
        chat = _owned_chat_or_404(db, chat_id, token_payload["sub"])
        return ChatDetail(
            id=chat.id,
            title=chat.title,
            createdAt=chat.created_at,
            updatedAt=chat.updated_at,
            messages=[_message_to_out(m) for m in chat.messages],
        )
    finally:
        db.close()


@router.patch("/{chat_id}", response_model=ChatSummary)
def rename_chat(chat_id: str, payload: RenameChatRequest, token_payload: dict = Depends(require_user)):
    db = SessionLocal()
    try:
        chat = _owned_chat_or_404(db, chat_id, token_payload["sub"])
        new_title = payload.title.strip()
        if not new_title:
            raise HTTPException(status_code=400, detail="Title cannot be empty.")
        chat.title = new_title
        chat.updated_at = datetime.now().timestamp()
        db.commit()
        return ChatSummary(id=chat.id, title=chat.title, createdAt=chat.created_at, updatedAt=chat.updated_at)
    finally:
        db.close()


@router.delete("/{chat_id}")
def delete_chat(chat_id: str, token_payload: dict = Depends(require_user)):
    db = SessionLocal()
    try:
        chat = _owned_chat_or_404(db, chat_id, token_payload["sub"])
        db.delete(chat)
        db.commit()
        return {"status": "ok"}
    finally:
        db.close()