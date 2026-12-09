"""
Tests for the password-reset flow, on a throwaway in-memory database (your real database is
never touched) and with your real login/register code in app/auth.py.

Run from backend/:
    python -m pytest tests/test_password_reset.py -q
"""

import logging
import re
from datetime import datetime, timedelta
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import auth
from app.api import password_reset
from app.core import mailer
from app.core.security import hash_password, verify_password
from app.db.database import Base
from app.db.models import User

EMAIL = "student@example.com"
OLD_PASSWORD = "old-password-1"
NEW_PASSWORD = "brand-new-pass-2"


@pytest.fixture
def env(monkeypatch):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)

    sent = []  # (to, name, link) for every email the flow tries to send
    monkeypatch.setattr(password_reset, "send_password_reset_email", lambda to, name, link: sent.append((to, name, link)))
    monkeypatch.setenv("FRONTEND_URL", "http://localhost:5173")
    password_reset.reset_rate_limits()

    app = FastAPI()
    app.include_router(auth.router)
    app.include_router(password_reset.router)

    def get_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[auth._get_db] = get_db
    client = TestClient(app)

    db = Session()
    db.add(User(id="user_1", name="Student", email=EMAIL, password_hash=hash_password(OLD_PASSWORD), created_at=1.0))
    db.commit()
    db.close()

    class Env:
        pass

    e = Env()
    e.client, e.sent, e.Session = client, sent, Session
    return e


def token_from(link: str) -> str:
    return parse_qs(urlparse(link).query)["token"][0]


def request_link(env, email=EMAIL):
    resp = env.client.post("/api/auth/forgot-password", json={"email": email})
    assert resp.status_code == 200
    return token_from(env.sent[-1][2])


def reset(env, token, new=NEW_PASSWORD, confirm=None):
    return env.client.post("/api/auth/reset-password", json={
        "token": token, "new_password": new, "confirm_password": confirm if confirm is not None else new})


def login(env, password):
    return env.client.post("/api/auth/user-login", json={"email": EMAIL, "password": password})


# ------------------------------ requesting a link ------------------------------
def test_existing_account_gets_one_email_with_a_link_to_the_reset_page(env):
    env.client.post("/api/auth/forgot-password", json={"email": EMAIL})
    assert len(env.sent) == 1
    to, name, link = env.sent[0]
    assert (to, name) == (EMAIL, "Student")
    assert link.startswith("http://localhost:5173/reset-password?token=")


def test_unknown_email_gets_the_identical_reply_and_no_email(env):
    known = env.client.post("/api/auth/forgot-password", json={"email": EMAIL})
    unknown = env.client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json())   # nothing to tell them apart
    assert len(env.sent) == 1                                                            # only the real account got mail


def test_requests_are_rate_limited_per_email_without_changing_the_reply(env):
    replies = [env.client.post("/api/auth/forgot-password", json={"email": EMAIL}) for _ in range(8)]
    assert all(r.status_code == 200 and r.json() == replies[0].json() for r in replies)
    assert len(env.sent) == password_reset.RATE_MAX_PER_EMAIL


def test_frontend_url_setting_is_used_for_the_link(env, monkeypatch):
    monkeypatch.setenv("FRONTEND_URL", "https://firewall.example.org/")
    env.client.post("/api/auth/forgot-password", json={"email": EMAIL})
    assert env.sent[-1][2].startswith("https://firewall.example.org/reset-password?token=")


# --------------------------------- using a link --------------------------------
def test_full_flow_new_password_works_and_old_one_stops_working(env):
    token = request_link(env)
    resp = reset(env, token)
    assert resp.status_code == 200 and "reset" in resp.json()["message"].lower()
    assert login(env, NEW_PASSWORD).status_code == 200
    assert login(env, OLD_PASSWORD).status_code == 401


def test_a_link_can_only_be_used_once(env):
    token = request_link(env)
    assert reset(env, token).status_code == 200
    again = reset(env, token, new="another-pass-3")
    assert again.status_code == 400 and "invalid or has expired" in again.json()["detail"]
    assert login(env, NEW_PASSWORD).status_code == 200            # the second attempt changed nothing


def test_changing_the_password_kills_every_other_outstanding_link(env):
    first = request_link(env)
    second = request_link(env)
    assert reset(env, first).status_code == 200
    assert reset(env, second, new="third-pass-4").status_code == 400


def test_expired_link_is_rejected(env):
    db = env.Session()
    token = password_reset._make_reset_token(db.query(User).first(), minutes=-1)
    db.close()
    resp = reset(env, token)
    assert resp.status_code == 400 and "expired" in resp.json()["detail"]
    assert login(env, OLD_PASSWORD).status_code == 200


@pytest.mark.parametrize("bad", ["", "not-a-token", "a.b.c"])
def test_garbage_tokens_are_rejected(env, bad):
    assert reset(env, bad).status_code == 400


