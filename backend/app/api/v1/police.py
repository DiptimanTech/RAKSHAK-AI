
import logging

from fastapi import APIRouter, HTTPException, Query

from app.services.police_service import PoliceService


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/police",
    tags=["Police Locator"]
)

police_service = PoliceService()


@router.get("/nearby")
async def get_nearby_police_stations(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    radius: int = Query(default=5000, ge=100, le=20000)
):
    """
    Find nearby police stations mapped in OpenStreetMap.
    """

    try:
        return await police_service.get_nearby_stations(
            latitude=latitude,
            longitude=longitude,
            radius=radius
        )

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error)
        )

    except RuntimeError:
        logger.exception("Police station search failed")

        raise HTTPException(
            status_code=503,
            detail="Police location service is temporarily unavailable."
        )

    except Exception:
        logger.exception("Unexpected police locator error")

        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve police station information."
        )


@router.get("/geocode")
async def geocode_address(
    address: str = Query(..., min_length=3, max_length=300)
):
    """
    Convert a selected address into geographic coordinates.
    """

    try:
        return await police_service.search_address(address)

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error)
        )

    except RuntimeError:
        logger.exception("Address lookup failed")

        raise HTTPException(
            status_code=503,
            detail="Address lookup service is temporarily unavailable."
        )

    except Exception:
        logger.exception("Unexpected geocoding error")

        raise HTTPException(
            status_code=500,
            detail="Unable to process the address."
        )
