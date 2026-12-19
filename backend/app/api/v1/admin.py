from datetime import datetime, timezone
from pathlib import Path
import secrets
import re
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from firebase_admin import auth, firestore
from pydantic import AnyHttpUrl, BaseModel, Field, field_validator

from app.config import settings
from app.dependencies import get_current_super_admin, get_current_user
from app.integrations.firebase_admin import get_firestore_client
from app.services.account_access_service import (
    access_document,
    ensure_account_access,
    update_profile_role,
)
from app.services.audit_service import audit_admin_mutation
from app.services.invitation_service import create_invitation_token, send_invitation_email

NEWS_MEDIA_DIR = Path(__file__).resolve().parents[3] / "media" / "news"
MAX_NEWS_IMAGE_BYTES = 5 * 1024 * 1024

router = APIRouter(
    prefix="/admin",
    tags=["Administration"],
    dependencies=[Depends(audit_admin_mutation)],
)


class OrganizationCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    first_admin_name: str = Field(min_length=2, max_length=120)
    first_admin_email: str = Field(min_length=6, max_length=254)

    @field_validator("name", "first_admin_name")
    @classmethod
    def trim_org_names(cls, value: str) -> str:
        return value.strip()

    @field_validator("first_admin_email")
    @classmethod
    def validate_org_admin_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address.")
        return value


@router.get("/organizations")
async def list_organizations(super_admin: dict = Depends(get_current_super_admin)):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Organization database is unavailable.")
    organizations = []
    for document in db.collection("organizations").stream():
        item = document.to_dict() or {}
        item.pop("member_uids", None)
        item["organization_id"] = document.id
        profiles = db.collection("account_access").where("org_id", "==", document.id).stream()
        counts = {"admins": 0, "employees": 0}
        for profile in profiles:
            role = (profile.to_dict() or {}).get("role")
            if role == "org_admin":
                counts["admins"] += 1
            elif role == "employee":
                counts["employees"] += 1
        organizations.append({**item, **counts})
    organizations.sort(key=lambda item: item.get("name", "").casefold())
    return {"success": True, "organizations": organizations, "requested_by": super_admin.get("uid")}


@router.post("/organizations", status_code=status.HTTP_201_CREATED)
async def create_organization(request: OrganizationCreateRequest, super_admin: dict = Depends(get_current_super_admin)):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Organization database is unavailable.")
    organization_id = uuid4().hex
    organization_ref = db.collection("organizations").document(organization_id)
    token, token_hash, expires_at = create_invitation_token()
    invite_ref = db.collection("organization_admin_invites").document(token_hash)
    now = datetime.now(timezone.utc).isoformat()
    try:
        batch = db.batch()
        batch.create(organization_ref, {
            "organization_id": organization_id,
            "name": request.name,
            "status": "active",
            "created_by": super_admin["uid"],
            "created_at": now,
            "updated_at": now,
            "member_uids": [],
        })
        batch.create(invite_ref, {
            "email": request.first_admin_email,
            "name": request.first_admin_name,
            "org_id": organization_id,
            "role": "org_admin",
            "created_by": super_admin["uid"],
            "created_at": now,
            "expires_at": expires_at,
            "used": False,
        })
        batch.commit()
        invitation_url = f"{settings.FRONTEND_URL.rstrip('/')}/organization/invite?token={token}"
        email_sent = await send_invitation_email(
            request.first_admin_email,
            f"Set up {request.name} in RAKSHAK AI",
            f"Hello {request.first_admin_name},\n\nYou have been invited to administer {request.name}. Sign in or create a RAKSHAK AI account with {request.first_admin_email}, then open this link to accept:\n\n{invitation_url}\n\nThis link expires in 24 hours and can be used once.",
        )
        result = {
            "success": True,
            "organization": {"organization_id": organization_id, "name": request.name, "status": "active"},
            "invitation_email_sent": email_sent,
            "invitation_expires_at": expires_at,
            "message": "Organization created and invitation email sent." if email_sent else "Organization created. Copy the one-time invitation link now; email delivery is unavailable.",
        }
        if not email_sent:
            result["invitation_url"] = invitation_url
        return result
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to create the organization and first-admin invitation.") from exc


