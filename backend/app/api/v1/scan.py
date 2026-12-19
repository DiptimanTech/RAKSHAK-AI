
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, HttpUrl

from app.dependencies import get_current_customer
from app.services.scanner_service import scanner_service

router = APIRouter(
    prefix="/scan",
    tags=["Security Scanner"]
)


class URLScanRequest(BaseModel):
    url: HttpUrl


@router.post("/url", status_code=status.HTTP_202_ACCEPTED)
async def scan_url(
    request: URLScanRequest,
    current_user: dict = Depends(get_current_customer)
):
    """Analyze a URL using AI and threat-intelligence providers."""

    return await scanner_service.scan_url(
        url=str(request.url),
        owner_uid=current_user["uid"],
        scan_type="url",
        user_role=current_user.get("role", "customer"),
        org_id=current_user.get("org_id"),
    )


@router.get("/history")
async def get_scan_history(
    current_user: dict = Depends(get_current_customer)
):
    """Retrieve only the authenticated user's scan history."""

    return scanner_service.get_scan_history(
        owner_uid=current_user["uid"]
    )


@router.get("/safety-score")
async def get_my_safety_score(current_user: dict = Depends(get_current_customer)):
    """Return only the authenticated user's server-calculated attack score."""

    from app.services.attack_event_service import AttackEventService

    org_id = current_user.get("org_id") if current_user.get("role") == "employee" else None
    return {
        "success": True,
        "score": AttackEventService().get_member_summary(
            current_user["uid"],
            org_id=org_id,
            personal_only=current_user.get("role") != "employee",
        ),
    }


@router.get("/status")
async def scan_status():
    """Check the scanner API status."""

    return {
        "success": True,
        "module": "Security Scanner",
        "api_status": "ready",
        "threat_analysis": "integrated",
        "providers": [
            "AI fallback system",
            "VirusTotal",
            "URLhaus"
        ]
    }
