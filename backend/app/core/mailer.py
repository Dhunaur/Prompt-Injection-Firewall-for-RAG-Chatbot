"""
Sends the password-reset email.

Configure real email with these variables in backend/.env (Gmail example in comments):

    SMTP_HOST=smtp.gmail.com
    SMTP_PORT=587                 # 587 = STARTTLS (default), 465 = SSL
    SMTP_USER=you@gmail.com
    SMTP_PASSWORD=your-16-char-app-password   # a Gmail "App password", not your normal password
    SMTP_FROM=Prompt Injection Firewall <you@gmail.com>   # optional, defaults to SMTP_USER

If SMTP_HOST is not set, nothing is sent: the reset link is printed in the backend terminal
instead, which is enough for local development and demos. A failure to send never raises, so
the API response stays identical whether or not an account exists.
"""

import html
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage

logger = logging.getLogger("pif.mailer")

RESET_MINUTES = 30


def _build_message(to_email: str, name: str, link: str, sender: str) -> EmailMessage:
    greeting = f"Hi {name}," if name else "Hi,"
    text = (
        f"{greeting}\n\n"
        "We received a request to reset the password for your Prompt Injection Firewall account.\n\n"
        f"Reset your password: {link}\n\n"
        f"This link expires in {RESET_MINUTES} minutes and stops working once your password is changed. "
        "If you didn't ask for this, you can ignore this email; your password will stay the same.\n"
    )
    safe_name = html.escape(name) if name else ""
    safe_link = html.escape(link, quote=True)
    body_html = (
        f"<p>{'Hi ' + safe_name + ',' if safe_name else 'Hi,'}</p>"
        "<p>We received a request to reset the password for your Prompt Injection Firewall account.</p>"
        f'<p><a href="{safe_link}">Reset your password</a></p>'
        f"<p>This link expires in {RESET_MINUTES} minutes and stops working once your password is changed. "
        "If you didn't ask for this, you can ignore this email; your password will stay the same.</p>"
    )
    msg = EmailMessage()
    msg["Subject"] = "Reset your Prompt Injection Firewall password"
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(text)
    msg.add_alternative(body_html, subtype="html")
    return msg


def send_password_reset_email(to_email: str, name: str, link: str) -> None:
    host = os.getenv("SMTP_HOST")
    if not host:
        # Development mode: no email server configured.
        logger.warning("SMTP not configured. Password reset link for %s: %s", to_email, link)
        print(f"\n[PASSWORD RESET] SMTP not configured. Link for {to_email}:\n{link}\n", flush=True)
        return

    try:
        port = int(os.getenv("SMTP_PORT", "587"))
        user = os.getenv("SMTP_USER", "")
        password = os.getenv("SMTP_PASSWORD", "")
        sender = os.getenv("SMTP_FROM") or user
        msg = _build_message(to_email, name, link, sender)

        context = ssl.create_default_context()
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=15, context=context) as server:
                if user:
                    server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.starttls(context=context)
                if user:
                    server.login(user, password)
                server.send_message(msg)
    except Exception:  # noqa: BLE001 - never let email trouble change the API response
        # The link is deliberately not logged here: it contains a live token.
        logger.exception("Could not send password reset email to %s", to_email)