
from fastapi import APIRouter, Depends

from app.dependencies import get_current_customer
from app.services.heatmap_service import heatmap_service

router = APIRouter(
    prefix="/heatmap",
    tags=["Cybercrime Heatmap"]
)


@router.get("/status")
async def heatmap_status(
    current_user: dict = Depends(get_current_customer)
):
    """Check the availability of the cybercrime heatmap module."""

    return heatmap_service.get_status()


@router.get("/summary")
async def get_heatmap_summary(
    current_user: dict = Depends(get_current_customer)
):
    """Retrieve aggregated cybercrime incident data."""

    return heatmap_service.get_summary()