async def require_admin(
    current_user: dict = Depends(get_current_user)
):
    """Allow access only to Firebase administrators."""

    if current_user.get("role") not in {"legacy_admin", "super_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access required."
        )

    return current_user


class TicketUpdateRequest(BaseModel):
    status: Literal["open", "in_progress", "waiting_on_user", "resolved", "closed"] | None = None
    assigned_to: str | None = Field(default=None, max_length=254)


class TicketReplyRequest(BaseModel):
    message: str = Field(min_length=1, max_length=5000)


class NewsArticleRequest(BaseModel):
    title: str = Field(min_length=5, max_length=180)
    summary: str = Field(min_length=10, max_length=500)
    content: str = Field(min_length=10, max_length=12000)
    category: str = Field(default="Digital safety", min_length=2, max_length=60)
    publisher: str = Field(default="RAKSHAK AI", min_length=2, max_length=100)
    original_url: AnyHttpUrl
    image_url: AnyHttpUrl | None = None
    status: Literal["draft", "published"] = "draft"


class HeatmapRegionRequest(BaseModel):
    region: str = Field(min_length=2, max_length=100)
    state: str = Field(min_length=2, max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    reported_cases: int = Field(ge=0, le=100_000_000)
    severity: Literal["critical", "watch"] = "watch"
    tags: list[str] = Field(min_length=1, max_length=8)
    description: str = Field(min_length=10, max_length=500)

    @field_validator("region", "state", "description")
    @classmethod
    def trim_text_fields(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, tags: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(tag.strip() for tag in tags if tag.strip()))
        if not cleaned or any(len(tag) > 45 for tag in cleaned):
            raise ValueError("Add between 1 and 8 threat tags, each 45 characters or fewer.")
        return cleaned


class ThreatIntelRequest(BaseModel):
    title: str = Field(min_length=5, max_length=180)
    threat_type: str = Field(min_length=2, max_length=80)
    severity: Literal["critical", "high", "medium", "low", "informational"] = "medium"
    summary: str = Field(min_length=10, max_length=500)
    description: str = Field(min_length=10, max_length=8000)
    indicators: list[str] = Field(default_factory=list, max_length=20)
    recommendations: list[str] = Field(default_factory=list, max_length=10)
    source: str = Field(default="RAKSHAK AI", min_length=2, max_length=120)
    source_url: AnyHttpUrl | None = None
    status: Literal["draft", "published"] = "draft"

    @field_validator("title", "threat_type", "summary", "description", "source")
    @classmethod
    def trim_threat_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned

    @field_validator("indicators", "recommendations")
    @classmethod
    def clean_threat_lists(cls, values: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(value.strip() for value in values if value.strip()))
        if any(len(value) > 500 for value in cleaned):
            raise ValueError("Each list item must be 500 characters or fewer.")
        return cleaned

@router.post("/news/image", status_code=status.HTTP_201_CREATED)
async def upload_managed_news_image(
    request: Request,
    image: UploadFile = File(...),
    admin_user: dict = Depends(require_admin),
):
    """Store a small, verified raster cover image for administrator news."""

    del admin_user
    data = await image.read(MAX_NEWS_IMAGE_BYTES + 1)
    await image.close()
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose an image to upload.")
    if len(data) > MAX_NEWS_IMAGE_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Cover images must be 5 MB or smaller.")

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        extension = "png"
    elif data.startswith(b"\xff\xd8\xff"):
        extension = "jpg"
    elif len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        extension = "webp"
    else:
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Use a JPEG, PNG, or WebP image.")

    filename = f"{uuid4().hex}.{extension}"
    try:
        NEWS_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        (NEWS_MEDIA_DIR / filename).write_bytes(data)
        image_url = f"{str(request.base_url).rstrip('/')}/media/news/{filename}"
        return {"success": True, "image_url": image_url}
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Unable to store the cover image.") from exc


@router.get("/me")
async def get_admin_profile(
    admin_user: dict = Depends(require_admin)
):
    """Return the authenticated administrator's profile."""

    return {
        "success": True,
        "message": "Administrator access verified.",
        "admin": admin_user
    }


@router.get("/dashboard")
async def get_admin_dashboard(
    admin_user: dict = Depends(require_admin)
):
    """Return counts for the administration overview."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Admin database is unavailable.")

    try:
        tickets = [doc.to_dict() or {} for doc in db.collection("support_tickets").stream()]
        articles = [doc.to_dict() or {} for doc in db.collection("managed_news").stream()]
        intel_records = [doc.to_dict() or {} for doc in db.collection("managed_threat_intelligence").stream()]
        total_users = 0
        active_uids: set[str] = set()
        active_sessions = db.collection("active_user_sessions").where(
            "expires_at", ">", datetime.now(timezone.utc)
        ).stream()
        for session in active_sessions:
            uid = (session.to_dict() or {}).get("uid")
            if uid:
                active_uids.add(uid)
        # This authenticated dashboard request is itself proof that the current admin is online.
        active_uids.add(admin_user["uid"])
        for firebase_user in auth.list_users().iterate_all():
            total_users += 1
        return {
            "success": True,
            "admin_uid": admin_user["uid"],
            "counts": {
                "open_tickets": sum(ticket.get("status", "open") not in {"resolved", "closed"} for ticket in tickets),
                "total_tickets": len(tickets),
                "total_users": total_users,
                "active_users": len(active_uids),
                "published_news": sum(article.get("status") == "published" for article in articles),
                "draft_news": sum(article.get("status") == "draft" for article in articles),
                "published_intel": sum(record.get("status") == "published" for record in intel_records),
                "draft_intel": sum(record.get("status") == "draft" for record in intel_records),
            },
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to load the admin dashboard.") from exc


@router.get("/tickets")
async def get_all_support_tickets(
    ticket_status: str | None = Query(default=None, alias="status", max_length=30),
    admin_user: dict = Depends(require_admin),
):
    """List customer support tickets for administrators."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Support database is unavailable.")
    allowed_statuses = {"open", "in_progress", "waiting_on_user", "resolved", "closed"}
    if ticket_status and ticket_status not in allowed_statuses:
        raise HTTPException(status_code=422, detail="Unknown ticket status.")

    try:
        tickets = []
        for document in db.collection("support_tickets").stream():
            ticket = document.to_dict() or {}
            ticket["ticket_id"] = document.id
            ticket.setdefault("status", "open")
            if ticket_status is None or ticket["status"] == ticket_status:
                tickets.append(ticket)
        tickets.sort(key=lambda item: item.get("created_at", ""), reverse=True)
        return {"success": True, "count": len(tickets), "tickets": tickets}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve support tickets.") from exc


