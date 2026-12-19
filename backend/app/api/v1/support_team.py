from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from firebase_admin import firestore
from pydantic import BaseModel, Field

from app.dependencies import get_current_support
from app.integrations.firebase_admin import get_firestore_client

router = APIRouter(prefix="/support-team", tags=["Support team"])

TicketStatus = Literal["open", "in_progress", "waiting_on_user", "resolved", "closed"]
SosAlertStatus = Literal["new", "acknowledged", "in_progress", "resolved", "cancelled"]


class SupportTicketUpdateRequest(BaseModel):
    status: TicketStatus | None = None
    assigned: bool | None = None


class SupportTicketReplyRequest(BaseModel):
    message: str = Field(min_length=1, max_length=5000)


class SupportSosAlertUpdateRequest(BaseModel):
    status: SosAlertStatus | None = None
    assigned: bool | None = None


class SupportSosUpdateRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


def _support_assignee(current_user: dict) -> str:
    return current_user.get("email") or current_user.get("name") or current_user["uid"]


def _require_database():
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Support database is unavailable.")
    return db


@router.get("/me")
async def get_support_profile(support_user: dict = Depends(get_current_support)):
    return {
        "success": True,
        "support": {
            "uid": support_user["uid"],
            "email": support_user.get("email"),
            "name": support_user.get("name"),
        },
    }


@router.get("/tickets")
async def get_support_queue(
    ticket_status: str | None = Query(default=None, alias="status", max_length=30),
    support_user: dict = Depends(get_current_support),
):
    del support_user
    allowed_statuses = {"open", "in_progress", "waiting_on_user", "resolved", "closed"}
    if ticket_status and ticket_status not in allowed_statuses:
        raise HTTPException(status_code=422, detail="Unknown ticket status.")

    try:
        tickets = []
        for document in _require_database().collection("support_tickets").stream():
            ticket = document.to_dict() or {}
            ticket["ticket_id"] = document.id
            ticket.setdefault("status", "open")
            if ticket_status is None or ticket["status"] == ticket_status:
                tickets.append(ticket)
        # Oldest active request first gives the team a clear FIFO work queue.
        tickets.sort(key=lambda item: item.get("created_at", ""))
        return {"success": True, "count": len(tickets), "tickets": tickets}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve the support queue.") from exc


@router.get("/sos-alerts")
async def get_support_sos_alerts(support_user: dict = Depends(get_current_support)):
    """Return SOS alerts to authenticated support-team members."""

    del support_user
    try:
        alerts = []
        for document in _require_database().collection("sos_alerts").stream():
            alert = document.to_dict() or {}
            alert["alert_id"] = document.id
            if alert.get("status") == "created":
                alert["status"] = "new"
            alert.setdefault("status", "new")
            alerts.append(alert)
        alerts.sort(key=lambda item: str(item.get("created_at", "")))
        return {"success": True, "count": len(alerts), "alerts": alerts}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve the SOS queue.") from exc


@router.patch("/sos-alerts/{alert_id}")
async def update_support_sos_alert(
    alert_id: str,
    request: SupportSosAlertUpdateRequest,
    support_user: dict = Depends(get_current_support),
):
    changes = request.model_dump(exclude_unset=True)
    if changes.get("status") is None:
        changes.pop("status", None)
    if changes.get("assigned") is None:
        changes.pop("assigned", None)
    if not changes:
        raise HTTPException(status_code=422, detail="Provide an alert status or assignment change.")
    if changes.get("assigned") is False and "status" in changes:
        raise HTTPException(status_code=422, detail="Release the alert separately from changing its status.")

    db = _require_database()
    alert_ref = db.collection("sos_alerts").document(alert_id)
    now = datetime.now(timezone.utc).isoformat()
    uid = support_user["uid"]

    @firestore.transactional
    def apply_update(transaction):
        snapshot = alert_ref.get(transaction=transaction)
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="SOS alert not found.")
        alert = snapshot.to_dict() or {}
        assigned_uid = alert.get("assigned_uid")
        if assigned_uid and assigned_uid != uid:
            raise HTTPException(status_code=409, detail="This SOS alert is assigned to another support agent.")

        updates = {"updated_at": now, "updated_by": uid}
        if changes.get("assigned") is True:
            updates.update({"assigned_uid": uid, "assigned_to": _support_assignee(support_user)})
            if alert.get("status") in {None, "created", "new"}:
                updates["status"] = "acknowledged"
        elif changes.get("assigned") is False:
            if assigned_uid != uid:
                raise HTTPException(status_code=409, detail="You can only release an SOS alert assigned to you.")
            updates.update({"assigned_uid": None, "assigned_to": None})

        if "status" in changes:
            if not assigned_uid:
                updates.update({"assigned_uid": uid, "assigned_to": _support_assignee(support_user)})
            updates["status"] = changes["status"]

        transaction.update(alert_ref, updates)
        return updates

    try:
        updates = apply_update(db.transaction())
        return {"success": True, "message": "SOS alert updated.", "alert_id": alert_id, "alert": updates}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the SOS alert.") from exc


