"""
Password reset for registered users (not the admin, whose password lives in .env).

Flow
  1. POST /api/auth/forgot-password        {email}  -> always the same reply; emails a link if the account exists
  2. POST /api/auth/reset-password/check   {token}  -> {valid: bool}, lets the page show "link expired" early
  3. POST /api/auth/reset-password         {token, new_password, confirm_password}

How the link works (no new database table)
  The link carries a signed token that expires after 30 minutes and holds a fingerprint of the
  user's CURRENT password hash. Changing the password changes the hash, so the same link (and any
  other outstanding link) stops working: links are single-use. The token has no `role` claim and a
  different `purpose`, so it can never be used as a login token.

Anti-abuse
  * forgot-password never reveals whether an email is registered (same reply, same status).
  * Requests are limited per email and per IP (in memory; resets when the server restarts).
"""

import hashlib
import hmac
import os
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr

from app.auth import ALGORITHM, SECRET_KEY, _get_db
from app.core.mailer import send_password_reset_email
from app.core.security import hash_password, verify_password
from app.db.models import User

router = APIRouter(tags=["auth"])

RESET_TOKEN_MINUTES = 30
PURPOSE = "password_reset"
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_BYTES = 72  # bcrypt ignores or rejects anything longer

RATE_WINDOW_SECONDS = 15 * 60
RATE_MAX_PER_EMAIL = 5
RATE_MAX_PER_IP = 20

GENERIC_REPLY = {
    "status": "ok",
    "message": "If an account exists for that email, a password reset link has been sent. It expires in 30 minutes.",
}
INVALID_LINK = "This reset link is invalid or has expired. Please request a new one."

_hits: dict = defaultdict(deque)


def reset_rate_limits() -> None:
    """Clear the in-memory limiter (used by tests)."""
    _hits.clear()


def _allow(key: str, limit: int) -> bool:
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > RATE_WINDOW_SECONDS:
        q.popleft()
    if len(q) >= limit:
        return False
    q.append(now)
    return True


def _fingerprint(user: User) -> str:
    return hashlib.sha256((user.password_hash or "").encode()).hexdigest()[:16]


def _make_reset_token(user: User, minutes: int = RESET_TOKEN_MINUTES) -> str:
    now = datetime.utcnow()
    claims = {
        "sub": user.email,
        "purpose": PURPOSE,
        "pwd": _fingerprint(user),
        "iat": now,
        "exp": now + timedelta(minutes=minutes),
    }
    return jwt.encode(claims, SECRET_KEY, algorithm=ALGORITHM)


def _user_from_token(token: str, db) -> User:
    """Return the user a valid, unused reset token belongs to, or raise the generic 400."""
    try:
        claims = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=400, detail=INVALID_LINK)
    if claims.get("purpose") != PURPOSE:
        raise HTTPException(status_code=400, detail=INVALID_LINK)
    user = db.query(User).filter(User.email == claims.get("sub")).first()
    if user is None or not hmac.compare_digest(str(claims.get("pwd", "")), _fingerprint(user)):
        raise HTTPException(status_code=400, detail=INVALID_LINK)
    return user


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class TokenRequest(BaseModel):
    token: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str
    confirm_password: str


@router.post("/api/auth/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    background: BackgroundTasks,
    db=Depends(_get_db),
):
    ip = request.client.host if request.client else "unknown"
    if not (_allow(f"email:{payload.email.lower()}", RATE_MAX_PER_EMAIL) and _allow(f"ip:{ip}", RATE_MAX_PER_IP)):
        return GENERIC_REPLY  # over the limit: same reply, nothing sent

    user = db.query(User).filter(User.email == payload.email).first()
    if user:
        frontend = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
        link = f"{frontend}/reset-password?token={_make_reset_token(user)}"
        background.add_task(send_password_reset_email, user.email, user.name, link)
    return GENERIC_REPLY


@router.post("/api/auth/reset-password/check")
def check_reset_token(payload: TokenRequest, db=Depends(_get_db)):
    try:
        _user_from_token(payload.token, db)
    except HTTPException:
        return {"valid": False}
    return {"valid": True}


@router.post("/api/auth/reset-password")
def reset_password(payload: ResetPasswordRequest, db=Depends(_get_db)):
    user = _user_from_token(payload.token, db)  # an invalid link is reported before any password complaint

    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    if len(payload.new_password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(status_code=400, detail=f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    if len(payload.new_password.encode("utf-8")) > MAX_PASSWORD_BYTES:
        raise HTTPException(status_code=400, detail=f"Password must be at most {MAX_PASSWORD_BYTES} bytes.")
    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Choose a different password from your current one.")

    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"status": "ok", "message": "Your password has been reset. You can now sign in."}