@router.patch("/tickets/{ticket_id}")
async def update_support_ticket(
    ticket_id: str,
    request: TicketUpdateRequest,
    admin_user: dict = Depends(require_admin),
):
    """Update the status or assigned administrator on a ticket."""

    updates = request.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=422, detail="Provide a ticket status or assignee.")
    if "assigned_to" in updates:
        assignee = updates["assigned_to"]
        assignee = assignee.strip() if assignee else ""
        if not assignee:
            updates["assigned_to"] = None
            updates["assigned_uid"] = None
        else:
            try:
                assignee_user = auth.get_user_by_email(assignee) if "@" in assignee else auth.get_user(assignee)
            except auth.UserNotFoundError:
                raise HTTPException(status_code=422, detail="Choose an active administrator or support agent.") from None
            assignee_claims = assignee_user.custom_claims or {}
            if assignee_user.disabled or (assignee_claims.get("admin") is not True and assignee_claims.get("support") is not True):
                raise HTTPException(status_code=422, detail="Tickets can only be assigned to administrators or support agents.")
            updates["assigned_to"] = assignee_user.email or assignee_user.uid
            updates["assigned_uid"] = assignee_user.uid
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    updates["updated_by"] = admin_user["uid"]

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Support database is unavailable.")
    ticket_ref = db.collection("support_tickets").document(ticket_id)
    try:
        if not ticket_ref.get().exists:
            raise HTTPException(status_code=404, detail="Support ticket not found.")
        ticket_ref.update(updates)
        return {"success": True, "message": "Ticket updated.", "ticket_id": ticket_id}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update support ticket.") from exc


