
import logging
import smtplib
import ssl
from datetime import datetime, timezone
from email.message import EmailMessage

from firebase_admin import auth

from app.integrations.firebase_admin import get_firestore_client
from app.services.family_otp_service import FamilyOtpService

logger = logging.getLogger(__name__)


class NotificationService:
    COLLECTION_NAME = "sos_alerts"

    VALID_CHANNELS = {
        "emergency_contacts",
        "support_team",
    }

    VALID_STATUSES = {
        "pending",
        "sent",
        "failed",
        "not_configured",
    }

    def __init__(self):
        self.db = get_firestore_client()

        if self.db is None:
            raise RuntimeError(
                "Firebase Firestore is not configured."
            )

    @staticmethod
    def _setting(name: str, fallback: str) -> str | None:
        return FamilyOtpService._setting(name) or FamilyOtpService._setting(fallback)

    def send_support_team_alert(self, alert_id: str) -> None:
        """Email active support accounts about a queued SOS; the in-app queue remains the source of truth."""

        alert_ref = self.db.collection(self.COLLECTION_NAME).document(alert_id)
        try:
            snapshot = alert_ref.get()
            if not snapshot.exists:
                return
            alert = snapshot.to_dict() or {}
            support_emails = []
            for firebase_user in auth.list_users().iterate_all():
                claims = firebase_user.custom_claims or {}
                if claims.get("support") is True and not firebase_user.disabled and firebase_user.email:
                    support_emails.append(firebase_user.email)

            host = self._setting("SOS_ALERT_SMTP_HOST", "FAMILY_OTP_SMTP_HOST")
            sender = self._setting("SOS_ALERT_SMTP_FROM", "FAMILY_OTP_SMTP_FROM")
            port_value = self._setting("SOS_ALERT_SMTP_PORT", "FAMILY_OTP_SMTP_PORT") or "587"
            username = self._setting("SOS_ALERT_SMTP_USER", "FAMILY_OTP_SMTP_USER")
            password = self._setting("SOS_ALERT_SMTP_PASSWORD", "FAMILY_OTP_SMTP_PASSWORD")

            if not support_emails or not host or not sender:
                self._set_support_delivery_status(alert_ref, "not_configured")
                return

            try:
                port = int(port_value)
                if port not in {465, 587}:
                    raise ValueError("Unsupported SMTP port")
                message_text = (
                    "A new SOS alert has been saved to the RAKSHAK AI support queue.\n\n"
                    f"Alert ID: {alert_id}\n"
                    f"Type: {str(alert.get('emergency_type', 'general')).replace('_', ' ')}\n"
                    f"Customer: {alert.get('owner_name') or 'Customer'}\n"
                    f"Customer email: {alert.get('owner_email') or 'Not provided'}\n"
                    f"Customer callback phone: {alert.get('contact_phone') or 'Not provided'}\n"
                    f"Location source: {alert.get('location_source') or 'device'}\n"
                    f"Location: {alert.get('latitude')}, {alert.get('longitude')}\n"
                    f"Map: https://www.google.com/maps?q={alert.get('latitude')},{alert.get('longitude')}\n"
                    f"Message: {alert.get('message') or 'No additional message'}\n\n"
                    "Open the RAKSHAK AI Support Desk and select the SOS alerts queue to claim and manage this alert."
                )
                delivery_failed = False

                if port == 465:
                    with smtplib.SMTP_SSL(host, port, timeout=15, context=ssl.create_default_context()) as server:
                        if username:
                            server.login(username, password or "")
                        for recipient in support_emails:
                            mail = EmailMessage()
                            mail["Subject"] = f"New SOS alert · {alert.get('emergency_type', 'emergency')} · {alert_id[:8]}"
                            mail["From"] = sender
                            mail["To"] = recipient
                            mail.set_content(message_text)
                            try:
                                server.send_message(mail)
                            except Exception:
                                delivery_failed = True
                                logger.exception("Unable to email the SOS alert to a support agent.")
                else:
                    with smtplib.SMTP(host, port, timeout=15) as server:
                        server.ehlo()
                        server.starttls(context=ssl.create_default_context())
                        server.ehlo()
                        if username:
                            server.login(username, password or "")
                        for recipient in support_emails:
                            mail = EmailMessage()
                            mail["Subject"] = f"New SOS alert · {alert.get('emergency_type', 'emergency')} · {alert_id[:8]}"
                            mail["From"] = sender
                            mail["To"] = recipient
                            mail.set_content(message_text)
                            try:
                                server.send_message(mail)
                            except Exception:
                                delivery_failed = True
                                logger.exception("Unable to email the SOS alert to a support agent.")
                self._set_support_delivery_status(alert_ref, "failed" if delivery_failed else "sent")
            except Exception:
                logger.exception("SOS support email delivery failed for alert %s.", alert_id)
                self._set_support_delivery_status(alert_ref, "failed")
        except Exception:
            logger.exception("Unable to prepare SOS support notification for alert %s.", alert_id)
            try:
                self._set_support_delivery_status(alert_ref, "failed")
            except Exception:
                logger.exception("Unable to update SOS support notification status for alert %s.", alert_id)

    @staticmethod
    def _set_support_delivery_status(alert_ref, delivery_status: str) -> None:
        alert_ref.update({
            "notification_status.support_team": delivery_status,
            "notification_sent_at.support_team": datetime.now(timezone.utc) if delivery_status == "sent" else None,
            "updated_at": datetime.now(timezone.utc),
        })

    def update_notification_status(
        self,
        alert_id: str,
        user_id: str,
        channel: str,
        status: str,
        error_message: str = None,
    ):
        """
        Update notification status for an SOS alert.

        This method records delivery results. It does not
        send SMS, email, WhatsApp, or push notifications.
        """

        if not alert_id or not user_id:
            raise ValueError("Alert ID and user ID are required.")

        if channel not in self.VALID_CHANNELS:
            raise ValueError("Invalid notification channel.")

        if status not in self.VALID_STATUSES:
            raise ValueError("Invalid notification status.")

        if error_message is not None:
            if not isinstance(error_message, str):
                raise ValueError("Invalid error message.")

            error_message = error_message[:500]

        try:
            document_ref = (
                self.db.collection(self.COLLECTION_NAME)
                .document(alert_id)
            )

            snapshot = document_ref.get()

            if not snapshot.exists:
                raise ValueError("SOS alert not found.")

            alert_data = snapshot.to_dict()

            # Prevent updates to another user's SOS alert.
            if alert_data.get("user_id") != user_id:
                raise ValueError("SOS alert not found.")

            update_data = {
                f"notification_status.{channel}": status,
                "updated_at": datetime.now(timezone.utc),
            }

            if status == "sent":
                update_data[
                    f"notification_sent_at.{channel}"
                ] = datetime.now(timezone.utc)

            if error_message:
                update_data[
                    f"notification_errors.{channel}"
                ] = error_message
            else:
                update_data[
                    f"notification_errors.{channel}"
                ] = None

            document_ref.update(update_data)

            logger.info(
                "Notification status updated: alert=%s channel=%s status=%s",
                alert_id,
                channel,
                status,
            )

            return {
                "success": True,
                "alert_id": alert_id,
                "channel": channel,
                "status": status,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        except ValueError:
            raise

        except Exception:
            logger.exception(
                "Failed to update notification status."
            )
            raise RuntimeError(
                "Unable to update notification status."
            )

    def get_notification_status(
        self,
        alert_id: str,
        user_id: str,
    ):
        """Get notification status for the authenticated alert owner."""

        if not alert_id or not user_id:
            raise ValueError("Alert ID and user ID are required.")

        try:
            document_ref = (
                self.db.collection(self.COLLECTION_NAME)
                .document(alert_id)
            )

            snapshot = document_ref.get()

            if not snapshot.exists:
                return None

            alert_data = snapshot.to_dict()

            if alert_data.get("user_id") != user_id:
                return None

            return {
                "alert_id": alert_id,
                "notification_status": alert_data.get(
                    "notification_status",
                    {},
                ),
                "notification_errors": alert_data.get(
                    "notification_errors",
                    {},
                ),
                "notification_sent_at": alert_data.get(
                    "notification_sent_at",
                    {},
                ),
            }

        except Exception:
            logger.exception(
                "Failed to retrieve notification status."
            )
            raise RuntimeError(
                "Unable to retrieve notification status."
            )


