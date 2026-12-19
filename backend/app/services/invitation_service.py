"""One-time, hashed invitation tokens and best-effort email delivery."""

import asyncio
import hashlib
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from app.services.family_otp_service import FamilyOtpService


INVITATION_TTL = timedelta(hours=24)


def create_invitation_token() -> tuple[str, str, str]:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    expires_at = (datetime.now(timezone.utc) + INVITATION_TTL).isoformat()
    return token, token_hash, expires_at


def hash_invitation_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _send_email_sync(destination: str, subject: str, body: str) -> bool:
    host = FamilyOtpService._setting("FAMILY_OTP_SMTP_HOST")
    sender = FamilyOtpService._setting("FAMILY_OTP_SMTP_FROM")
    if not host or not sender:
        return False
    try:
        port = int(FamilyOtpService._setting("FAMILY_OTP_SMTP_PORT") or "587")
        username = FamilyOtpService._setting("FAMILY_OTP_SMTP_USER")
        password = FamilyOtpService._setting("FAMILY_OTP_SMTP_PASSWORD")
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = sender
        message["To"] = destination
        message.set_content(body)
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=15, context=ssl.create_default_context()) as server:
                if username:
                    server.login(username, password or "")
                server.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.ehlo()
                server.starttls(context=ssl.create_default_context())
                server.ehlo()
                if username:
                    server.login(username, password or "")
                server.send_message(message)
        return True
    except Exception:
        return False


async def send_invitation_email(destination: str, subject: str, body: str) -> bool:
    return await asyncio.to_thread(_send_email_sync, destination, subject, body)