@router.post("/tickets/{ticket_id}/replies", status_code=status.HTTP_201_CREATED)
async def reply_to_support_ticket(
    ticket_id: str,
    request: TicketReplyRequest,
    admin_user: dict = Depends(require_admin),
):
    """Add a reply the customer can view in their Support Center."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Support database is unavailable.")
    ticket_ref = db.collection("support_tickets").document(ticket_id)
    reply = {
        "reply_id": uuid4().hex,
        "message": request.message.strip(),
        "admin_uid": admin_user["uid"],
        "admin_email": admin_user.get("email"),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if not reply["message"]:
        raise HTTPException(status_code=422, detail="Reply cannot be empty.")
    try:
        if not ticket_ref.get().exists:
            raise HTTPException(status_code=404, detail="Support ticket not found.")
        ticket_ref.update({
            "replies": firestore.ArrayUnion([reply]),
            "status": "waiting_on_user",
            "updated_at": reply["created_at"],
            "updated_by": admin_user["uid"],
        })
        return {"success": True, "message": "Reply added to the ticket.", "reply": reply}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to add the ticket reply.") from exc


def _threat_intel_record(request: ThreatIntelRequest, admin_uid: str, existing: dict | None = None) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    record = request.model_dump(mode="json")
    record["source_url"] = str(request.source_url) if request.source_url else None
    record["publisher"] = "RAKSHAK AI"
    record["source_kind"] = "admin"
    record["updated_at"] = now
    record["updated_by"] = admin_uid
    record["created_at"] = (existing or {}).get("created_at", now)
    record["created_by"] = (existing or {}).get("created_by", admin_uid)
    record["publication_date"] = (
        (existing or {}).get("publication_date") or now
        if request.status == "published"
        else None
    )
    return record


@router.get("/threat-intel")
async def get_managed_threat_intel(admin_user: dict = Depends(require_admin)):
    """List administrator-managed threat intelligence, including drafts."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Threat intelligence database is unavailable.")
    try:
        records = []
        for document in db.collection("managed_threat_intelligence").stream():
            record = document.to_dict() or {}
            record["threat_id"] = document.id
            records.append(record)
        records.sort(key=lambda item: item.get("updated_at", ""), reverse=True)
        return {"success": True, "count": len(records), "threats": records}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve managed threat intelligence.") from exc


@router.post("/threat-intel", status_code=status.HTTP_201_CREATED)
async def create_managed_threat_intel(
    request: ThreatIntelRequest,
    admin_user: dict = Depends(require_admin),
):
    """Create a threat intelligence record as a draft or publish it."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Threat intelligence database is unavailable.")
    threat_id = uuid4().hex
    try:
        record = _threat_intel_record(request, admin_user["uid"])
        db.collection("managed_threat_intelligence").document(threat_id).set(record)
        return {"success": True, "message": "Threat intelligence record saved.", "threat_id": threat_id, "threat": {**record, "threat_id": threat_id}}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to save the threat intelligence record.") from exc


@router.put("/threat-intel/{threat_id}")
async def update_managed_threat_intel(
    threat_id: str,
    request: ThreatIntelRequest,
    admin_user: dict = Depends(require_admin),
):
    """Update an administrator-managed threat intelligence record."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Threat intelligence database is unavailable.")
    threat_ref = db.collection("managed_threat_intelligence").document(threat_id)
    try:
        snapshot = threat_ref.get()
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Threat intelligence record not found.")
        record = _threat_intel_record(request, admin_user["uid"], snapshot.to_dict() or {})
        threat_ref.set(record)
        return {"success": True, "message": "Threat intelligence record updated.", "threat_id": threat_id, "threat": {**record, "threat_id": threat_id}}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the threat intelligence record.") from exc


