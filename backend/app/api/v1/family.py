
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from typing import Literal
from firebase_admin import firestore

from app.dependencies import get_current_family_user
from app.integrations.firebase_admin import get_firestore_client
from app.services.account_access_service import access_document
from app.services.attack_event_service import AttackEventService
from app.services.invitation_service import create_invitation_token, hash_invitation_token, send_invitation_email
from app.config import settings
from app.services.family_otp_service import (
    FamilyOtpDeliveryError,
    FamilyOtpVerificationExpired,
    family_otp_service,
)

router = APIRouter(
    prefix="/family",
    tags=["Family Safety"]
)


class CreateFamilyRequest(BaseModel):
    family_name: str = Field(
        min_length=2,
        max_length=100
    )


class InviteFamilyMemberRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=8, max_length=16)
    email: str = Field(min_length=6, max_length=254)
    verification_channel: Literal["email", "sms"] = "email"


class VerifyFamilyMemberRequest(BaseModel):
    invitation_id: str = Field(min_length=20, max_length=64)
    otp: str = Field(pattern=r"^\d{6}$")


class FamilyAccountInviteRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=6, max_length=254)


class AcceptFamilyInviteRequest(BaseModel):
    token: str = Field(min_length=32, max_length=128)


class TransferFamilyOwnerRequest(BaseModel):
    member_uid: str = Field(min_length=1, max_length=128)


def _get_owned_family(db, family_id: str, owner_uid: str):
    family_ref, family = _get_family_for_user(db, family_id, {"uid": owner_uid})
    if family.get("owner_uid") != owner_uid:
        raise HTTPException(status_code=404, detail="Family group not found.")
    return family_ref, family


def _get_family_for_user(db, family_id: str, user: dict):
    """Resolve family membership only from the authenticated account profile."""

    profile_ref = access_document(db, user["uid"])
    profile_snapshot = profile_ref.get()
    profile = profile_snapshot.to_dict() if profile_snapshot.exists else {}
    if profile.get("role") != "customer" or profile.get("org_id"):
        raise HTTPException(status_code=403, detail="Family access is available only to personal accounts.")
    resolved_family_id = profile.get("family_id")
    if not resolved_family_id:
        memberships = list(db.collection("families").where("member_uids", "array_contains", user["uid"]).stream())
        if len(memberships) > 1:
            raise HTTPException(status_code=409, detail="Family membership needs administrator review.")
        if memberships:
            resolved_family_id = memberships[0].id
            profile_ref.update({"family_id": resolved_family_id, "updated_at": datetime.now(timezone.utc).isoformat()})
    if resolved_family_id != family_id:
        raise HTTPException(status_code=404, detail="Family group not found.")
    family_ref = db.collection("families").document(resolved_family_id)
    snapshot = family_ref.get()
    if not snapshot.exists:
        profile_ref.update({"family_id": None, "updated_at": datetime.now(timezone.utc).isoformat()})
        raise HTTPException(status_code=404, detail="Family group not found.")
    family = snapshot.to_dict() or {}
    if user["uid"] not in family.get("member_uids", []):
        profile_ref.update({"family_id": None, "updated_at": datetime.now(timezone.utc).isoformat()})
        raise HTTPException(status_code=404, detail="Family group not found.")
    return family_ref, family


def _account_member_summaries(db, family: dict) -> list[dict]:
    scorer = AttackEventService()
    members = []
    for member_uid in family.get("member_uids", []):
        profile_snapshot = access_document(db, member_uid).get()
        if not profile_snapshot.exists:
            continue
        profile = profile_snapshot.to_dict() or {}
        if profile.get("role") != "customer" or profile.get("family_id") != family.get("family_id"):
            continue
        score = scorer.get_member_summary(member_uid, personal_only=True)
        members.append({
            "uid": member_uid,
            "name": profile.get("display_name") or "Family member",
            "is_owner": member_uid == family.get("owner_uid"),
            **score,
        })
    return members


