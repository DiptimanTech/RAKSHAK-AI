
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, HttpUrl

from app.dependencies import get_current_customer
from app.services.scanner_service import scanner_service

router = APIRouter(
    prefix="/qr",
    tags=["QR Code"]
)


class QRCodeAnalysisRequest(BaseModel):
    url: HttpUrl = Field(
        description="HTTP or HTTPS destination decoded from a QR code."
    )


@router.post("/analyze")
async def analyze_qr_destination(
    request: QRCodeAnalysisRequest,
    current_user: dict = Depends(get_current_customer),
):
    """Analyze a decoded QR destination without opening it."""

    return await scanner_service.scan_url(
        url=str(request.url),
        owner_uid=current_user["uid"],
        scan_type="qr",
        user_role=current_user.get("role", "customer"),
        org_id=current_user.get("org_id"),
    )


@router.get("/status")
async def qr_status():
    """Check QR code module availability."""

    return {
        "success": True,
        "module": "QR Code Analysis",
        "status": "ready"
    }


