
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.dependencies import get_current_customer
from app.integrations.firebase_admin import get_firestore_client

router = APIRouter(
    prefix="/support",
    tags=["Customer Support"]
)


class SupportTicketRequest(BaseModel):
    subject: str = Field(
        min_length=3,
        max_length=150
    )

    message: str = Field(
        min_length=10,
        max_length=5000
    )

    category: str = Field(
        default="general",
        max_length=50
    )


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
async def create_support_ticket(
    request: SupportTicketRequest,
    current_user: dict = Depends(get_current_customer)
):
    """Create a private support ticket for the authenticated user."""

    db = get_firestore_client()

    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Support database is unavailable."
        )

    ticket_id = str(uuid4())

    ticket_data = {
        "ticket_id": ticket_id,
        "owner_uid": current_user["uid"],
        "owner_email": current_user.get("email"),
        "owner_name": current_user.get("name"),
        "subject": request.subject.strip(),
        "message": request.message.strip(),
        "category": request.category.strip().lower(),
        "status": "open",
        "created_at": datetime.now(timezone.utc).isoformat()
    }

    if not ticket_data["subject"] or not ticket_data["message"]:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Subject and message cannot be empty."
        )

    try:
        db.collection("support_tickets").document(ticket_id).set(
            ticket_data
        )

        return {
            "success": True,
            "message": "Support ticket created successfully.",
            "ticket": ticket_data
        }

    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to create support ticket."
        ) from exc


@router.get("/tickets")
async def get_my_support_tickets(
    current_user: dict = Depends(get_current_customer)
):
    """Retrieve only the authenticated user's support tickets."""

    db = get_firestore_client()

    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Support database is unavailable."
        )

    try:
        documents = db.collection("support_tickets").where(
            "owner_uid",
            "==",
            current_user["uid"]
        ).stream()

        tickets = []

        for document in documents:
            ticket = document.to_dict()
            ticket["ticket_id"] = document.id
            tickets.append(ticket)

        return {
            "success": True,
            "count": len(tickets),
            "tickets": tickets
        }

    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to retrieve support tickets."
        ) from exc


@router.get("/status")
async def support_status():
    """Check the support API status."""

    return {
        "success": True,
        "module": "Customer Support",
        "api_status": "ready"
    }
