
import asyncio
import logging
import os
from base64 import urlsafe_b64encode

import httpx
from dotenv import load_dotenv

from pathlib import Path
from typing import BinaryIO

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[3]

load_dotenv(PROJECT_ROOT / "backend" / ".env")

VIRUSTOTAL_BASE_URL = "https://www.virustotal.com/api/v3"
# Use the large-file endpoint at the documented boundary as well.
DIRECT_UPLOAD_LIMIT = 32_000_000
URL_ANALYSIS_TIMEOUT = 30.0
# Keep lookups bounded: report lookup, submission, and up to two status checks.
URL_ANALYSIS_POLL_DELAYS = (5, 15)


class VirusTotalFileError(RuntimeError):
    """A file scan could not be completed by the provider."""


class VirusTotalIntegration:
    """Integration with the VirusTotal threat intelligence API."""

    def __init__(self):
        self.api_key = os.getenv("VIRUSTOTAL_API_KEY")

        if not self.api_key:
            logger.warning(
                "VirusTotal API key is not configured."
            )

        self.headers = {
            "x-apikey": self.api_key or "",
            "Accept": "application/json"
        }

        self.timeout = 20.0

    def scan_file(self, file: BinaryIO, filename: str, size_bytes: int, sha256: str) -> dict:
        """Return a known report or stream the file to VirusTotal from a worker thread."""
        if not self.api_key:
            raise VirusTotalFileError("VirusTotal file scanning is not configured.")

        endpoint = f"{VIRUSTOTAL_BASE_URL}/files"
        try:
            with httpx.Client(headers=self.headers, timeout=120.0, follow_redirects=False) as client:
                report = client.get(f"{endpoint}/{sha256}", timeout=self.timeout)
                if report.status_code != 404:
                    report.raise_for_status()
                    stats = report.json()["data"]["attributes"].get("last_analysis_stats")
                    return {"status": "report_found", "stats": stats or {}}

                upload_url = endpoint
                if size_bytes >= DIRECT_UPLOAD_LIMIT:
                    ticket = client.get(f"{endpoint}/upload_url", timeout=self.timeout)
                    ticket.raise_for_status()
                    url = httpx.URL(ticket.json()["data"])
                    if (
                        url.host != "www.virustotal.com"
                        or url.scheme not in {"http", "https"}
                        or url.port is not None
                        or url.userinfo
                    ):
                        raise VirusTotalFileError("VirusTotal returned an invalid file upload URL.")
                    # Some upload tickets use HTTP in the API response. Send the key and file over TLS.
                    upload_url = url.copy_with(scheme="https")

                file.seek(0)
                response = client.post(upload_url, files={"file": (filename, file, "application/octet-stream")})
                response.raise_for_status()
                return {"status": "submitted", "analysis_id": response.json()["data"]["id"]}
        except httpx.HTTPStatusError as exc:
            logger.warning("VirusTotal file request failed (%s).", exc.response.status_code)
            if exc.response.status_code == 429:
                raise VirusTotalFileError("VirusTotal's request limit was reached. Try again later.") from exc
            raise VirusTotalFileError("VirusTotal could not process the file. Try again later.") from exc
        except httpx.TimeoutException as exc:
            raise VirusTotalFileError("VirusTotal timed out. Try again later.") from exc
        except (httpx.RequestError, httpx.InvalidURL, ValueError, KeyError, TypeError) as exc:
            raise VirusTotalFileError("VirusTotal file scanning is temporarily unavailable.") from exc

    async def scan_url(self, url: str):
        """Return an existing URL report or wait briefly for a new analysis."""

        if not self.api_key:
            raise RuntimeError(
                "VirusTotal API key is not configured."
            )

        if not url or not url.strip():
            raise ValueError("URL cannot be empty.")

        url = url.strip()
        url_id = urlsafe_b64encode(url.encode("utf-8")).decode("ascii").rstrip("=")
        analysis_id = None

        try:
            async with asyncio.timeout(URL_ANALYSIS_TIMEOUT):
                async with httpx.AsyncClient(headers=self.headers, timeout=self.timeout) as client:
                    report = await client.get(f"{VIRUSTOTAL_BASE_URL}/urls/{url_id}")
                    if report.status_code != 404:
                        report.raise_for_status()
                        stats = report.json()["data"]["attributes"].get("last_analysis_stats")
                        if isinstance(stats, dict) and stats:
                            return {
                                "success": True,
                                "status": "completed",
                                "stats": stats,
                                "provider": "VirusTotal",
                            }

                    response = await client.post(f"{VIRUSTOTAL_BASE_URL}/urls", data={"url": url})
                    response.raise_for_status()
                    analysis_id = response.json()["data"]["id"]

                for delay in URL_ANALYSIS_POLL_DELAYS:
                    await asyncio.sleep(delay)
                    analysis = await self.get_analysis(analysis_id)
                    if analysis["status"] == "completed":
                        return analysis

        except TimeoutError:
            logger.info("VirusTotal URL analysis exceeded the wait limit.")

        except httpx.HTTPStatusError as exc:
            logger.error(
                "VirusTotal URL request failed: %s",
                exc.response.status_code
            )
            raise RuntimeError(
                "VirusTotal rejected the URL scan request."
            ) from exc

        except httpx.RequestError as exc:
            logger.exception(
                "VirusTotal connection failed."
            )
            raise RuntimeError(
                "Unable to connect to VirusTotal."
            ) from exc

        return {
            "success": False,
            "analysis_id": analysis_id,
            "status": "report_not_ready" if analysis_id else "timed_out",
            "provider": "VirusTotal",
        }

    async def get_analysis(self, analysis_id: str):
        """Retrieve the results of a VirusTotal URL analysis."""

        if not self.api_key:
            raise RuntimeError(
                "VirusTotal API key is not configured."
            )

        if not analysis_id:
            raise ValueError("Analysis ID cannot be empty.")

        try:
            async with httpx.AsyncClient(
                timeout=self.timeout
            ) as client:

                response = await client.get(
                    f"{VIRUSTOTAL_BASE_URL}/analyses/{analysis_id}",
                    headers=self.headers
                )

                response.raise_for_status()

                result = response.json()
                attributes = result["data"]["attributes"]

                stats = attributes.get(
                    "stats",
                    {}
                )

                return {
                    "success": True,
                    "analysis_id": analysis_id,
                    "status": attributes.get("status"),
                    "stats": stats,
                    "provider": "VirusTotal"
                }

        except httpx.HTTPStatusError as exc:
            logger.error(
                "VirusTotal analysis retrieval failed: %s",
                exc.response.status_code
            )
            raise RuntimeError(
                "Unable to retrieve VirusTotal analysis."
            ) from exc

        except httpx.RequestError as exc:
            logger.exception(
                "VirusTotal connection failed."
            )
            raise RuntimeError(
                "Unable to connect to VirusTotal."
            ) from exc


virustotal = VirusTotalIntegration()
