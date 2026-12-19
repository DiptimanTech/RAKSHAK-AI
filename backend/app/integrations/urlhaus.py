
import logging
import os
from pathlib import Path
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[3]

load_dotenv(PROJECT_ROOT / "backend" / ".env")

URLHAUS_API_URL = "https://urlhaus-api.abuse.ch/v1/url/"


class URLhausIntegration:
    """Integration with the URLhaus malware URL database."""

    def __init__(self):
        self.api_key = os.getenv("URLHAUS_AUTH_KEY")
        self.timeout = 20.0

        if not self.api_key:
            logger.warning("URLhaus Auth-Key is not configured.")

    async def check_url(self, url: str):
        if not self.api_key:
            raise RuntimeError("URLhaus Auth-Key is not configured.")

        if not url or not url.strip():
            raise ValueError("URL cannot be empty.")

        url = url.strip()
        parsed_url = urlparse(url)

        if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
            raise ValueError("Please provide a valid HTTP or HTTPS URL.")

        headers = {
            "Auth-Key": self.api_key,
            "Accept": "application/json"
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    URLHAUS_API_URL,
                    headers=headers,
                    data={"url": url}
                )

                response.raise_for_status()
                result = response.json()

                query_status = result.get("query_status")

                if query_status == "no_results":
                    return {
                        "success": True,
                        "url": url,
                        "found": False,
                        "status": "not_listed",
                        "provider": "URLhaus"
                    }

                if query_status != "ok":
                    logger.warning(
                        "URLhaus returned query status: %s",
                        query_status
                    )
                    return {
                        "success": False,
                        "url": url,
                        "status": query_status,
                        "provider": "URLhaus"
                    }

                return {
                    "success": True,
                    "url": url,
                    "found": True,
                    "status": result.get("url_status"),
                    "threat": result.get("threat"),
                    "tags": result.get("tags", []),
                    "date_added": result.get("date_added"),
                    "last_online": result.get("last_online"),
                    "urlhaus_reference": result.get("urlhaus_reference"),
                    "provider": "URLhaus"
                }

        except httpx.HTTPStatusError as exc:
            logger.error(
                "URLhaus API returned HTTP %s",
                exc.response.status_code
            )
            raise RuntimeError("URLhaus rejected the API request.") from exc

        except httpx.RequestError as exc:
            logger.exception("Unable to connect to URLhaus.")
            raise RuntimeError("Unable to connect to URLhaus.") from exc


urlhaus = URLhausIntegration()