@router.post("/create", status_code=status.HTTP_201_CREATED)
async def create_family(
    request: CreateFamilyRequest,
    current_user: dict = Depends(get_current_family_user)
):
    """Create a private family group."""

    db = get_firestore_client()

    if db is None:
        raise HTTPException(
            status_code=503,
            detail="Family database is unavailable."
        )

    user_uid = current_user["uid"]
    profile_ref = access_document(db, user_uid)
    profile = profile_ref.get().to_dict() or {}
    if profile.get("family_id"):
        raise HTTPException(status_code=409, detail="You already belong to a family group.")
    legacy_memberships = list(db.collection("families").where("member_uids", "array_contains", user_uid).stream())
    if legacy_memberships:
        profile_ref.update({"family_id": legacy_memberships[0].id, "updated_at": datetime.now(timezone.utc).isoformat()})
        raise HTTPException(status_code=409, detail="You already belong to a family group.")

    family_id = str(uuid4())
    family_ref = db.collection("families").document(family_id)
    now = datetime.now(timezone.utc).isoformat()

    family_data = {
        "family_id": family_id,
        "family_name": request.family_name.strip(),
        "owner_uid": user_uid,
        "member_uids": [user_uid],
        "created_at": now
    }

    try:
        @firestore.transactional
        def create_in_transaction(transaction):
            current_profile = profile_ref.get(transaction=transaction).to_dict() or {}
            if current_profile.get("family_id"):
                raise HTTPException(status_code=409, detail="You already belong to a family group.")
            transaction.create(family_ref, family_data)
            transaction.update(profile_ref, {"family_id": family_id, "updated_at": now})

        create_in_transaction(db.transaction())

        return {
            "success": True,
            "message": "Family created successfully.",
            "family": family_data
        }

    except Exception as exc:
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(
            status_code=500,
            detail="Unable to create family."
        ) from exc


@router.get("/my-families")
async def get_my_families(
    current_user: dict = Depends(get_current_family_user)
):
    """Return only families the authenticated user belongs to."""

    db = get_firestore_client()

    if db is None:
        raise HTTPException(
            status_code=503,
            detail="Family database is unavailable."
        )

    try:
        profile = access_document(db, current_user["uid"]).get().to_dict() or {}
        family_id = profile.get("family_id")
        if not family_id:
            legacy_memberships = list(db.collection("families").where("member_uids", "array_contains", current_user["uid"]).stream())
            if len(legacy_memberships) > 1:
                raise HTTPException(status_code=409, detail="Family membership needs administrator review.")
            if legacy_memberships:
                family_id = legacy_memberships[0].id
                access_document(db, current_user["uid"]).update({"family_id": family_id, "updated_at": datetime.now(timezone.utc).isoformat()})
        results = []
        if family_id:
            family_ref, family_data = _get_family_for_user(db, family_id, current_user)
            del family_ref
            family_data["family_id"] = family_id
            family_data["members"] = family_data.get("members", [])
            family_data["account_members"] = _account_member_summaries(db, family_data)
            family_data["member_count"] = len(family_data.get("member_uids", [])) + len(family_data["members"])
            results.append(family_data)

        return {
            "success": True,
            "count": len(results),
            "families": results
        }

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve family records."
        ) from exc


