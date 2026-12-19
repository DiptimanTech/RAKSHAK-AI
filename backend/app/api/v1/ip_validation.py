from ipaddress import IPv6Address, ip_address
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.dependencies import get_current_customer
from app.integrations.abuseipdb import abuseipdb


router = APIRouter(prefix="/ip", tags=["IP Validation"])
REPORT_WINDOW_DAYS = 90
SUSPICIOUS_SCORE = 50


class IPValidationRequest(BaseModel):
    ip_address: str = Field(min_length=1, max_length=64)


class IPValidationResult(BaseModel):
    ip_address: str
    ip_version: Literal[4, 6]
    verdict: Literal["suspicious", "not_flagged"]
    abuse_confidence_score: int
    suspicious_threshold: int
    report_window_days: int
    total_reports: int | None = None
    last_reported_at: str | None = None
    country_code: str | None = None
    isp: str | None = None


@router.post("/validate", response_model=IPValidationResult, dependencies=[Depends(get_current_customer)])
async def validate_ip(request: IPValidationRequest) -> IPValidationResult:
    """Check the public reputation of a single address without contacting that address."""
    candidate = request.ip_address.strip()
    try:
        address = ip_address(candidate)
    except ValueError:
        raise HTTPException(422, detail="Enter a valid IPv4 or IPv6 address.") from None
    if "%" in candidate:
        raise HTTPException(422, detail="Enter an IPv6 address without an interface suffix.")
    if isinstance(address, IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    if not address.is_global or address.is_multicast or address.is_reserved:
        raise HTTPException(422, detail="Enter a public IP address. Private and reserved addresses cannot be checked.")

    try:
        report = await abuseipdb.check_ip(str(address), max_age_in_days=REPORT_WINDOW_DAYS)
    except RuntimeError as exc:
        cause = exc.__cause__
        if isinstance(cause, httpx.HTTPStatusError) and cause.response.status_code == 429:
            raise HTTPException(429, detail="The AbuseIPDB lookup limit was reached. Try again later.") from None
        raise HTTPException(503, detail="AbuseIPDB is unavailable. Try again later.") from None
    except (ValueError, AttributeError):
        raise HTTPException(502, detail="AbuseIPDB returned an invalid report.") from None

    score = report.get("abuse_confidence_score")
    if type(score) is not int or not 0 <= score <= 100 or report.get("is_public") is not True:
        raise HTTPException(502, detail="AbuseIPDB did not return a reputation score for this address.")

    return IPValidationResult(
        ip_address=str(address),
        ip_version=address.version,
        verdict="suspicious" if score >= SUSPICIOUS_SCORE else "not_flagged",
        abuse_confidence_score=score,
        suspicious_threshold=SUSPICIOUS_SCORE,
        report_window_days=REPORT_WINDOW_DAYS,
        total_reports=report.get("total_reports"),
        last_reported_at=report.get("last_reported_at"),
        country_code=report.get("country_code"),
        isp=report.get("isp"),
    )