@router.delete("/threat-intel/{threat_id}")
async def delete_managed_threat_intel(
    threat_id: str,
    admin_user: dict = Depends(require_admin),
):
    """Delete an administrator-managed threat intelligence record."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Threat intelligence database is unavailable.")
    threat_ref = db.collection("managed_threat_intelligence").document(threat_id)
    try:
        if not threat_ref.get().exists:
            raise HTTPException(status_code=404, detail="Threat intelligence record not found.")
        threat_ref.delete()
        return {"success": True, "message": "Threat intelligence record deleted."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to delete the threat intelligence record.") from exc


def _heatmap_region_record(request: HeatmapRegionRequest, admin_uid: str, existing: dict | None = None) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    region = request.model_dump()
    region.update({
        "created_at": (existing or {}).get("created_at", now),
        "updated_at": now,
        "created_by": (existing or {}).get("created_by", admin_uid),
        "updated_by": admin_uid,
    })
    return region


@router.get("/heatmap")
async def get_managed_heatmap_regions(admin_user: dict = Depends(require_admin)):
    """List the administrator-managed threat heatmap entries."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Heatmap database is unavailable.")
    try:
        regions = []
        for document in db.collection("threat_heatmap_regions").stream():
            region = document.to_dict() or {}
            region["region_id"] = document.id
            regions.append(region)
        regions.sort(key=lambda region: region.get("updated_at", ""), reverse=True)
        return {"success": True, "count": len(regions), "regions": regions}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve heatmap regions.") from exc


@router.post("/heatmap", status_code=status.HTTP_201_CREATED)
async def create_managed_heatmap_region(
    request: HeatmapRegionRequest,
    admin_user: dict = Depends(require_admin),
):
    """Create a regional threat heatmap entry."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Heatmap database is unavailable.")
    region_id = uuid4().hex
    try:
        region = _heatmap_region_record(request, admin_user["uid"])
        db.collection("threat_heatmap_regions").document(region_id).set(region)
        return {"success": True, "message": "Heatmap region added.", "region_id": region_id, "region": {**region, "region_id": region_id}}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to add the heatmap region.") from exc


@router.put("/heatmap/{region_id}")
async def update_managed_heatmap_region(
    region_id: str,
    request: HeatmapRegionRequest,
    admin_user: dict = Depends(require_admin),
):
    """Update an administrator-managed threat heatmap entry."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Heatmap database is unavailable.")
    region_ref = db.collection("threat_heatmap_regions").document(region_id)
    try:
        snapshot = region_ref.get()
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Heatmap region not found.")
        region = _heatmap_region_record(request, admin_user["uid"], snapshot.to_dict() or {})
        region_ref.set(region)
        return {"success": True, "message": "Heatmap region updated.", "region_id": region_id, "region": {**region, "region_id": region_id}}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the heatmap region.") from exc


