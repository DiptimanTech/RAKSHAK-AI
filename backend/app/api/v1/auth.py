
from base64 import b64encode
from datetime import datetime, timedelta, timezone
from io import BytesIO
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from firebase_admin import auth
from PIL import Image
from pydantic import BaseModel, Field
from starlette import status

from app.dependencies import get_current_customer, get_current_user
from app.integrations.firebase_admin import get_firestore_client
from app.services.account_access_service import access_document

router = APIRouter(
    prefix="/auth",
    tags=["Authentication"]
)

PRESENCE_TTL_SECONDS = 90
MAX_PROFILE_PHOTO_BYTES = 256 * 1024
MAX_PROFILE_PHOTO_EDGE = 320


@router.get("/session")
async def get_auth_session(current_user: dict = Depends(get_current_user)):
    """Return server-authoritative role and membership after Firebase sign-in."""

    return {
        "success": True,
        "user": {
            "uid": current_user["uid"],
            "email": current_user.get("email"),
            "name": current_user.get("name"),
            "role": current_user.get("role", "customer"),
            "org_id": current_user.get("org_id"),
            "department_id": current_user.get("department_id"),
            "family_id": current_user.get("family_id"),
            "password_change_required": current_user.get("password_change_required", False),
        },
    }


class PresenceRequest(BaseModel):
    session_id: UUID


class CompletePasswordChangeRequest(BaseModel):
    new_password: str = Field(min_length=12, max_length=128)


@router.post("/password-change/complete")
async def complete_required_password_change(
    request: CompletePasswordChangeRequest,
    current_user: dict = Depends(get_current_user),
):
    """Replace a generated employee password before granting normal access."""

    if not current_user.get("password_change_required"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No password change is required.")
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Account service is unavailable.")
    try:
        auth.update_user(current_user["uid"], password=request.new_password)
        access_document(db, current_user["uid"]).update({
            "password_change_required": False,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })
        auth.revoke_refresh_tokens(current_user["uid"])
        return {"success": True, "message": "Password updated. Sign in again with your new password."}
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Unable to update the password.") from exc


@router.get("/me")
async def get_my_profile(
    current_user: dict = Depends(get_current_customer)
):
    """Return the authenticated user's basic profile."""

    return {
        "success": True,
        "user": current_user
    }


@router.get("/verify")
async def verify_session(
    current_user: dict = Depends(get_current_customer)
):
    """Verify the user's Firebase authentication session."""

    return {
        "success": True,
        "authenticated": True,
        "uid": current_user["uid"]
    }


def profile_photo_response(photo: bytes | None) -> JSONResponse:
    return JSONResponse(
        {"photo": f"data:image/jpeg;base64,{b64encode(photo).decode('ascii')}" if photo else None},
        headers={"Cache-Control": "no-store"},
    )


def profile_photo_document(uid: str):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Profile photos are temporarily unavailable.")
    return db.collection("profile_photos").document(uid)


@router.get("/profile-photo")
def get_profile_photo(current_user: dict = Depends(get_current_customer)):
    document = profile_photo_document(current_user["uid"])
    try:
        snapshot = document.get()
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Your saved photo could not be loaded.") from exc
    return profile_photo_response(snapshot.get("jpeg") if snapshot.exists else None)


def save_profile_photo(uid: str, data: bytes) -> bytes:
    try:
        with Image.open(BytesIO(data), formats=["JPEG"]) as image:
            if max(image.size) > MAX_PROFILE_PHOTO_EDGE:
                raise ValueError("Profile photo dimensions exceed the limit.")
            photo = image.convert("RGB")
            photo.info.clear()
            output = BytesIO()
            photo.save(output, format="JPEG", quality=85)
            jpeg = output.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(status_code=422, detail="Choose a supported photo and try again.") from exc

    document = profile_photo_document(uid)
    try:
        document.set({"jpeg": jpeg})
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Your profile photo could not be saved.") from exc
    return jpeg


@router.put("/profile-photo")
async def update_profile_photo(request: Request, current_user: dict = Depends(get_current_customer)):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "image/jpeg":
        raise HTTPException(status_code=415, detail="A JPEG profile photo is required.")

    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_PROFILE_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail="The resized photo is too large.")
        data.extend(chunk)
    jpeg = await run_in_threadpool(save_profile_photo, current_user["uid"], bytes(data))
    return profile_photo_response(jpeg)


@router.post("/presence")
async def record_session_presence(
    request: PresenceRequest,
    current_user: dict = Depends(get_current_user),
):
    """Record a short-lived presence heartbeat for the authenticated browser session."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Presence database is unavailable.")

    now = datetime.now(timezone.utc)
    session_document = f"{current_user['uid']}_{request.session_id.hex}"
    try:
        db.collection("active_user_sessions").document(session_document).set({
            "uid": current_user["uid"],
            "email": current_user.get("email"),
            "display_name": current_user.get("name"),
            "last_seen": now,
            "expires_at": now + timedelta(seconds=PRESENCE_TTL_SECONDS),
        })
        return {"success": True, "expires_in_seconds": PRESENCE_TTL_SECONDS}
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Unable to record session presence.") from exc


@router.delete("/presence")
async def end_session_presence(
    request: PresenceRequest,
    current_user: dict = Depends(get_current_user),
):
    """Remove only the authenticated user's current browser session presence."""

    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Presence database is unavailable.")

    session_document = f"{current_user['uid']}_{request.session_id.hex}"
    try:
        db.collection("active_user_sessions").document(session_document).delete()
        return {"success": True}
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Unable to end session presence.") from exc