@router.delete("/{family_id}")
async def delete_family(
    family_id: str,
    current_user: dict = Depends(get_current_family_user),
):
    """Delete an owned family group and its invitation records."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")

    family_ref, family = _get_owned_family(db, family_id, current_user["uid"])
    if len(family.get("member_uids", [])) > 1:
        raise HTTPException(status_code=409, detail="Transfer ownership or remove linked family accounts before deleting this group.")
    try:
        invitation_documents = family_ref.collection("member_invitations").stream()
        batch = db.batch()
        batch_size = 0
        deleted_invitations = 0

        for invitation_document in invitation_documents:
            batch.delete(invitation_document.reference)
            batch_size += 1
            deleted_invitations += 1
            if batch_size == 450:
                batch.commit()
                batch = db.batch()
                batch_size = 0

        account_invitations = db.collection("family_account_invites").where("family_id", "==", family_id).stream()
        for invitation_document in account_invitations:
            batch.delete(invitation_document.reference)
            batch_size += 1
            deleted_invitations += 1
            if batch_size == 450:
                batch.commit()
                batch = db.batch()
                batch_size = 0

        if batch_size:
            batch.commit()

        profile_ref = access_document(db, current_user["uid"])
        deleted_at = datetime.now(timezone.utc).isoformat()

        @firestore.transactional
        def delete_group(transaction):
            fresh_family = family_ref.get(transaction=transaction)
            if not fresh_family.exists:
                raise HTTPException(status_code=404, detail="Family group not found.")
            fresh = fresh_family.to_dict() or {}
            if fresh.get("owner_uid") != current_user["uid"] or len(fresh.get("member_uids", [])) > 1:
                raise HTTPException(status_code=409, detail="Transfer ownership or remove linked family accounts before deleting this group.")
            transaction.update(profile_ref, {"family_id": None, "updated_at": deleted_at})
            transaction.delete(family_ref)

        delete_group(db.transaction())
        return {
            "success": True,
            "message": "Family group deleted.",
            "deleted_invitations": deleted_invitations,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to delete family group.") from exc


@router.get("/{family_id}/members")
async def get_family_members(
    family_id: str,
    current_user: dict = Depends(get_current_family_user),
):
    """List verified members and pending invitations for a family owner."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")

    family_ref, family = _get_family_for_user(db, family_id, current_user)
    try:
        pending_invitations = []
        if family.get("owner_uid") == current_user["uid"]:
            for document in family_ref.collection("member_invitations").where("status", "==", "pending").stream():
                invitation = document.to_dict() or {}
                pending_invitations.append({
                    "invitation_id": document.id,
                    "name": invitation.get("name"),
                    "phone": invitation.get("phone"),
                    "email": invitation.get("email"),
                    "verification_channel": invitation.get("verification_channel"),
                    "masked_destination": invitation.get("masked_destination"),
                    "expires_at": invitation.get("expires_at"),
                    "status": invitation.get("status"),
                })
        return {
            "success": True,
            "family_id": family_id,
            "members": family.get("members", []) if family.get("owner_uid") == current_user["uid"] else [],
            "account_members": _account_member_summaries(db, family),
            "owner_uid": family.get("owner_uid"),
            "pending_invitations": pending_invitations,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to retrieve family members.") from exc


@router.post("/{family_id}/account-invites", status_code=status.HTTP_201_CREATED)
async def invite_family_account(
    family_id: str,
    request: FamilyAccountInviteRequest,
    current_user: dict = Depends(get_current_family_user),
):
    """Create an email-bound invite for a separate, signed-in family account."""

    email = request.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")
    _, family = _get_owned_family(db, family_id, current_user["uid"])
    token, token_hash, expires_at = create_invitation_token()
    now = datetime.now(timezone.utc).isoformat()
    invitation_ref = db.collection("family_account_invites").document(token_hash)
    invitation_ref.create({
        "family_id": family_id,
        "family_name": family.get("family_name", "Family group"),
        "name": request.name.strip(),
        "email": email,
        "owner_uid": current_user["uid"],
        "created_at": now,
        "expires_at": expires_at,
        "used": False,
    })
    invitation_url = f"{settings.FRONTEND_URL.rstrip('/')}/dashboard/family/invite?token={token}"
    delivered = await send_invitation_email(
        email,
        f"Join {family.get('family_name', 'your family')} on RAKSHAK AI",
        f"Hello {request.name.strip()},\n\nYou have been invited to join {family.get('family_name', 'a family group')} on RAKSHAK AI. Sign in or create your personal account with {email}, then accept here:\n\n{invitation_url}\n\nThis invitation expires in 24 hours and can be used once.",
    )
    result = {
        "success": True,
        "email_sent": delivered,
        "expires_at": expires_at,
        "message": "Invitation email sent." if delivered else "Email delivery is unavailable; copy the one-time invitation link now.",
    }
    if not delivered:
        result["invitation_url"] = invitation_url
    return result


@router.post("/account-invites/accept")
async def accept_family_account_invite(
    request: AcceptFamilyInviteRequest,
    current_user: dict = Depends(get_current_family_user),
):
    """Accept an unused family invite after sign-in with its target email."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")
    invite_ref = db.collection("family_account_invites").document(hash_invitation_token(request.token))
    profile_ref = access_document(db, current_user["uid"])
    invite_snapshot = invite_ref.get()
    if not invite_snapshot.exists:
        raise HTTPException(status_code=404, detail="Family invitation not found.")
    invitation = invite_snapshot.to_dict() or {}
    if invitation.get("used"):
        raise HTTPException(status_code=410, detail="This invitation has already been used.")
    if datetime.now(timezone.utc) >= datetime.fromisoformat(invitation.get("expires_at", "2000-01-01T00:00:00+00:00")):
        raise HTTPException(status_code=410, detail="This invitation has expired.")
    if (current_user.get("email") or "").casefold() != (invitation.get("email") or "").casefold():
        raise HTTPException(status_code=403, detail="Sign in using the email address that received this invitation.")
    if not current_user.get("email_verified"):
        raise HTTPException(status_code=403, detail="Verify this email address before accepting the invitation.")

    family_id = invitation.get("family_id")
    family_ref = db.collection("families").document(family_id)
    now = datetime.now(timezone.utc).isoformat()
    legacy_memberships = list(db.collection("families").where("member_uids", "array_contains", current_user["uid"]).stream())
    if legacy_memberships:
        raise HTTPException(status_code=409, detail="This account already belongs to a family group.")

    @firestore.transactional
    def accept(transaction):
        fresh_invite_snapshot = invite_ref.get(transaction=transaction)
        profile_snapshot = profile_ref.get(transaction=transaction)
        family_snapshot = family_ref.get(transaction=transaction)
        if not fresh_invite_snapshot.exists or (fresh_invite_snapshot.to_dict() or {}).get("used"):
            raise HTTPException(status_code=410, detail="This invitation has already been used.")
        fresh_invite = fresh_invite_snapshot.to_dict() or {}
        profile = profile_snapshot.to_dict() or {}
        if profile.get("role") != "customer" or profile.get("org_id"):
            raise HTTPException(status_code=409, detail="This account cannot join a personal family group.")
        if profile.get("family_id"):
            raise HTTPException(status_code=409, detail="This account already belongs to a family group.")
        if not family_snapshot.exists:
            raise HTTPException(status_code=404, detail="Family group not found.")
        if (current_user.get("email") or "").casefold() != (fresh_invite.get("email") or "").casefold():
            raise HTTPException(status_code=403, detail="Sign in using the email address that received this invitation.")
        if not current_user.get("email_verified"):
            raise HTTPException(status_code=403, detail="Verify this email address before accepting the invitation.")
        if datetime.now(timezone.utc) >= datetime.fromisoformat(fresh_invite.get("expires_at", "2000-01-01T00:00:00+00:00")):
            raise HTTPException(status_code=410, detail="This invitation has expired.")
        transaction.update(invite_ref, {"used": True, "used_by": current_user["uid"], "used_at": now})
        transaction.update(family_ref, {"member_uids": firestore.ArrayUnion([current_user["uid"]])})
        transaction.set(profile_ref, {**profile, "uid": current_user["uid"], "email": current_user.get("email"), "family_id": family_id, "updated_at": now}, merge=True)

    try:
        accept(db.transaction())
        return {"success": True, "family_id": family_id, "message": "You joined the family group."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to accept this family invitation.") from exc


@router.delete("/{family_id}/accounts/{member_uid}")
async def remove_family_account(
    family_id: str,
    member_uid: str,
    current_user: dict = Depends(get_current_family_user),
):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")
    family_ref, family = _get_owned_family(db, family_id, current_user["uid"])
    if member_uid == family.get("owner_uid") or member_uid == current_user["uid"]:
        raise HTTPException(status_code=409, detail="The owner must transfer ownership before leaving the family.")
    if member_uid not in family.get("member_uids", []):
        raise HTTPException(status_code=404, detail="Family account not found.")
    member_ref = access_document(db, member_uid)
    now = datetime.now(timezone.utc).isoformat()

    @firestore.transactional
    def remove(transaction):
        fresh_family = family_ref.get(transaction=transaction)
        profile_snapshot = member_ref.get(transaction=transaction)
        if not fresh_family.exists:
            raise HTTPException(status_code=404, detail="Family group not found.")
        fresh_data = fresh_family.to_dict() or {}
        profile = profile_snapshot.to_dict() or {}
        if fresh_data.get("owner_uid") != current_user["uid"] or member_uid not in fresh_data.get("member_uids", []):
            raise HTTPException(status_code=404, detail="Family account not found.")
        transaction.update(family_ref, {"member_uids": firestore.ArrayRemove([member_uid])})
        if profile.get("family_id") == family_id:
            transaction.update(member_ref, {"family_id": None, "updated_at": now})

    try:
        remove(db.transaction())
        return {"success": True, "message": "Family member removed."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to remove family account.") from exc


@router.post("/{family_id}/transfer-owner")
async def transfer_family_owner(
    family_id: str,
    request: TransferFamilyOwnerRequest,
    current_user: dict = Depends(get_current_family_user),
):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")
    family_ref, _ = _get_owned_family(db, family_id, current_user["uid"])
    target_ref = access_document(db, request.member_uid)
    now = datetime.now(timezone.utc).isoformat()

    @firestore.transactional
    def transfer(transaction):
        family_snapshot = family_ref.get(transaction=transaction)
        target_snapshot = target_ref.get(transaction=transaction)
        if not family_snapshot.exists:
            raise HTTPException(status_code=404, detail="Family group not found.")
        family = family_snapshot.to_dict() or {}
        target = target_snapshot.to_dict() or {}
        if family.get("owner_uid") != current_user["uid"] or request.member_uid == current_user["uid"] or request.member_uid not in family.get("member_uids", []) or target.get("family_id") != family_id or target.get("role") != "customer" or target.get("org_id"):
            raise HTTPException(status_code=404, detail="Family account not found.")
        transaction.update(family_ref, {"owner_uid": request.member_uid, "updated_at": now})

    try:
        transfer(db.transaction())
        return {"success": True, "owner_uid": request.member_uid}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to transfer family ownership.") from exc


@router.delete("/{family_id}/leave")
async def leave_family(
    family_id: str,
    current_user: dict = Depends(get_current_family_user),
):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")
    family_ref, family = _get_family_for_user(db, family_id, current_user)
    if family.get("owner_uid") == current_user["uid"] and len(family.get("member_uids", [])) > 1:
        raise HTTPException(status_code=409, detail="Transfer ownership before leaving a family with other members.")
    if family.get("owner_uid") == current_user["uid"]:
        raise HTTPException(status_code=409, detail="Delete this empty family group from Family safety to leave it.")
    profile_ref = access_document(db, current_user["uid"])
    now = datetime.now(timezone.utc).isoformat()

    @firestore.transactional
    def leave(transaction):
        fresh_family = family_ref.get(transaction=transaction)
        profile_snapshot = profile_ref.get(transaction=transaction)
        if not fresh_family.exists:
            raise HTTPException(status_code=404, detail="Family group not found.")
        fresh = fresh_family.to_dict() or {}
        profile = profile_snapshot.to_dict() or {}
        if fresh.get("owner_uid") == current_user["uid"] or profile.get("family_id") != family_id:
            raise HTTPException(status_code=404, detail="Family group not found.")
        transaction.update(family_ref, {"member_uids": firestore.ArrayRemove([current_user["uid"]])})
        transaction.update(profile_ref, {"family_id": None, "updated_at": now})

    try:
        leave(db.transaction())
        return {"success": True, "message": "You left the family group."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to leave family group.") from exc


@router.delete("/{family_id}/members/{member_id}")
async def delete_family_member(
    family_id: str,
    member_id: str,
    current_user: dict = Depends(get_current_family_user),
):
    """Remove a verified member from an owned family group."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")

    family_ref, family = _get_owned_family(db, family_id, current_user["uid"])
    member = next(
        (
            item
            for item in family.get("members", [])
            if item.get("member_id") == member_id
        ),
        None,
    )
    if member is None:
        raise HTTPException(status_code=404, detail="Verified family member not found.")

    try:
        batch = db.batch()
        batch.update(family_ref, {"members": firestore.ArrayRemove([member])})
        batch.delete(family_ref.collection("member_invitations").document(member_id))
        batch.commit()
        return {"success": True, "message": "Family member removed."}
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to remove family member.") from exc