@router.post("/sos-alerts/{alert_id}/updates", status_code=status.HTTP_201_CREATED)
async def add_support_sos_update(
    alert_id: str,
    request: SupportSosUpdateRequest,
    support_user: dict = Depends(get_current_support),
):
    message = request.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail="Update note cannot be empty.")

    db = _require_database()
    alert_ref = db.collection("sos_alerts").document(alert_id)
    now = datetime.now(timezone.utc).isoformat()
    uid = support_user["uid"]
    update = {
        "update_id": uuid4().hex,
        "message": message,
        "support_uid": uid,
        "support_email": support_user.get("email"),
        "created_at": now,
    }

    @firestore.transactional
    def save_update(transaction):
        snapshot = alert_ref.get(transaction=transaction)
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="SOS alert not found.")
        alert = snapshot.to_dict() or {}
        assigned_uid = alert.get("assigned_uid")
        if assigned_uid and assigned_uid != uid:
            raise HTTPException(status_code=409, detail="This SOS alert is assigned to another support agent.")
        transaction.update(alert_ref, {
            "support_updates": firestore.ArrayUnion([update]),
            "assigned_uid": uid,
            "assigned_to": _support_assignee(support_user),
            "updated_at": now,
            "updated_by": uid,
        })

    try:
        save_update(db.transaction())
        return {"success": True, "message": "Internal SOS update added.", "update": update}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to add the SOS update.") from exc


@router.patch("/tickets/{ticket_id}")
async def update_support_ticket(
    ticket_id: str,
    request: SupportTicketUpdateRequest,
    support_user: dict = Depends(get_current_support),
):
    changes = request.model_dump(exclude_unset=True)
    if changes.get("status") is None:
        changes.pop("status", None)
    if changes.get("assigned") is None:
        changes.pop("assigned", None)
    if not changes:
        raise HTTPException(status_code=422, detail="Provide a ticket status or assignment change.")
    if changes.get("assigned") is False and "status" in changes:
        raise HTTPException(status_code=422, detail="Release the ticket separately from changing its status.")

    db = _require_database()
    ticket_ref = db.collection("support_tickets").document(ticket_id)
    now = datetime.now(timezone.utc).isoformat()
    uid = support_user["uid"]

    @firestore.transactional
    def apply_update(transaction):
        snapshot = ticket_ref.get(transaction=transaction)
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Support ticket not found.")
        ticket = snapshot.to_dict() or {}
        assigned_uid = ticket.get("assigned_uid")
        if assigned_uid and assigned_uid != uid:
            raise HTTPException(status_code=409, detail="This ticket is assigned to another support agent.")

        updates = {"updated_at": now, "updated_by": uid}
        if changes.get("assigned") is True:
            updates.update({"assigned_uid": uid, "assigned_to": _support_assignee(support_user)})
        elif changes.get("assigned") is False:
            if assigned_uid != uid:
                raise HTTPException(status_code=409, detail="You can only release a ticket assigned to you.")
            updates.update({"assigned_uid": None, "assigned_to": None})

        if "status" in changes:
            if not assigned_uid:
                updates.update({"assigned_uid": uid, "assigned_to": _support_assignee(support_user)})
            updates["status"] = changes["status"]

        transaction.update(ticket_ref, updates)
        return updates

    try:
        updates = apply_update(db.transaction())
        return {"success": True, "message": "Ticket updated.", "ticket_id": ticket_id, "ticket": updates}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the support ticket.") from exc


@router.post("/tickets/{ticket_id}/replies", status_code=status.HTTP_201_CREATED)
async def reply_to_support_ticket(
    ticket_id: str,
    request: SupportTicketReplyRequest,
    support_user: dict = Depends(get_current_support),
):
    message = request.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail="Reply cannot be empty.")

    db = _require_database()
    ticket_ref = db.collection("support_tickets").document(ticket_id)
    now = datetime.now(timezone.utc).isoformat()
    uid = support_user["uid"]
    reply = {
        "reply_id": uuid4().hex,
        "message": message,
        "support_uid": uid,
        "support_email": support_user.get("email"),
        "created_at": now,
    }

    @firestore.transactional
    def save_reply(transaction):
        snapshot = ticket_ref.get(transaction=transaction)
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Support ticket not found.")
        ticket = snapshot.to_dict() or {}
        assigned_uid = ticket.get("assigned_uid")
        if assigned_uid and assigned_uid != uid:
            raise HTTPException(status_code=409, detail="This ticket is assigned to another support agent.")
        transaction.update(ticket_ref, {
            "replies": firestore.ArrayUnion([reply]),
            "status": "waiting_on_user",
            "assigned_uid": uid,
            "assigned_to": _support_assignee(support_user),
            "updated_at": now,
            "updated_by": uid,
        })

    try:
        save_reply(db.transaction())
        return {"success": True, "message": "Reply added to the ticket.", "reply": reply}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to add the support reply.") from exc
