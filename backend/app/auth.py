import uuid
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import jwt, JWTError
from pydantic import BaseModel, EmailStr
import os

from app.db.database import SessionLocal
from app.db.models import User
from app.core.security import hash_password, verify_password

SECRET_KEY = os.environ["ADMIN_JWT_SECRET"]
ALGORITHM = "HS256"
TOKEN_EXPIRE_MINUTES = 60 * 8

ADMIN_USERNAME = os.environ["ADMIN_USERNAME"]
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]

router = APIRouter()
bearer_scheme = HTTPBearer()


def _get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _make_token(sub: str, role: str) -> str:
    expire = datetime.utcnow() + timedelta(minutes=TOKEN_EXPIRE_MINUTES)
    return jwt.encode({"sub": sub, "role": role, "exp": expire}, SECRET_KEY, algorithm=ALGORITHM)


# ---------------------------------------------------------------------------
# Admin auth — unchanged behavior, but tokens now carry role="admin" so
# require_admin can actually verify the role, not just signature validity.
# ---------------------------------------------------------------------------

class LoginRequest(BaseModel):
    username: str
    password: str


@router.post("/api/auth/login")
def login(payload: LoginRequest):
    if payload.username != ADMIN_USERNAME or payload.password != ADMIN_PASSWORD:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = _make_token(sub=payload.username, role="admin")
    return {"access_token": token, "token_type": "bearer"}


def require_admin(creds: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    if payload.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return payload


# ---------------------------------------------------------------------------
# Real user auth — SQLite-backed, hashed passwords, role="user" tokens.
# ---------------------------------------------------------------------------

class RegisterRequest(BaseModel):
    name: str
    email: EmailStr
    password: str
    confirm_password: str


class UserLoginRequest(BaseModel):
    email: EmailStr
    password: str


@router.post("/api/auth/register")
def register(payload: RegisterRequest, db=Depends(_get_db)):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")

    existing = db.query(User).filter(User.email == payload.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    user = User(
        id=f"user_{uuid.uuid4().hex[:8]}",
        name=payload.name.strip(),
        email=payload.email,
        password_hash=hash_password(payload.password),
        created_at=datetime.now().timestamp(),
    )
    db.add(user)
    db.commit()

    return {"status": "ok", "message": "Account created successfully."}


@router.post("/api/auth/user-login")
def user_login(payload: UserLoginRequest, db=Depends(_get_db)):
    user = db.query(User).filter(User.email == payload.email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found with this email.")
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect password. Please try again.")

    token = _make_token(sub=user.email, role="user")
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"name": user.name, "email": user.email},
    }


def require_user(creds: HTTPAuthorizationCredentials = Depends(bearer_scheme)):
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    if payload.get("role") != "user":
        raise HTTPException(status_code=403, detail="User access required")
    return payload