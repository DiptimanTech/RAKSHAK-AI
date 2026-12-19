
import logging

from app.integrations.firebase_admin import get_firestore_client

logger = logging.getLogger(__name__)


class HeatmapService:
    """Read administrator-managed regional threat heatmap entries."""

    COLLECTION_NAME = "threat_heatmap_regions"

    def get_status(self) -> dict:
        return {
            "success": True,
            "module": "Cybercrime Heatmap",
            "status": "ready",
            "data_source": self.COLLECTION_NAME
        }

    def get_summary(self) -> dict:
        db = get_firestore_client()

        if db is None:
            return {
                "success": False,
                "message": "Heatmap database is unavailable.",
                "total_incidents": 0,
                "regions": [],
                "data_status": "unavailable"
            }

        try:
            regions = []
            for document in db.collection(self.COLLECTION_NAME).stream():
                region = document.to_dict() or {}
                region["region_id"] = document.id
                regions.append(region)

            regions.sort(
                key=lambda region: (
                    region.get("severity") != "critical",
                    -int(region.get("reported_cases", 0)),
                    region.get("region", "").casefold(),
                )
            )
            total_incidents = sum(int(region.get("reported_cases", 0)) for region in regions)

            return {
                "success": True,
                "message": "Administrator-managed threat heatmap retrieved successfully.",
                "total_incidents": total_incidents,
                "regions": regions,
                "data_status": "available" if regions else "empty"
            }

        except Exception:
            logger.exception("Failed to retrieve heatmap summary.")

            return {
                "success": False,
                "message": "Unable to retrieve heatmap data.",
                "total_incidents": 0,
                "regions": [],
                "data_status": "error"
            }


heatmap_service = HeatmapService()