@router.post("/{family_id}/members/invite", status_code=status.HTTP_201_CREATED)
async def invite_family_member(
    family_id: str,
    request: InviteFamilyMemberRequest,
    current_user: dict = Depends(get_current_family_user),
):
    """Send a one-time code to verify a family member's email or phone."""

    email = request.email.strip().lower()
    phone = re.sub(r"[ ()-]", "", request.phone)
    name = request.name.strip()

    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Enter the member's name.")
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    if not re.fullmatch(r"\+[1-9]\d{7,14}", phone):
        raise HTTPException(
            status_code=422,
            detail="Enter the phone number in international format, such as +14155550123.",
        )

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")

    family_ref, family = _get_owned_family(db, family_id, current_user["uid"])
    try:
        family_otp_service.assert_delivery_configured(request.verification_channel)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    destination = email if request.verification_channel == "email" else phone
    now = datetime.now(timezone.utc)
    try:
        cutoff = now - timedelta(hours=1)
        recent_invites = family_ref.collection("member_invitations").where(
            "created_at", ">=", cutoff.isoformat()
        ).stream()
        recent_family_invites = 0
        for document in recent_invites:
            previous = document.to_dict() or {}
            created_at = previous.get("created_at")
            try:
                created = datetime.fromisoformat(created_at)
            except (TypeError, ValueError):
                continue
            age_seconds = (now - created).total_seconds()
            invitation_status = previous.get("status")
            if (
                0 <= age_seconds < 3600
                and invitation_status in {"pending", "verified", "locked", "expired"}
            ):
                recent_family_invites += 1
            if (
                invitation_status in {"pending", "verified"}
                and previous.get("destination_normalized") == destination.casefold()
                and 0 <= age_seconds < 60
            ):
                raise HTTPException(
                    status_code=429,
                    detail="A code was sent to this contact recently. Wait a minute before sending another.",
                )
        if recent_family_invites >= 10:
            raise HTTPException(
                status_code=429,
                detail="This family has reached the invitation limit for this hour. Try again later.",
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to prepare the family invitation.") from exc

    invitation_id = uuid4().hex
    uses_twilio_verify = (
        request.verification_channel == "sms"
        and family_otp_service.uses_twilio_verify()
    )
    otp = None if uses_twilio_verify else f"{secrets.randbelow(1_000_000):06d}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    invitation_ref = family_ref.collection("member_invitations").document(invitation_id)
    invitation = {
        "invitation_id": invitation_id,
        "family_id": family_id,
        "name": name,
        "phone": phone,
        "email": email,
        "verification_channel": request.verification_channel,
        "verification_provider": "twilio_verify" if uses_twilio_verify else "local",
        "masked_destination": family_otp_service.mask_destination(
            request.verification_channel,
            destination,
        ),
        "attempts": 0,
        "status": "pending",
        "created_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
        "destination_normalized": destination.casefold(),
    }
    if otp:
        invitation["otp_hash"] = family_otp_service.hash_code(
            family_id,
            invitation_id,
            otp,
        )

    try:
        invitation_ref.set(invitation)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail="Unable to create the family invitation.",
        ) from exc

    try:
        await family_otp_service.send_code(
            request.verification_channel,
            destination,
            name,
            family.get("family_name", "your family"),
            otp,
        )
    except Exception as exc:
        try:
            invitation_ref.set({
                "status": "delivery_failed",
                "otp_hash": firestore.DELETE_FIELD,
            }, merge=True)
        except Exception:
            pass
        raise HTTPException(
            status_code=503,
            detail=(
                str(exc)
                if isinstance(exc, FamilyOtpDeliveryError)
                else "The verification code could not be delivered. Check the configured email or SMS service and try again."
            ),
        ) from None

    return {
        "success": True,
        "message": "Verification code sent.",
        "invitation_id": invitation_id,
        "masked_destination": invitation["masked_destination"],
        "verification_channel": request.verification_channel,
        "expires_in_seconds": 600,
    }


