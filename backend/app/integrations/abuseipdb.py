
import ipaddress
import logging
import os
from pathlib import Path

import httpx
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[3]
load_dotenv(PROJECT_ROOT / "backend" / ".env")

ABUSEIPDB_BASE_URL = "https://api.abuseipdb.com/api/v2"


class AbuseIPDBIntegration:
    """Integration with the AbuseIPDB IP reputation API."""

    def __init__(self):
        self.api_key = os.getenv("ABUSEIPDB_API_KEY")

        if not self.api_key:
            logger.warning("AbuseIPDB API key is not configured.")

        self.headers = {
            "Key": self.api_key or "",
            "Accept": "application/json",
        }

        self.timeout = 20.0

    async def check_ip(
        self,
        ip_address: str,
        max_age_in_days: int = 90,
    ):
        """Check an IP address against AbuseIPDB."""

        if not self.api_key:
            raise RuntimeError("AbuseIPDB API key is not configured.")

        try:
            validated_ip = str(ipaddress.ip_address(ip_address.strip()))
        except (ValueError, AttributeError):
            raise ValueError("A valid IPv4 or IPv6 address is required.")

        if not isinstance(max_age_in_days, int) or not 1 <= max_age_in_days <= 365:
            raise ValueError("max_age_in_days must be between 1 and 365.")

        params = {
            "ipAddress": validated_ip,
            "maxAgeInDays": max_age_in_days,
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.get(
                    f"{ABUSEIPDB_BASE_URL}/check",
                    headers=self.headers,
                    params=params,
                )

                response.raise_for_status()
                result = response.json()
                data = result.get("data", {})

                return {
                    "success": True,
                    "provider": "AbuseIPDB",
                    "ip_address": data.get("ipAddress", validated_ip),
                    "is_public": data.get("isPublic"),
                    "is_whitelisted": data.get("isWhitelisted"),
                    "abuse_confidence_score": data.get(
                        "abuseConfidenceScore"
                    ),
                    "country_code": data.get("countryCode"),
                    "usage_type": data.get("usageType"),
                    "isp": data.get("isp"),
                    "domain": data.get("domain"),
                    "total_reports": data.get("totalReports"),
                    "last_reported_at": data.get("lastReportedAt"),
                }

        except httpx.HTTPStatusError as exc:
            logger.error(
                "AbuseIPDB request failed with HTTP status %s.",
                exc.response.status_code,
            )
            raise RuntimeError(
                "AbuseIPDB rejected the IP reputation request."
            ) from exc

        except httpx.RequestError as exc:
            logger.exception("Unable to connect to AbuseIPDB.")
            raise RuntimeError(
                "Unable to connect to AbuseIPDB."
            ) from exc


abuseipdb = AbuseIPDBIntegration()
