import asyncio
import hashlib
import hmac
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path

import httpx


class FamilyOtpDeliveryError(RuntimeError):
    """A safe, user-facing OTP provider failure without response secrets."""


class FamilyOtpVerificationExpired(RuntimeError):
    """Twilio no longer has an active verification for this destination."""


class FamilyOtpService:
    """Deliver and hash one-time family member verification codes."""

    @staticmethod
    def _file_setting(name: str) -> str | None:
        env_file = Path(__file__).resolve().parents[2] / ".env"
        if not env_file.is_file():
            return None

        result = None
        try:
            for line in env_file.read_text(encoding="utf-8-sig").splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#") or "=" not in stripped:
                    continue
                key, raw_value = stripped.split("=", 1)
                if key.strip() != name:
                    continue
                result = raw_value.strip()
                if len(result) >= 2 and result[0] == result[-1] and result[0] in "\"'":
                    result = result[1:-1]
                result = result or None
        except OSError:
            return None
        return result

    @staticmethod
    def _setting(name: str) -> str | None:
        value = os.getenv(name)
        if value and value.strip():
            return value.strip()
        return FamilyOtpService._file_setting(name)

    @staticmethod
    def uses_twilio_verify() -> bool:
        mode = (FamilyOtpService._setting("TWILIO_SMS_MODE") or "").strip().lower()
        if mode == "verify":
            return True
        if mode == "messaging":
            return False
        return bool(FamilyOtpService._setting("TWILIO_VERIFY_SERVICE_SID"))

    @staticmethod
    def _secret() -> bytes:
        secret = FamilyOtpService._setting("FAMILY_OTP_SECRET")
        if not secret or len(secret) < 32 or secret.startswith("replace-with-"):
            file_secret = FamilyOtpService._file_setting("FAMILY_OTP_SECRET")
            if file_secret and len(file_secret) >= 32 and not file_secret.startswith("replace-with-"):
                secret = file_secret
        if not secret or len(secret) < 32 or secret.startswith("replace-with-"):
            raise RuntimeError(
                "Family OTP signing secret is not configured. Add a random "
                "FAMILY_OTP_SECRET of at least 32 characters to backend/.env."
            )
        return secret.encode("utf-8")

    @classmethod
    def hash_code(cls, family_id: str, invitation_id: str, code: str) -> str:
        payload = f"{family_id}:{invitation_id}:{code}".encode("utf-8")
        return hmac.new(cls._secret(), payload, hashlib.sha256).hexdigest()

    @staticmethod
    def mask_destination(channel: str, destination: str) -> str:
        if channel == "email":
            local, _, domain = destination.partition("@")
            return f"{local[:1]}***@{domain}"
        return f"••••{destination[-4:]}"

    @staticmethod
    def assert_delivery_configured(channel: str) -> None:
        FamilyOtpService._secret()
        if channel == "email":
            required = (
                "FAMILY_OTP_SMTP_HOST",
                "FAMILY_OTP_SMTP_FROM",
            )
            missing = [name for name in required if not FamilyOtpService._setting(name)]
            if missing:
                raise RuntimeError(
                    "Family email OTP delivery is not configured. Set "
                    "FAMILY_OTP_SMTP_HOST and FAMILY_OTP_SMTP_FROM in backend/.env."
                )
            return

        mode = (FamilyOtpService._setting("TWILIO_SMS_MODE") or "").strip().lower()
        if mode and mode not in {"verify", "messaging"}:
            raise RuntimeError("TWILIO_SMS_MODE must be either verify or messaging.")

        required = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]
        if FamilyOtpService.uses_twilio_verify():
            required.append("TWILIO_VERIFY_SERVICE_SID")
        else:
            required.append("TWILIO_FROM_NUMBER")
        missing = [name for name in required if not FamilyOtpService._setting(name)]
        if missing:
            if "TWILIO_VERIFY_SERVICE_SID" in missing:
                detail = "Set TWILIO_VERIFY_SERVICE_SID to use Twilio Verify for SMS OTPs."
            else:
                detail = (
                    "Family SMS OTP delivery is not configured. Set "
                    "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER "
                    "in backend/.env."
                )
            raise RuntimeError(detail)
        service_sid = FamilyOtpService._setting("TWILIO_VERIFY_SERVICE_SID")
        if service_sid and not re.fullmatch(r"VA[0-9a-fA-F]{32}", service_sid):
            raise RuntimeError(
                "TWILIO_VERIFY_SERVICE_SID must be the Verify Service SID beginning with VA."
            )

    async def send_code(
        self,
        channel: str,
        destination: str,
        member_name: str,
        family_name: str,
        code: str | None,
    ) -> None:
        self.assert_delivery_configured(channel)
        if channel == "email":
            if not code:
                raise RuntimeError("An email verification code was not generated.")
            await asyncio.to_thread(
                self._send_email,
                destination,
                member_name,
                family_name,
                code,
            )
            return

        if self.uses_twilio_verify():
            await self._start_twilio_verification(destination)
            return

        if not code:
            raise RuntimeError("An SMS verification code was not generated.")
        await self._send_sms(destination, family_name, code)

    async def check_sms_code(self, destination: str, code: str) -> bool:
        account_sid = self._setting("TWILIO_ACCOUNT_SID")
        auth_token = self._setting("TWILIO_AUTH_TOKEN")
        service_sid = self._setting("TWILIO_VERIFY_SERVICE_SID")
        if not account_sid or not auth_token or not service_sid:
            raise RuntimeError("Twilio Verify is not configured in backend/.env.")

        url = f"https://verify.twilio.com/v2/Services/{service_sid}/VerificationCheck"
        response = await self._twilio_post(
            url,
            auth=(account_sid, auth_token),
            data={"To": destination, "Code": code},
            action="check",
        )
        status = (response.json() or {}).get("status")
        if status == "approved":
            return True
        if status == "pending":
            return False
        raise FamilyOtpVerificationExpired(
            "This Twilio verification is no longer active. Send a new code."
        )

    @staticmethod
    def _send_email(
        destination: str,
        member_name: str,
        family_name: str,
        code: str,
    ) -> None:
        host = FamilyOtpService._setting("FAMILY_OTP_SMTP_HOST")
        port = int(FamilyOtpService._setting("FAMILY_OTP_SMTP_PORT") or "587")
        sender = FamilyOtpService._setting("FAMILY_OTP_SMTP_FROM")
        username = FamilyOtpService._setting("FAMILY_OTP_SMTP_USER")
        password = FamilyOtpService._setting("FAMILY_OTP_SMTP_PASSWORD")
        if not host or not sender:
            raise RuntimeError("Family email OTP delivery is not configured.")

        message = EmailMessage()
        message["Subject"] = f"Verify your {family_name} family invitation"
        message["From"] = sender
        message["To"] = destination
        message.set_content(
            f"Hi {member_name},\n\n"
            f"Your one-time verification code for the {family_name} family group is {code}.\n"
            "The code expires in 10 minutes. If you did not expect this invitation, ignore this email.\n"
        )

        if port == 465:
            with smtplib.SMTP_SSL(
                host,
                port,
                timeout=15,
                context=ssl.create_default_context(),
            ) as server:
                if username:
                    server.login(username, password or "")
                server.send_message(message)
            return

        with smtplib.SMTP(host, port, timeout=15) as server:
            server.ehlo()
            server.starttls(context=ssl.create_default_context())
            server.ehlo()
            if username:
                server.login(username, password or "")
            server.send_message(message)

    async def _start_twilio_verification(self, destination: str) -> None:
        account_sid = self._setting("TWILIO_ACCOUNT_SID")
        auth_token = self._setting("TWILIO_AUTH_TOKEN")
        service_sid = self._setting("TWILIO_VERIFY_SERVICE_SID")
        if not account_sid or not auth_token or not service_sid:
            raise RuntimeError("Twilio Verify is not configured in backend/.env.")

        url = f"https://verify.twilio.com/v2/Services/{service_sid}/Verifications"
        response = await self._twilio_post(
            url,
            auth=(account_sid, auth_token),
            data={"To": destination, "Channel": "sms"},
            action="start",
        )
        if (response.json() or {}).get("status") != "pending":
            raise FamilyOtpDeliveryError(
                "Twilio did not start the SMS verification. Review the Verify logs."
            )

    async def _twilio_post(
        self,
        url: str,
        *,
        auth: tuple[str, str],
        data: dict[str, str],
        action: str,
    ) -> httpx.Response:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                response = await client.post(url, auth=auth, data=data)
        except httpx.TimeoutException:
            raise FamilyOtpDeliveryError(
                "Twilio did not respond in time. Check the Twilio service and try again."
            ) from None
        except httpx.RequestError:
            raise FamilyOtpDeliveryError(
                "The backend could not connect to Twilio. Check its network connection and try again."
            ) from None

        if response.is_success:
            return response

        payload = {}
        try:
            body = response.json()
            if isinstance(body, dict):
                payload = body
        except ValueError:
            pass
        error_code = payload.get("code")

        if action == "check" and response.status_code == 404:
            raise FamilyOtpVerificationExpired(
                "This Twilio verification expired or reached its attempt limit. Send a new code."
            )
        if error_code in {21606, 21661}:
            detail = "Twilio rejected the From number. Use an SMS-capable sender assigned to this Twilio account."
        elif error_code in {21608, 14111}:
            detail = "This Twilio trial can message only verified recipient numbers. Verify this number in the Twilio Console."
        elif error_code == 572006:
            detail = (
                "Twilio trial Messaging rejects custom OTP message text. Add "
                "TWILIO_VERIFY_SERVICE_SID to backend/.env and use Twilio Verify."
            )
        elif response.status_code == 401:
            detail = "Twilio rejected the configured Account SID or Auth Token. Update them in backend/.env."
        elif response.status_code == 403:
            detail = "Twilio does not allow this request. Check the account's messaging or Verify permissions."
        elif response.status_code == 404:
            detail = "Twilio could not find the configured Verify service. Check TWILIO_VERIFY_SERVICE_SID."
        elif response.status_code == 422:
            detail = (
                f"Twilio rejected the request (error {error_code or 'unknown'}, HTTP 422). "
                "Check the sender, recipient, and Twilio Console logs."
            )
        else:
            detail = (
                f"Twilio rejected the request (error {error_code or 'unknown'}, "
                f"HTTP {response.status_code}). Review Twilio logs."
            )
        raise FamilyOtpDeliveryError(detail)

    async def _send_sms(self, destination: str, family_name: str, code: str) -> None:
        account_sid = FamilyOtpService._setting("TWILIO_ACCOUNT_SID")
        auth_token = FamilyOtpService._setting("TWILIO_AUTH_TOKEN")
        from_number = FamilyOtpService._setting("TWILIO_FROM_NUMBER")
        if not account_sid or not auth_token or not from_number:
            raise RuntimeError("Family SMS OTP delivery is not configured.")
        url = f"https://api.twilio.com/2010-04-01/Accounts/{account_sid}/Messages.json"
        await self._twilio_post(
            url,
            auth=(account_sid, auth_token),
            data={
                "To": destination,
                "From": from_number,
                "Body": f"Your {family_name} family verification code is {code}. It expires in 10 minutes.",
            },
            action="message",
        )


family_otp_service = FamilyOtpService()
