
import logging
import re
from datetime import datetime, timezone
from typing import Optional

from firebase_admin import firestore

from app.integrations.firebase_admin import get_firestore_client

logger = logging.getLogger(__name__)


class SOSService:
    COLLECTION_NAME = "sos_alerts"

    VALID_EMERGENCY_TYPES = {
        "general",
        "medical",
        "personal_safety",
        "fire",
        "other",
    }

    def __init__(self):
        self.db = get_firestore_client()

        if self.db is None:
            raise RuntimeError(
                "Firebase Firestore is not configured."
            )

    @staticmethod
    def _validate_coordinates(latitude, longitude):
        if not isinstance(latitude, (int, float)):
            raise ValueError("Invalid latitude.")

        if not isinstance(longitude, (int, float)):
            raise ValueError("Invalid longitude.")

        if not -90 <= latitude <= 90:
            raise ValueError("Latitude must be between -90 and 90.")

        if not -180 <= longitude <= 180:
            raise ValueError("Longitude must be between -180 and 180.")

    def create_sos(
        self,
        user_id: str,
        latitude: float,
        longitude: float,
        accuracy_m: Optional[float] = None,
        emergency_type: str = "general",
        message: Optional[str] = None,
        contact_phone: Optional[str] = None,
        location_source: str = "device",
        location_label: Optional[str] = None,
        owner_email: Optional[str] = None,
        owner_name: Optional[str] = None,
    ):
        """
        Create a new SOS alert.

        user_id must come from verified backend authentication,
        never directly from an untrusted request body.
        """

        if not user_id or not isinstance(user_id, str):
            raise ValueError("A valid authenticated user ID is required.")

        self._validate_coordinates(latitude, longitude)

        if emergency_type not in self.VALID_EMERGENCY_TYPES:
            raise ValueError("Invalid emergency type.")

        if contact_phone is not None:
            if not isinstance(contact_phone, str) or len(contact_phone) > 24:
                raise ValueError("A valid contact phone number is required.")
            contact_phone = re.sub(r"[\s().-]", "", contact_phone.strip())
            if not re.fullmatch(r"\+[1-9]\d{6,14}", contact_phone):
                raise ValueError("Enter a valid phone number with its country code.")

        if location_source not in {"device", "address"}:
            raise ValueError("Invalid location source.")
        if location_label is not None and (not isinstance(location_label, str) or len(location_label) > 300):
            raise ValueError("Location label must be 300 characters or fewer.")

        if accuracy_m is not None:
            if not isinstance(accuracy_m, (int, float)):
                raise ValueError("Invalid location accuracy.")

            if not 0 <= accuracy_m <= 100000:
                raise ValueError("Invalid location accuracy.")

        if message is not None:
            if not isinstance(message, str) or len(message) > 1000:
                raise ValueError("Message must be 1000 characters or fewer.")

        alert_data = {
            "user_id": user_id,
            "owner_email": owner_email,
            "owner_name": owner_name,
            "contact_phone": contact_phone,
            "latitude": float(latitude),
            "longitude": float(longitude),
            "accuracy_m": accuracy_m,
            "location_source": location_source,
            "location_label": location_label,
            "emergency_type": emergency_type,
            "message": message,
            "status": "new",
            "assigned_uid": None,
            "assigned_to": None,
            "support_updates": [],
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
            "notification_status": {
                "emergency_contacts": "not_configured",
                "support_team": "queued",
            },
            "dispatch_status": "not_dispatched",
            "source": "RAKSHAK-AI",
        }

        try:
            document_ref = (
                self.db.collection(self.COLLECTION_NAME).document()
            )

            document_ref.set(alert_data)

            logger.info(
                "SOS alert created. Alert ID: %s",
                document_ref.id,
            )

            return {
                "success": True,
                "alert_id": document_ref.id,
                "status": "new",
                "support_status": "queued",
                "message": "SOS alert saved to the support team queue. Call your local emergency number for immediate help.",
                "created_at": datetime.now(timezone.utc).isoformat(),
                "notification_status": alert_data["notification_status"],
                "dispatch_status": "not_dispatched",
            }

        except Exception:
            logger.exception("Failed to create SOS alert.")
            raise RuntimeError("Unable to save SOS alert.")

    def get_sos_alert(self, alert_id: str, user_id: str):
        """Retrieve an SOS alert belonging to its authenticated owner."""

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

            # Internal support notes and assignment data are not part of the
            # customer's private SOS record response.
            alert_data.pop("support_updates", None)
            alert_data.pop("assigned_uid", None)
            alert_data.pop("assigned_to", None)
            alert_data.pop("updated_by", None)
            alert_data["alert_id"] = snapshot.id

            return alert_data

        except Exception:
            logger.exception("Failed to retrieve SOS alert.")
            raise RuntimeError("Unable to retrieve SOS alert.")