@router.delete("/heatmap/{region_id}")
async def delete_managed_heatmap_region(
    region_id: str,
    admin_user: dict = Depends(require_admin),
):
    """Delete an administrator-managed threat heatmap entry."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Heatmap database is unavailable.")
    region_ref = db.collection("threat_heatmap_regions").document(region_id)
    try:
        if not region_ref.get().exists:
            raise HTTPException(status_code=404, detail="Heatmap region not found.")
        region_ref.delete()
        return {"success": True, "message": "Heatmap region deleted."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to delete the heatmap region.") from exc


@router.get("/news")
async def get_managed_news(admin_user: dict = Depends(require_admin)):
    """List administrator-managed news, including drafts."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="News database is unavailable.")
    try:
        articles = []
        for document in db.collection("managed_news").stream():
            article = document.to_dict() or {}
            article["news_id"] = document.id
            articles.append(article)
        articles.sort(key=lambda item: item.get("updated_at", ""), reverse=True)
        return {"success": True, "count": len(articles), "articles": articles}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve managed news.") from exc


def _news_record(request: NewsArticleRequest, admin_uid: str, existing: dict | None = None) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    article = request.model_dump(mode="json")
    article["original_url"] = str(request.original_url)
    article["image_url"] = str(request.image_url) if request.image_url else None
    article["updated_at"] = now
    article["updated_by"] = admin_uid
    article["created_at"] = (existing or {}).get("created_at", now)
    article["created_by"] = (existing or {}).get("created_by", admin_uid)
    article["publication_date"] = (
        (existing or {}).get("publication_date") or now
        if request.status == "published"
        else None
    )
    return article


@router.post("/news", status_code=status.HTTP_201_CREATED)
async def create_managed_news(
    request: NewsArticleRequest,
    admin_user: dict = Depends(require_admin),
):
    """Create a news item as a draft or publish it immediately."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="News database is unavailable.")
    news_id = uuid4().hex
    try:
        article = _news_record(request, admin_user["uid"])
        db.collection("managed_news").document(news_id).set(article)
        return {"success": True, "message": "News article saved.", "news_id": news_id, "article": article}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to save the news article.") from exc


@router.put("/news/{news_id}")
async def update_managed_news(
    news_id: str,
    request: NewsArticleRequest,
    admin_user: dict = Depends(require_admin),
):
    """Update an administrator-managed article."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="News database is unavailable.")
    news_ref = db.collection("managed_news").document(news_id)
    try:
        snapshot = news_ref.get()
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="News article not found.")
        article = _news_record(request, admin_user["uid"], snapshot.to_dict() or {})
        news_ref.set(article)
        return {"success": True, "message": "News article updated.", "news_id": news_id, "article": article}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the news article.") from exc


