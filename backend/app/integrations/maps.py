
import math
import os
import logging
from typing import Any

import httpx


logger = logging.getLogger(__name__)


class MapsIntegration:
    OVERPASS_URL = "https://overpass-api.de/api/interpreter"
    NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"

    def __init__(self):
        self.timeout = 35.0
        self.user_agent = os.getenv(
            "NOMINATIM_USER_AGENT",
            "Rakshaya-Safety-App/1.0"
        )

    @staticmethod
    def _validate_coordinates(latitude: float, longitude: float):
        if not -90 <= latitude <= 90:
            raise ValueError("Invalid latitude")

        if not -180 <= longitude <= 180:
            raise ValueError("Invalid longitude")

    @staticmethod
    def _calculate_distance(lat1, lon1, lat2, lon2):
        """Calculate distance between two coordinates in metres."""

        earth_radius = 6371000

        lat1, lon1, lat2, lon2 = map(
            math.radians,
            [lat1, lon1, lat2, lon2]
        )

        delta_lat = lat2 - lat1
        delta_lon = lon2 - lon1

        a = (
            math.sin(delta_lat / 2) ** 2
            + math.cos(lat1)
            * math.cos(lat2)
            * math.sin(delta_lon / 2) ** 2
        )

        return earth_radius * 2 * math.atan2(
            math.sqrt(a),
            math.sqrt(1 - a)
        )

    async def get_nearby_police_stations(
        self,
        latitude: float,
        longitude: float,
        radius: int = 5000
    ) -> list[dict[str, Any]]:

        self._validate_coordinates(latitude, longitude)

        if not 100 <= radius <= 20000:
            raise ValueError("Radius must be between 100 and 20000 metres")

        query = f"""
        [out:json][timeout:25];
        (
          node["amenity"="police"](around:{radius},{latitude},{longitude});
          way["amenity"="police"](around:{radius},{latitude},{longitude});
          relation["amenity"="police"](around:{radius},{latitude},{longitude});
        );
        out center tags;
        """

        try:
            async with httpx.AsyncClient(
                timeout=self.timeout,
                headers={"User-Agent": self.user_agent}
            ) as client:

                response = await client.post(
                    self.OVERPASS_URL,
                    data={"data": query}
                )

                response.raise_for_status()
                data = response.json()

        except (httpx.HTTPError, ValueError) as error:
            logger.exception("Overpass API request failed")
            raise RuntimeError(
                "Police station location service is temporarily unavailable"
            ) from error

        stations = []

        for element in data.get("elements", []):
            tags = element.get("tags", {})

            coordinates = element.get("center", element)

            station_lat = coordinates.get("lat")
            station_lon = coordinates.get("lon")

            if station_lat is None or station_lon is None:
                continue

            distance = self._calculate_distance(
                latitude,
                longitude,
                float(station_lat),
                float(station_lon)
            )

            stations.append({
                "osm_id": element.get("id"),
                "osm_type": element.get("type"),
                "name": tags.get("name", "Unnamed mapped police station"),
                "latitude": float(station_lat),
                "longitude": float(station_lon),
                "distance_m": round(distance),
                "address": {
                    "street": tags.get("addr:street"),
                    "city": tags.get("addr:city"),
                    "postcode": tags.get("addr:postcode"),
                    "full": tags.get("addr:full")
                },
                "phone": tags.get("phone"),
                "website": tags.get("website"),
                "opening_hours": tags.get("opening_hours"),
                "source": "OpenStreetMap",
                "verification_status": "unverified",
                "osm_url": (
                    f"https://www.openstreetmap.org/"
                    f"{element.get('type')}/{element.get('id')}"
                )
            })

        stations.sort(key=lambda item: item["distance_m"])

        return stations

    async def geocode_address(
        self,
        address: str
    ) -> dict[str, Any]:

        address = address.strip()

        if not address or len(address) > 300:
            raise ValueError("Enter a valid address")

        try:
            async with httpx.AsyncClient(
                timeout=self.timeout,
                headers={"User-Agent": self.user_agent}
            ) as client:

                response = await client.get(
                    self.NOMINATIM_URL,
                    params={
                        "q": address,
                        "format": "jsonv2",
                        "limit": 1
                    }
                )

                response.raise_for_status()
                results = response.json()

        except (httpx.HTTPError, ValueError) as error:
            logger.exception("Address geocoding failed")
            raise RuntimeError(
                "Address lookup is temporarily unavailable"
            ) from error

        if not results:
            return {
                "found": False,
                "message": "No matching address was found."
            }

        result = results[0]

        return {
            "found": True,
            "latitude": float(result["lat"]),
            "longitude": float(result["lon"]),
            "display_name": result.get("display_name")
        }
