
import logging

from fastapi import HTTPException, status

from app.integrations.firebase_admin import get_firestore_client

logger = logging.getLogger(__name__)


class ThreatIntelService:
    """Service for retrieving cyber threat intelligence records."""

    COLLECTION_NAME = "threat_intelligence"
    MANAGED_COLLECTION_NAME = "managed_threat_intelligence"

    def get_status(self) -> dict:
        return {
            "success": True,
            "module": "Threat Intelligence",
            "api_status": "ready",
            "threat_intelligence_service": "integrated"
        }

    def get_latest_threats(self, limit: int = 20) -> dict:
        if limit < 1 or limit > 100:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Limit must be between 1 and 100."
            )

        db = get_firestore_client()

        if db is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Threat intelligence database is unavailable."
            )

        try:
            documents = (
                db.collection(self.COLLECTION_NAME)
                .order_by("created_at", direction="DESCENDING")
                .limit(limit)
                .stream()
            )

            threats = []

            for document in documents:
                threat = document.to_dict() or {}
                threat["threat_id"] = document.id
                threat.setdefault("source_kind", "database")
                threats.append(threat)

            # Admin-managed drafts stay private; published records are included
            # alongside the existing intelligence feed without changing its data.
            managed_documents = db.collection(self.MANAGED_COLLECTION_NAME).stream()
            for document in managed_documents:
                threat = document.to_dict() or {}
                if threat.get("status") != "published":
                    continue
                threat["threat_id"] = f"admin-{document.id}"
                threat["source_kind"] = "admin"
                threat.pop("created_by", None)
                threat.pop("updated_by", None)
                threats.append(threat)

            threats.sort(key=lambda item: str(item.get("publication_date") or item.get("created_at") or ""), reverse=True)
            threats = threats[:limit]

            return {
                "success": True,
                "count": len(threats),
                "threats": threats
            }

        except Exception as exc:
            logger.exception("Unable to retrieve threat records.")

            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Unable to retrieve threat intelligence records."
            ) from exc

    def get_threat_details(self, threat_id: str) -> dict:
        if not threat_id or not threat_id.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Threat ID cannot be empty."
            )

        db = get_firestore_client()

        if db is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Threat intelligence database is unavailable."
            )

        try:
            is_admin_record = threat_id.startswith("admin-")
            document_id = threat_id.removeprefix("admin-") if is_admin_record else threat_id
            collection = self.MANAGED_COLLECTION_NAME if is_admin_record else self.COLLECTION_NAME
            document = db.collection(collection).document(document_id).get()

            if not document.exists:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Threat record not found."
                )

            threat = document.to_dict() or {}
            if is_admin_record and threat.get("status") != "published":
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Threat record not found."
                )
            threat["threat_id"] = f"admin-{document.id}" if is_admin_record else document.id
            threat.setdefault("source_kind", "admin" if is_admin_record else "database")
            if is_admin_record:
                threat.pop("created_by", None)
                threat.pop("updated_by", None)

            return {
                "success": True,
                "threat": threat
            }

        except HTTPException:
            raise

        except Exception as exc:
            logger.exception("Unable to retrieve threat details.")

            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Unable to retrieve threat details."
            ) from exc


threat_intel_service = ThreatIntelService()
