
import logging
from typing import Any

from app.integrations.maps import MapsIntegration


logger = logging.getLogger(__name__)


class PoliceService:

    def __init__(self):
        self.maps = MapsIntegration()

    async def get_nearby_stations(
        self,
        latitude: float,
        longitude: float,
        radius: int = 5000
    ) -> dict[str, Any]:

        stations = await self.maps.get_nearby_police_stations(
            latitude=latitude,
            longitude=longitude,
            radius=radius
        )

        return {
            "success": True,
            "count": len(stations),
            "search_location": {
                "latitude": latitude,
                "longitude": longitude
            },
            "radius_m": radius,
            "source": "OpenStreetMap",
            "verification_notice": (
                "These are mapped locations, not confirmed "
                "operational police stations. Verify before visiting."
            ),
            "stations": stations
        }

    async def search_address(
        self,
        address: str
    ) -> dict[str, Any]:

        result = await self.maps.geocode_address(address)

        return result

    async def verify_station(
        self,
        osm_id: int,
        osm_type: str,
        verification_status: str
    ) -> dict[str, Any]:

        allowed_statuses = {
            "verified",
            "incorrect",
            "unverified"
        }

        if verification_status not in allowed_statuses:
            raise ValueError("Invalid verification status")

        if osm_type not in {"node", "way", "relation"}:
            raise ValueError("Invalid OpenStreetMap object type")

        if osm_id <= 0:
            raise ValueError("Invalid OpenStreetMap ID")

        # This records a verification submission response only.
        # Persistent verification records will be implemented
        # using Firestore in a later stage.

        return {
            "success": True,
            "osm_id": osm_id,
            "osm_type": osm_type,
            "verification_status": verification_status,
            "message": (
                "Verification submission received. "
                "It is not yet an official confirmation."
            )
        }
