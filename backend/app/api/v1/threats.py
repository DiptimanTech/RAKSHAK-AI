
from fastapi import APIRouter, Depends

from app.dependencies import get_current_customer
from app.services.threat_intel_service import threat_intel_service

router = APIRouter(
    prefix="/threats",
    tags=["Threat Intelligence"]
)


@router.get("/status")
async def threats_status():
    """Check the threat intelligence API status."""

    return threat_intel_service.get_status()


@router.get("/latest")
async def get_latest_threats(
    limit: int = 20,
    current_user: dict = Depends(get_current_customer)
):
    """Retrieve recent threat intelligence records."""

    return threat_intel_service.get_latest_threats(limit)


@router.get("/{threat_id}")
async def get_threat_details(
    threat_id: str,
    current_user: dict = Depends(get_current_customer)
):
    """Retrieve a specific threat intelligence record."""

    return threat_intel_service.get_threat_details(threat_id)