@router.delete("/news/{news_id}")
async def delete_managed_news(
    news_id: str,
    admin_user: dict = Depends(require_admin),
):
    """Delete an administrator-managed article."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="News database is unavailable.")
    news_ref = db.collection("managed_news").document(news_id)
    try:
        if not news_ref.get().exists:
            raise HTTPException(status_code=404, detail="News article not found.")
        news_ref.delete()
        return {"success": True, "message": "News article deleted."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to delete the news article.") from exc


@router.get("/users")
async def get_firebase_users(
    page_token: str | None = Query(default=None),
    page_size: int = Query(default=100, ge=1, le=1000),
    admin_user: dict = Depends(require_admin),
):
    """List Firebase accounts and their administrator or support role."""

    del admin_user
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Account database is unavailable.")
    try:
        page = auth.list_users(page_token=page_token, max_results=page_size)
        users = []
        for user in page.users:
            profile_snapshot = access_document(db, user.uid).get()
            profile = profile_snapshot.to_dict() or {}
            role = profile.get("role", "customer")
            users.append({
                "uid": user.uid,
                "email": user.email,
                "display_name": user.display_name,
                "disabled": user.disabled,
                "status": profile.get("status", "active"),
                "role": role,
                "admin": role in {"legacy_admin", "super_admin"},
                "support": role == "support",
                "email_verified": user.email_verified,
                "created_at": user.user_metadata.creation_timestamp if user.user_metadata else None,
            })
        return {"success": True, "users": users, "next_page_token": page.next_page_token}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve Firebase users.") from exc


class AdminRoleRequest(BaseModel):
    admin: bool


@router.patch("/users/{uid}/admin")
async def set_firebase_admin_role(
    uid: str,
    request: AdminRoleRequest,
    admin_user: dict = Depends(require_admin),
):
    """Grant or revoke the Firebase administrator claim."""

    if uid == admin_user["uid"] and not request.admin:
        raise HTTPException(status_code=400, detail="You cannot remove your own administrator access.")
    try:
        user = auth.get_user(uid)
        db = get_firestore_client()
        if db is None:
            raise HTTPException(status_code=503, detail="Account database is unavailable.")
        target_snapshot = access_document(db, uid).get()
        target = target_snapshot.to_dict() or {}
        if target.get("role") == "super_admin":
            raise HTTPException(status_code=403, detail="Super-administrator roles can only be changed through the protected bootstrap process.")
        if target.get("role") in {"org_admin", "employee"}:
            raise HTTPException(status_code=403, detail="Organization roles can only be changed in their organization workspace.")

        claims = dict(user.custom_claims or {})
        if request.admin:
            claims.pop("support", None)
            claims["admin"] = True
            role = "legacy_admin"
        else:
            claims.pop("admin", None)
            claims.pop("support", None)
            role = "customer"
        auth.set_custom_user_claims(uid, claims)
        update_profile_role(
            db,
            uid,
            role,
            email=user.email,
            display_name=user.display_name,
            status=target.get("status", "active"),
        )
        auth.revoke_refresh_tokens(uid)
        return {
            "success": True,
            "message": "Administrator role updated. The user must sign in again for the change to take effect.",
            "uid": uid,
            "admin": request.admin,
            "support": False,
        }
    except HTTPException:
        raise
    except auth.UserNotFoundError:
        raise HTTPException(status_code=404, detail="Firebase user not found.") from None
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the Firebase role.") from exc


class SupportRoleRequest(BaseModel):
    support: bool


class SupportAgentCreateRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@router.post("/support-agents", status_code=status.HTTP_201_CREATED)
async def create_support_agent(
    request: SupportAgentCreateRequest,
    admin_user: dict = Depends(require_admin),
):
    """Create a support-only Firebase account; the user sets their password by email."""

    del admin_user
    display_name = request.display_name.strip()
    email = request.email.strip().lower()
    if not display_name:
        raise HTTPException(status_code=422, detail="Enter the support member's name.")

    created_user = None
    try:
        created_user = auth.create_user(
            email=email,
            display_name=display_name,
            password=secrets.token_urlsafe(32),
            email_verified=False,
        )
        auth.set_custom_user_claims(created_user.uid, {"support": True})
        db = get_firestore_client()
        if db is None:
            raise RuntimeError("Account database is unavailable.")
        update_profile_role(db, created_user.uid, "support", email=email, display_name=display_name)
        return {
            "success": True,
            "message": "Support account created. Send the member a password setup email.",
            "user": {
                "uid": created_user.uid,
                "email": created_user.email,
                "display_name": created_user.display_name,
                "disabled": created_user.disabled,
                "admin": False,
                "support": True,
                "email_verified": created_user.email_verified,
                "created_at": created_user.user_metadata.creation_timestamp if created_user.user_metadata else None,
            },
        }
    except auth.EmailAlreadyExistsError:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Select that account below and change its role to Support team.",
        ) from None
    except Exception as exc:
        if created_user is not None:
            try:
                auth.delete_user(created_user.uid)
            except Exception:
                pass
        raise HTTPException(status_code=500, detail="Unable to create the support account.") from exc


@router.patch("/users/{uid}/support")
async def set_firebase_support_role(
    uid: str,
    request: SupportRoleRequest,
    admin_user: dict = Depends(require_admin),
):
    """Grant or revoke the ticket-only support-team role."""

    if uid == admin_user["uid"] and request.support:
        raise HTTPException(status_code=400, detail="You cannot replace your own administrator access with a support role.")
    try:
        user = auth.get_user(uid)
        db = get_firestore_client()
        if db is None:
            raise HTTPException(status_code=503, detail="Account database is unavailable.")
        target_snapshot = access_document(db, uid).get()
        target = target_snapshot.to_dict() or {}
        if target.get("role") == "super_admin":
            raise HTTPException(status_code=403, detail="Super-administrator roles cannot be changed through the support-role action.")
        if target.get("role") in {"org_admin", "employee"}:
            raise HTTPException(status_code=403, detail="Organization roles can only be changed in their organization workspace.")
        claims = dict(user.custom_claims or {})
        if request.support:
            claims.pop("admin", None)
            claims["support"] = True
        else:
            claims.pop("support", None)
            claims.pop("admin", None)
        role = "support" if request.support else "customer"
        auth.set_custom_user_claims(uid, claims)
        update_profile_role(
            db,
            uid,
            role,
            email=user.email,
            display_name=user.display_name,
            status=target.get("status", "active"),
        )
        auth.revoke_refresh_tokens(uid)
        return {
            "success": True,
            "message": "Support role updated. The user must sign in again for the change to take effect.",
            "uid": uid,
            "admin": False,
            "support": request.support,
        }
    except HTTPException:
        raise
    except auth.UserNotFoundError:
        raise HTTPException(status_code=404, detail="Firebase user not found.") from None
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to update the support role.") from exc


class AccountBlockRequest(BaseModel):
    blocked: bool


@router.patch("/users/{uid}/block")
async def set_account_blocked(
    uid: str,
    request: AccountBlockRequest,
    current_user: dict = Depends(get_current_user),
):
    """Block an account; super-admins may target anyone and org admins their own employees."""

    actor_role = current_user.get("role")
    if actor_role not in {"super_admin", "org_admin"}:
        raise HTTPException(status_code=403, detail="Account blocking is not permitted for this role.")
    if uid == current_user["uid"]:
        raise HTTPException(status_code=400, detail="You cannot block or unblock your own account.")

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Account database is unavailable.")

    try:
        try:
            target_auth_user = auth.get_user(uid)
        except auth.UserNotFoundError:
            raise HTTPException(status_code=404, detail="Account not found.") from None
        target_ref = access_document(db, uid)
        target_snapshot = target_ref.get()
        target_profile = target_snapshot.to_dict() if target_snapshot.exists else ensure_account_access(
            db,
            uid=uid,
            claims=target_auth_user.custom_claims or {},
            email=target_auth_user.email,
            display_name=target_auth_user.display_name,
        )

        if actor_role == "org_admin" and (
            target_profile.get("role") != "employee"
            or target_profile.get("org_id") != current_user.get("org_id")
        ):
            raise HTTPException(status_code=404, detail="Account not found.")

        if target_profile.get("role") == "super_admin" and request.blocked:
            active_super_admins = db.collection("account_access").where("role", "==", "super_admin").where("status", "==", "active").stream()
            if sum(1 for _ in active_super_admins) <= 1:
                raise HTTPException(status_code=409, detail="The last active super administrator cannot be blocked.")

        new_status = "blocked" if request.blocked else "active"
        target_ref.set({
            **target_profile,
            "uid": uid,
            "status": new_status,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })
        auth.update_user(uid, disabled=request.blocked)
        auth.revoke_refresh_tokens(uid)
        return {"success": True, "uid": uid, "status": new_status}
    except HTTPException:
        raise
    except auth.UserNotFoundError:
        raise HTTPException(status_code=404, detail="Account not found.") from None
    except Exception as exc:
        # Firestore status is authoritative, so an auth-provider sync error
        # cannot restore access through already issued API tokens.
        raise HTTPException(status_code=503, detail="Account status was saved, but sign-in provider synchronization failed. Retry the action.") from exc
