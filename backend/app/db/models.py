"""
SQLAlchemy ORM models for persistent chat/firewall session logging.

Mirrors the fields previously held in the in-memory SESSIONS /
SESSION_DETAILS lists (app/core/store.py), so the rest of the app's data
shape doesn't need to change — only where it's stored.
"""

from sqlalchemy import Column, String, Float, Integer, ForeignKey
from sqlalchemy.orm import relationship

from app.db.database import Base


class ChatSession(Base):
    """One recorded chat turn or Attack Lab simulation."""
    __tablename__ = "sessions"

    id = Column(String, primary_key=True, index=True)
    timestamp = Column(String, nullable=False)       # display string, e.g. "14:32:07"
    created_at = Column(Float, nullable=False, index=True)  # epoch seconds, for date filtering
    source = Column(String, nullable=False, default="chat")  # "chat" | "simulation"
    user = Column(String, nullable=False, default="anonymous", index=True)
    query = Column(String, nullable=False, default="")
    categories = Column(String, nullable=False, default="")  # comma-separated category keys
    verdict = Column(String, nullable=False)          # "clean" | "flagged" | "blocked"
    num_segments = Column(Integer, nullable=False, default=0)
    num_flagged = Column(Integer, nullable=False, default=0)
    max_risk = Column(Float, nullable=False, default=0.0)
    latency_ms = Column(Integer, nullable=False, default=0)
    drift_threshold = Column(Float, nullable=False, default=0.5)
    topic_entropy = Column(Float, nullable=False, default=0.0)

    segments = relationship(
        "Segment", back_populates="session", cascade="all, delete-orphan", order_by="Segment.segment_index"
    )


class Segment(Base):
    """One scored segment of a ChatSession's message."""
    __tablename__ = "segments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    session_id = Column(String, ForeignKey("sessions.id"), nullable=False, index=True)
    segment_index = Column(Integer, nullable=False)
    text = Column(String, nullable=False)
    source = Column(String, nullable=False, default="user_message")
    heuristic_score = Column(Float, nullable=False, default=0.0)
    phrase_score = Column(Float, nullable=False, default=0.0)
    drift_score = Column(Float, nullable=False, default=0.0)
    combined_risk = Column(Float, nullable=False, default=0.0)
    verdict = Column(String, nullable=False)
    matched_pattern_categories = Column(String, nullable=False, default="")  # comma-separated

    session = relationship("ChatSession", back_populates="segments")

class User(Base):
    """A registered chat user. Separate from the hardcoded admin account,
    which has no database row — admin auth stays env-var based."""
    __tablename__ = "users"

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    email = Column(String, nullable=False, unique=True, index=True)
    password_hash = Column(String, nullable=False)
    created_at = Column(Float, nullable=False)

class Chat(Base):
    """A conversation thread belonging to one user. Separate from
    ChatSession (admin audit log of firewall decisions) — this is the
    actual message history the user sees and continues."""
    __tablename__ = "chats"

    id = Column(String, primary_key=True, index=True)
    user_email = Column(String, nullable=False, index=True)
    title = Column(String, nullable=False, default="New chat")
    created_at = Column(Float, nullable=False)
    updated_at = Column(Float, nullable=False, index=True)

    messages = relationship(
        "Message", back_populates="chat", cascade="all, delete-orphan", order_by="Message.created_at"
    )


class Message(Base):
    """One message (user or assistant) within a Chat."""
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, autoincrement=True)
    chat_id = Column(String, ForeignKey("chats.id"), nullable=False, index=True)
    role = Column(String, nullable=False)              # "user" | "assistant"
    kind = Column(String, nullable=False, default="answer")  # "answer" | "blocked" | "error"
    text = Column(String, nullable=False, default="")
    flagged = Column(Integer, nullable=False, default=0)  # 0/1 — SQLite has no native bool
    segments_json = Column(String, nullable=True)       # JSON-encoded blocked-segment list, if kind="blocked"
    created_at = Column(Float, nullable=False)

    chat = relationship("Chat", back_populates="messages")

    # APPEND these two classes to the bottom of backend/app/db/models.py.
# (Column, String and Float are already imported there.) init_db() will create
# the two new tables on the next start; your existing tables and data are untouched.


class Setting(Base):
    """Key/value store for admin-editable detection settings (JSON in `value`)."""
    __tablename__ = "settings"

    key = Column(String, primary_key=True)
    value = Column(String, nullable=False)
    updated_at = Column(Float, nullable=False)


class AlertAck(Base):
    """Which derived security alerts an admin has acknowledged."""
    __tablename__ = "alert_acks"

    alert_id = Column(String, primary_key=True)
    acknowledged_at = Column(Float, nullable=False)