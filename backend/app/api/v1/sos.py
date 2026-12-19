
import logging
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from app.dependencies import get_current_customer
from app.services.sos_service import SOSService
from app.services.notification_service import NotificationService

logger = logging.getLogger(__name__)


def send_support_alert_background(alert_id: str) -> None:
    try:
        NotificationService().send_support_team_alert(alert_id)
    except Exception:
        logger.exception("Unable to start SOS support notification for alert %s.", alert_id)

router = APIRouter(prefix="/sos", tags=["SOS"])

# Request schema
class SOSCreateRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: Optional[float] = Field(default=None, ge=0, le=100000)
    emergency_type: str = "general"
    message: Optional[str] = Field(default=None, max_length=1000)
    contact_phone: Optional[str] = Field(default=None, max_length=24)
    location_source: Literal["device", "address"] = "device"
    location_label: Optional[str] = Field(default=None, max_length=300)


# Reuse the shared customer dependency so admin sessions cannot use SOS routes.
async def verify_user(current_user: dict = Depends(get_current_customer)):
    return current_user


# Create SOS alert
@router.post("/create")
async def create_sos(
    request: SOSCreateRequest,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(verify_user),
):
    try:
        service = SOSService()

        result = service.create_sos(
            user_id=current_user["uid"],
            latitude=request.latitude,
            longitude=request.longitude,
            accuracy_m=request.accuracy_m,
            emergency_type=request.emergency_type,
            message=request.message,
            contact_phone=request.contact_phone,
            location_source=request.location_source,
            location_label=request.location_label,
            owner_email=current_user.get("email"),
            owner_name=current_user.get("name"),
        )
        background_tasks.add_task(send_support_alert_background, result["alert_id"])

        return result

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    except RuntimeError:
        logger.exception("SOS creation failed.")
        raise HTTPException(
            status_code=503,
            detail="Unable to save SOS alert."
        )


# Retrieve an SOS alert
@router.get("/{alert_id}")
async def get_sos(
    alert_id: str,
    current_user: dict = Depends(verify_user),
):
    try:
        service = SOSService()

        result = service.get_sos_alert(
            alert_id=alert_id,
            user_id=current_user["uid"],
        )

        if result is None:
            raise HTTPException(
                status_code=404,
                detail="SOS alert not found."
            )

        return result

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    except RuntimeError:
        logger.exception("SOS retrieval failed.")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve SOS alert."
        )


# Retrieve notification status
@router.get("/{alert_id}/notifications")
async def get_sos_notification_status(
    alert_id: str,
    current_user: dict = Depends(verify_user),
):
    try:
        service = NotificationService()

        result = service.get_notification_status(
            alert_id=alert_id,
            user_id=current_user["uid"],
        )

        if result is None:
            raise HTTPException(
                status_code=404,
                detail="SOS alert not found."
            )

        return result

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    except RuntimeError:
        logger.exception("Notification status retrieval failed.")
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve notification status."
        )