def test_token_signed_with_another_secret_is_rejected(env):
    forged = jwt.encode(
        {"sub": EMAIL, "purpose": password_reset.PURPOSE, "pwd": "x", "exp": datetime.utcnow() + timedelta(minutes=5)},
        "some-other-secret", algorithm=auth.ALGORITHM)
    assert reset(env, forged).status_code == 400


def test_a_login_token_cannot_be_used_to_reset_a_password(env):
    login_token = login(env, OLD_PASSWORD).json()["access_token"]
    assert reset(env, login_token).status_code == 400


def test_a_token_with_the_right_fingerprint_but_another_purpose_is_rejected(env):
    """The purpose claim must be checked on its own, not only through the fingerprint."""
    db = env.Session()
    user = db.query(User).first()
    claims = {"sub": user.email, "purpose": "something_else", "pwd": password_reset._fingerprint(user),
              "exp": datetime.utcnow() + timedelta(minutes=5)}
    db.close()
    forged = jwt.encode(claims, auth.SECRET_KEY, algorithm=auth.ALGORITHM)
    assert reset(env, forged).status_code == 400
    assert login(env, OLD_PASSWORD).status_code == 200


def test_a_reset_token_cannot_be_used_as_a_login_token(env):
    from fastapi import Depends

    app = FastAPI()

    @app.get("/me")
    def me(payload=Depends(auth.require_user)):
        return payload

    token = request_link(env)
    resp = TestClient(app).get("/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 403


def test_check_endpoint_reports_valid_used_and_garbage_links(env):
    token = request_link(env)
    check = lambda t: env.client.post("/api/auth/reset-password/check", json={"token": t}).json()["valid"]
    assert check(token) is True
    assert check("garbage") is False
    reset(env, token)
    assert check(token) is False


# ------------------------------- password rules --------------------------------
def test_mismatched_short_long_and_unchanged_passwords_are_rejected_and_the_link_survives(env):
    token = request_link(env)
    assert reset(env, token, new=NEW_PASSWORD, confirm="different").status_code == 400
    short = reset(env, token, new="short1")
    assert short.status_code == 400 and "at least 8" in short.json()["detail"]
    assert reset(env, token, new="x" * 80).status_code == 400
    same = reset(env, token, new=OLD_PASSWORD)
    assert same.status_code == 400 and "different" in same.json()["detail"]
    assert reset(env, token).status_code == 200                    # none of the failed attempts used up the link


def test_stored_password_is_hashed_not_plain(env):
    reset(env, request_link(env))
    db = env.Session()
    stored = db.query(User).first().password_hash
    db.close()
    assert NEW_PASSWORD not in stored and verify_password(NEW_PASSWORD, stored)


# ----------------------------------- mailer ------------------------------------
def test_without_smtp_the_link_is_printed_and_nothing_raises(monkeypatch, capsys, caplog):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    with caplog.at_level(logging.WARNING, logger="pif.mailer"):
        mailer.send_password_reset_email("a@b.com", "A", "http://x/reset-password?token=abc")
    assert "http://x/reset-password?token=abc" in capsys.readouterr().out


def test_with_smtp_a_message_with_the_link_is_sent_over_starttls(monkeypatch):
    calls = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout=None):
            calls["connect"] = (host, port)

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def starttls(self, context=None):
            calls["tls"] = True

        def login(self, user, pw):
            calls["login"] = (user, pw)

        def send_message(self, msg):
            calls["msg"] = msg

    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    for k, v in {"SMTP_HOST": "smtp.test", "SMTP_PORT": "587", "SMTP_USER": "me@test", "SMTP_PASSWORD": "pw"}.items():
        monkeypatch.setenv(k, v)
    mailer.send_password_reset_email("to@x.com", "<b>Evil</b>", "http://x/reset-password?token=abc")
    assert calls["connect"] == ("smtp.test", 587) and calls["tls"] and calls["login"] == ("me@test", "pw")
    msg = calls["msg"]
    assert msg["To"] == "to@x.com" and msg["From"] == "me@test"
    assert "http://x/reset-password?token=abc" in msg.get_body(("plain",)).get_content()
    html_body = msg.get_body(("html",)).get_content()
    assert "&lt;b&gt;Evil&lt;/b&gt;" in html_body and "<b>Evil</b>" not in html_body   # the name is escaped


def test_smtp_failure_is_swallowed_and_does_not_log_the_link(monkeypatch, caplog):
    class Boom:
        def __init__(self, *a, **k):
            raise OSError("connection refused")

    monkeypatch.setattr(mailer.smtplib, "SMTP", Boom)
    monkeypatch.setenv("SMTP_HOST", "smtp.test")
    with caplog.at_level(logging.ERROR, logger="pif.mailer"):
        mailer.send_password_reset_email("to@x.com", "A", "http://x/reset-password?token=SECRET123")
    assert "SECRET123" not in caplog.text and "Could not send" in caplog.text