@router.post("/{family_id}/members/verify")
async def verify_family_member(
    family_id: str,
    request: VerifyFamilyMemberRequest,
    current_user: dict = Depends(get_current_family_user),
):
    """Verify a pending member invitation using its emailed or texted code."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Family database is unavailable.")

    family_ref, _ = _get_owned_family(db, family_id, current_user["uid"])
    invitation_ref = family_ref.collection("member_invitations").document(request.invitation_id)
    invitation_snapshot = invitation_ref.get()
    if not invitation_snapshot.exists:
        raise HTTPException(status_code=404, detail="Pending invitation not found.")
    invitation = invitation_snapshot.to_dict() or {}

    if invitation.get("status") != "pending":
        raise HTTPException(status_code=409, detail="This invitation is no longer pending.")
    if datetime.now(timezone.utc) >= datetime.fromisoformat(invitation["expires_at"]):
        invitation_ref.update({"status": "expired", "otp_hash": firestore.DELETE_FIELD})
        raise HTTPException(status_code=410, detail="This verification code has expired. Send a new invitation.")
    if invitation.get("attempts", 0) >= 5:
        invitation_ref.update({"status": "locked", "otp_hash": firestore.DELETE_FIELD})
        raise HTTPException(status_code=429, detail="Too many incorrect codes. Send a new invitation.")

    if invitation.get("verification_provider") == "twilio_verify":
        try:
            code_is_valid = await family_otp_service.check_sms_code(
                invitation["phone"],
                request.otp,
            )
        except FamilyOtpVerificationExpired as exc:
            invitation_ref.update({"status": "expired", "otp_hash": firestore.DELETE_FIELD})
            raise HTTPException(status_code=410, detail=str(exc)) from None
        except (FamilyOtpDeliveryError, RuntimeError) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
    else:
        expected_hash = family_otp_service.hash_code(
            family_id,
            request.invitation_id,
            request.otp,
        )
        code_is_valid = hmac.compare_digest(expected_hash, invitation.get("otp_hash", ""))

    if not code_is_valid:
        attempts = invitation.get("attempts", 0) + 1
        updates = {"attempts": attempts}
        if attempts >= 5:
            updates.update({"status": "locked", "otp_hash": firestore.DELETE_FIELD})
        invitation_ref.update(updates)
        raise HTTPException(
            status_code=429 if attempts >= 5 else 400,
            detail="Too many incorrect codes. Send a new invitation." if attempts >= 5 else "That code is incorrect. Check it and try again.",
        )

    verified_at = datetime.now(timezone.utc).isoformat()
    member = {
        "member_id": request.invitation_id,
        "name": invitation["name"],
        "phone": invitation["phone"],
        "email": invitation["email"],
        "verified": True,
        "verification_channel": invitation["verification_channel"],
        "verified_at": verified_at,
    }
    family_ref.update({"members": firestore.ArrayUnion([member])})
    invitation_ref.update({
        "status": "verified",
        "verified_at": verified_at,
        "otp_hash": firestore.DELETE_FIELD,
    })
    return {"success": True, "message": "Family member verified and added.", "member": member}
