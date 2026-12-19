
import logging
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException, status

from app.integrations.firebase_admin import get_firestore_client
from app.integrations.virustotal import virustotal
from app.integrations.urlhaus import urlhaus
from app.services.ai_service import ai_service
from app.services.attack_event_service import AttackEventService

logger = logging.getLogger(__name__)


class ScannerService:
    """Coordinates AI and threat-intelligence URL scanning."""

    COLLECTION_NAME = "scan_history"

    async def scan_url(
        self,
        url: str,
        owner_uid: str,
        *,
        scan_type: str = "url",
        user_role: str = "customer",
        org_id: str | None = None,
    ) -> dict:
        if not url or not url.strip():
            raise HTTPException(
                status_code=400,
                detail="URL cannot be empty."
            )

        if not owner_uid:
            raise HTTPException(
                status_code=401,
                detail="Authenticated user information is missing."
            )

        db = get_firestore_client()

        if db is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Scan database is unavailable."
            )

        url = url.strip()
        scan_id = str(uuid4())

        scan_data = {
            "scan_id": scan_id,
            "owner_uid": owner_uid,
            "url": url,
            "scan_type": scan_type,
            "status": "processing",
            "verdict": "unknown",
            "result": None,
            "created_at": datetime.now(timezone.utc).isoformat()
        }

        document = db.collection(
            self.COLLECTION_NAME
        ).document(scan_id)

        try:
            document.set(scan_data)
        except Exception as exc:
            logger.exception("Unable to create scan record.")

            raise HTTPException(
                status_code=500,
                detail="Unable to create scan request."
            ) from exc

        results = {
            "ai": None,
            "virustotal": None,
            "urlhaus": None
        }

        # 1. AI analysis
        try:
            results["ai"] = await ai_service.analyze(url)
        except Exception:
            logger.exception("AI URL analysis failed.")

        # 2. VirusTotal submission
        # Submission does not mean the analysis is complete.
        try:
            results["virustotal"] = await virustotal.scan_url(url)
        except Exception:
            logger.exception("VirusTotal URL submission failed.")

        # 3. URLhaus lookup
        try:
            results["urlhaus"] = await urlhaus.check_url(url)
        except Exception:
            logger.exception("URLhaus URL lookup failed.")

        verdict = self._determine_verdict(results)

        vt_result = results.get("virustotal") or {}
        urlhaus_result = results.get("urlhaus") or {}

        analysis_pending = (
            vt_result.get("status") == "submitted"
        )

        successful_sources = sum(
            1
            for result in results.values()
            if isinstance(result, dict)
            and result.get("success") is True
        )

        if successful_sources == 0:
            scan_status = "failed"
        elif analysis_pending:
            scan_status = "processing"
        else:
            scan_status = "completed"

        final_result = {
            "verdict": verdict,
            "analysis_pending": analysis_pending,
            "successful_sources": successful_sources,
            "sources": results
        }

        updated_data = {
            "status": scan_status,
            "verdict": verdict,
            "result": final_result,
            "completed_at": datetime.now(timezone.utc).isoformat()
        }

        try:
            document.update(updated_data)
        except Exception as exc:
            logger.exception("Unable to update scan results.")

            raise HTTPException(
                status_code=500,
                detail="Scan completed, but results could not be saved."
            ) from exc

        attack_event = None
        if verdict in {"suspicious", "malicious"}:
            try:
                event_service = AttackEventService()
                attack_event = event_service.record_detection(
                    user_id=owner_uid,
                    content=url,
                    scan_type=scan_type,
                    verdict=verdict,
                    org_id=org_id if user_role == "employee" else None,
                )
            except Exception as exc:
                logger.exception("Unable to persist a detected attack event for scan %s.", scan_id)
                try:
                    document.update({"attack_event_recording": "failed"})
                except Exception:
                    logger.exception("Unable to mark attack-event recording failure for scan %s.", scan_id)
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="A suspicious result was found, but its safety event could not be saved. Retry the scan later.",
                ) from exc
            try:
                document.update({"attack_event_recording": "saved"})
            except Exception:
                logger.exception("Unable to store attack-event recording status for scan %s.", scan_id)

        return {
            "success": successful_sources > 0,
            "message": "URL scan analysis finished.",
            "scan": {
                **scan_data,
                **updated_data,
                "attack_event": attack_event,
            }
        }

    @staticmethod
    def _determine_verdict(results: dict) -> str:
        """Combine available results without treating missing data as safe."""

        ai_result = results.get("ai") or {}
        vt_result = results.get("virustotal") or {}
        urlhaus_result = results.get("urlhaus") or {}

        # A URL listed by URLhaus is a strong malicious signal.
        if (
            urlhaus_result.get("success") is True
            and urlhaus_result.get("found") is True
        ):
            return "malicious"

        # Check VirusTotal statistics when available.
        stats = vt_result.get("stats") or {}

        try:
            if int(stats.get("malicious", 0)) > 0:
                return "malicious"

            if int(stats.get("suspicious", 0)) > 0:
                return "suspicious"
        except (TypeError, ValueError):
            logger.warning("Invalid VirusTotal statistics received.")

        # Use the AI verdict if no stronger threat signal exists.
        if ai_result.get("status") == "success":
            ai_verdict = ai_result.get("verdict")

            if ai_verdict in {
                "safe",
                "suspicious",
                "malicious",
                "unknown"
            }:
                return ai_verdict

        # No reliable evidence means unknown, never automatically safe.
        return "unknown"

    def get_scan_history(self, owner_uid: str) -> dict:
        """Retrieve scan history belonging to the authenticated user."""

        if not owner_uid:
            raise HTTPException(
                status_code=401,
                detail="Authenticated user information is missing."
            )

        db = get_firestore_client()

        if db is None:
            raise HTTPException(
                status_code=503,
                detail="Scan database is unavailable."
            )

        try:
            documents = db.collection(
                self.COLLECTION_NAME
            ).where(
                "owner_uid",
                "==",
                owner_uid
            ).stream()

            scans = []

            for document in documents:
                scan = document.to_dict() or {}
                scan["scan_id"] = document.id
                scans.append(scan)

            scans.sort(
                key=lambda item: item.get("created_at", ""),
                reverse=True
            )

            return {
                "success": True,
                "count": len(scans),
                "scans": scans
            }

        except Exception as exc:
            logger.exception("Unable to retrieve scan history.")

            raise HTTPException(
                status_code=500,
                detail="Unable to retrieve scan history."
            ) from exc


scanner_service = ScannerService()
