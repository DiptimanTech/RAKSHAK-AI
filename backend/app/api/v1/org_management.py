"""Tenant-scoped organization administration and invitation APIs."""

import hashlib
import re
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from firebase_admin import auth, firestore
from pydantic import BaseModel, Field, field_validator

from app.config import settings
from app.dependencies import get_current_org_admin, get_current_user
from app.integrations.firebase_admin import get_firestore_client
from app.services.account_access_service import access_document
from app.services.audit_service import begin_admin_action, finish_admin_action
from app.services.invitation_service import create_invitation_token, hash_invitation_token, send_invitation_email
from app.services.organization_access_service import OrganizationAccessService

router = APIRouter(prefix="/organization", tags=["Organization"])


class DepartmentRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Enter a department name.")
        return value


class EmployeeCreateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    username: str = Field(min_length=3, max_length=48, pattern=r"^[A-Za-z0-9._-]+$")
    email: str = Field(min_length=8, max_length=254)
    temporary_password: str = Field(min_length=12, max_length=128)
    department_id: str = Field(min_length=1, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Enter the employee's full name.")
        return value

    @field_validator("email")
    @classmethod
    def validate_gmail(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com", value):
            raise ValueError("Enter a valid Gmail address.")
        return value

    @field_validator("username")
    @classmethod
    def clean_username(cls, value: str) -> str:
        return value.strip()


class EmployeeUpdateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    department_id: str = Field(min_length=1, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_update_name(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Enter the employee's full name.")
        return value


class AdminInviteRequest(BaseModel):
    email: str = Field(min_length=6, max_length=254)
    name: str = Field(min_length=2, max_length=120)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return value.strip()


class AcceptInviteRequest(BaseModel):
    token: str = Field(min_length=32, max_length=128)


def _get_db():
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=503, detail="Organization database is unavailable.")
    return db


def _require_org_admin(user: dict) -> tuple[OrganizationAccessService, str]:
    service = OrganizationAccessService()
    return service, service.org_id_for_admin(user)


@router.get("/admin/summary")
async def get_organization_admin_summary(current_user: dict = Depends(get_current_org_admin)):
    service, _ = _require_org_admin(current_user)
    return {"success": True, **service.get_admin_summary(current_user)}


@router.get("/my-profile")
async def get_my_organization_profile(current_user: dict = Depends(get_current_user)):
    role = current_user.get("role")
    service = OrganizationAccessService()
    if role == "employee":
        return {"success": True, **service.get_employee_summary(current_user)}
    if role == "org_admin":
        organization_id = service.org_id_for_admin(current_user)
        organization = service.get_org(organization_id)
        return {"success": True, "organization": {"organization_id": organization_id, "name": organization.get("name")}, "role": role}
    raise HTTPException(status_code=403, detail="Organization membership is required.")


@router.get("/employees")
async def list_organization_employees(
    department_id: str | None = None,
    risk: str | None = Query(default=None, pattern="^(low|medium|high|critical)$"),
    search: str | None = Query(default=None, max_length=120),
    sort: str = Query(default="score_desc", pattern="^(score_desc|score_asc|name_asc|name_desc)$"),
    current_user: dict = Depends(get_current_org_admin),
):
    service, org_id = _require_org_admin(current_user)
    employees = service.employee_summaries(org_id)
    if department_id:
        service.get_department(org_id, department_id)
        employees = [item for item in employees if item.get("department_id") == department_id]
    if risk:
        employees = [item for item in employees if item.get("risk_band") == risk]
    if search:
        needle = search.strip().casefold()
        employees = [item for item in employees if needle in str(item.get("name", "")).casefold() or needle in str(item.get("email", "")).casefold() or needle in str(item.get("username", "")).casefold()]
    if sort == "score_asc":
        employees.sort(key=lambda item: (item["safety_score"], item["name"].casefold()))
    elif sort == "name_asc":
        employees.sort(key=lambda item: item["name"].casefold())
    elif sort == "name_desc":
        employees.sort(key=lambda item: item["name"].casefold(), reverse=True)
    else:
        employees.sort(key=lambda item: (-item["safety_score"], item["name"].casefold()))
    return {"success": True, "employees": employees}


@router.post("/departments", status_code=status.HTTP_201_CREATED)
async def create_department(request: DepartmentRequest, current_user: dict = Depends(get_current_org_admin)):
    service, org_id = _require_org_admin(current_user)
    db = _get_db()
    audit = begin_admin_action(current_user, "create_department", "department", org_id=org_id)
    department_id = uuid4().hex
    now = datetime.now(timezone.utc).isoformat()
    try:
        record = {"department_id": department_id, "org_id": org_id, "name": request.name, "created_at": now, "updated_at": now}
        db.collection(service.DEPARTMENTS_COLLECTION).document(department_id).create(record)
        finish_admin_action(audit, "succeeded", {"department_id": department_id})
        return {"success": True, "department": record}
    except Exception as exc:
        finish_admin_action(audit, "failed")
        raise HTTPException(status_code=503, detail="Unable to create department.") from exc


@router.patch("/departments/{department_id}")
async def rename_department(department_id: str, request: DepartmentRequest, current_user: dict = Depends(get_current_org_admin)):
    service, org_id = _require_org_admin(current_user)
    department = service.get_department(org_id, department_id)
    audit = begin_admin_action(current_user, "rename_department", "department", department_id, org_id)
    try:
        get_firestore_client().collection(service.DEPARTMENTS_COLLECTION).document(department_id).update({"name": request.name, "updated_at": datetime.now(timezone.utc).isoformat()})
        finish_admin_action(audit, "succeeded")
        department.update({"name": request.name})
        return {"success": True, "department": department}
    except Exception as exc:
        finish_admin_action(audit, "failed")
        raise HTTPException(status_code=503, detail="Unable to update department.") from exc


@router.delete("/departments/{department_id}")
async def delete_department(department_id: str, current_user: dict = Depends(get_current_org_admin)):
    service, org_id = _require_org_admin(current_user)
    service.get_department(org_id, department_id)
    if any(item.get("department_id") == department_id for item in service.list_employee_profiles(org_id)):
        raise HTTPException(status_code=409, detail="Move employees to another department before deleting this department.")
    audit = begin_admin_action(current_user, "delete_department", "department", department_id, org_id)
    try:
        get_firestore_client().collection(service.DEPARTMENTS_COLLECTION).document(department_id).delete()
        finish_admin_action(audit, "succeeded")
        return {"success": True}
    except Exception as exc:
        finish_admin_action(audit, "failed")
        raise HTTPException(status_code=503, detail="Unable to delete department.") from exc


@router.post("/employees", status_code=status.HTTP_201_CREATED)
async def create_employee(request: EmployeeCreateRequest, current_user: dict = Depends(get_current_org_admin)):
    service, org_id = _require_org_admin(current_user)
    db = _get_db()
    service.get_department(org_id, request.department_id)
    username_key = hashlib.sha256(request.username.casefold().encode("utf-8")).hexdigest()
    username_ref = db.collection("organization_usernames").document(username_key)
    audit = begin_admin_action(current_user, "create_employee", "employee", org_id=org_id)
    reserved = False
    created_uid = None

    @firestore.transactional
    def reserve_username(transaction):
        snapshot = username_ref.get(transaction=transaction)
        if snapshot.exists:
            return False
        transaction.create(username_ref, {"username": request.username.casefold(), "org_id": org_id, "created_at": datetime.now(timezone.utc).isoformat()})
        return True

    try:
        reserved = reserve_username(db.transaction())
        if not reserved:
            finish_admin_action(audit, "rejected")
            raise HTTPException(status_code=409, detail="That username or email is already in use.")
        try:
            firebase_user = auth.create_user(email=request.email, password=request.temporary_password, display_name=request.full_name)
            created_uid = firebase_user.uid
        except (auth.EmailAlreadyExistsError, auth.UidAlreadyExistsError):
            username_ref.delete()
            finish_admin_action(audit, "rejected")
            raise HTTPException(status_code=409, detail="That username or email is already in use.") from None

        now = datetime.now(timezone.utc).isoformat()
        profile = {
            "uid": created_uid,
            "email": request.email,
            "display_name": request.full_name,
            "username": request.username,
            "role": "employee",
            "status": "active",
            "org_id": org_id,
            "department_id": request.department_id,
            "family_id": None,
            "password_change_required": True,
            "created_at": now,
            "updated_at": now,
        }
        batch = db.batch()
        batch.create(access_document(db, created_uid), profile)
        batch.update(db.collection("organizations").document(org_id), {"member_uids": firestore.ArrayUnion([created_uid]), "updated_at": now})
        batch.commit()
        finish_admin_action(audit, "succeeded", {"employee_uid": created_uid, "department_id": request.department_id})
        return {"success": True, "employee": {"uid": created_uid, "email": request.email, "name": request.full_name, "username": request.username, "department_id": request.department_id, "password_change_required": True}}
    except HTTPException:
        raise
    except Exception as exc:
        if created_uid:
            try:
                auth.delete_user(created_uid)
            except Exception:
                pass
        if reserved:
            try:
                username_ref.delete()
            except Exception:
                pass
        finish_admin_action(audit, "failed")
        raise HTTPException(status_code=503, detail="Unable to create employee account.") from exc


@router.patch("/employees/{employee_uid}")
async def update_employee(employee_uid: str, request: EmployeeUpdateRequest, current_user: dict = Depends(get_current_org_admin)):
    service, org_id = _require_org_admin(current_user)
    service.get_employee_profile(org_id, employee_uid)
    service.get_department(org_id, request.department_id)
    db = _get_db()
    audit = begin_admin_action(current_user, "update_employee", "employee", employee_uid, org_id)
    try:
        auth.update_user(employee_uid, display_name=request.full_name)
        access_document(db, employee_uid).update({
            "display_name": request.full_name,
            "department_id": request.department_id,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })
        finish_admin_action(audit, "succeeded", {"department_id": request.department_id})
        return {"success": True, "message": "Employee details updated."}
    except auth.UserNotFoundError:
        finish_admin_action(audit, "failed")
        raise HTTPException(status_code=404, detail="Employee not found.") from None
    except Exception as exc:
        finish_admin_action(audit, "failed")
        raise HTTPException(status_code=503, detail="Unable to update employee details.") from exc


@router.post("/admin/invites", status_code=status.HTTP_201_CREATED)
async def invite_organization_admin(request: AdminInviteRequest, current_user: dict = Depends(get_current_org_admin)):
    service, org_id = _require_org_admin(current_user)
    organization = service.get_org(org_id)
    db = _get_db()
    token, token_hash, expires_at = create_invitation_token()
    invite_ref = db.collection("organization_admin_invites").document(token_hash)
    now = datetime.now(timezone.utc).isoformat()
    invite_ref.create({"email": request.email, "name": request.name, "org_id": org_id, "role": "org_admin", "created_by": current_user["uid"], "created_at": now, "expires_at": expires_at, "used": False})
    audit = begin_admin_action(current_user, "invite_org_admin", "organization_invite", token_hash, org_id)
    invite_url = f"{settings.FRONTEND_URL.rstrip('/')}/organization/invite?token={token}"
    delivered = await send_invitation_email(request.email, f"Join {organization.get('name', 'your organization')} as an administrator", f"You have been invited to manage {organization.get('name', 'an organization')} in RAKSHAK AI. Sign in or create an account with {request.email}, then open this link to accept:\n\n{invite_url}\n\nThis invitation expires in 24 hours and can be used once.")
    finish_admin_action(audit, "succeeded", {"invitation_email_sent": delivered})
    result = {"success": True, "email_sent": delivered, "expires_at": expires_at, "message": "Invitation email sent." if delivered else "Email delivery is unavailable; copy the one-time invitation link now."}
    if not delivered:
        result["invitation_url"] = invite_url
    return result


@router.post("/invites/accept")
async def accept_organization_invite(request: AcceptInviteRequest, current_user: dict = Depends(get_current_user)):
    if current_user.get("role") not in {"customer", "org_admin"}:
        raise HTTPException(status_code=403, detail="This account cannot accept an organization administrator invitation.")
    db = _get_db()
    token_hash = hash_invitation_token(request.token)
    invite_ref = db.collection("organization_admin_invites").document(token_hash)
    invite_snapshot = invite_ref.get()
    if not invite_snapshot.exists:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    invite = invite_snapshot.to_dict() or {}
    if invite.get("used"):
        raise HTTPException(status_code=410, detail="This invitation has already been used.")
    if datetime.now(timezone.utc) >= datetime.fromisoformat(invite.get("expires_at", "2000-01-01T00:00:00+00:00")):
        raise HTTPException(status_code=410, detail="This invitation has expired.")
    if (current_user.get("email") or "").casefold() != (invite.get("email") or "").casefold():
        raise HTTPException(status_code=403, detail="Sign in using the email address that received this invitation.")
    if not current_user.get("email_verified"):
        raise HTTPException(status_code=403, detail="Verify this email address before accepting the invitation.")
    profile_ref = access_document(db, current_user["uid"])
    organization_ref = db.collection("organizations").document(invite["org_id"])
    now = datetime.now(timezone.utc).isoformat()
    transaction = db.transaction()

    @firestore.transactional
    def consume(transaction):
        fresh_invite = invite_ref.get(transaction=transaction)
        profile_snapshot = profile_ref.get(transaction=transaction)
        organization_snapshot = organization_ref.get(transaction=transaction)
        if not fresh_invite.exists or (fresh_invite.to_dict() or {}).get("used"):
            raise HTTPException(status_code=410, detail="This invitation has already been used.")
        if not organization_snapshot.exists:
            raise HTTPException(status_code=404, detail="Organization not found.")
        fresh_invite_data = fresh_invite.to_dict() or {}
        if (current_user.get("email") or "").casefold() != (fresh_invite_data.get("email") or "").casefold():
            raise HTTPException(status_code=403, detail="Sign in using the email address that received this invitation.")
        if not current_user.get("email_verified"):
            raise HTTPException(status_code=403, detail="Verify this email address before accepting the invitation.")
        if datetime.now(timezone.utc) >= datetime.fromisoformat(fresh_invite_data.get("expires_at", "2000-01-01T00:00:00+00:00")):
            raise HTTPException(status_code=410, detail="This invitation has expired.")
        profile = profile_snapshot.to_dict() or {}
        existing_org = profile.get("org_id")
        if profile.get("role") not in {"customer", "org_admin"} or profile.get("family_id") or (existing_org and existing_org != invite["org_id"]):
            raise HTTPException(status_code=409, detail="This account already has an incompatible organization role.")
        transaction.update(invite_ref, {"used": True, "used_by": current_user["uid"], "used_at": now})
        transaction.set(profile_ref, {**profile, "uid": current_user["uid"], "email": current_user.get("email"), "display_name": profile.get("display_name") or invite.get("name"), "role": "org_admin", "org_id": invite["org_id"], "department_id": None, "updated_at": now}, merge=True)
        transaction.update(organization_ref, {"member_uids": firestore.ArrayUnion([current_user["uid"]]), "updated_at": now})
        return True

    try:
        consume(transaction)
        audit = begin_admin_action({**current_user, "role": "org_admin"}, "accept_org_invite", "organization", invite["org_id"], invite["org_id"])
        finish_admin_action(audit, "succeeded", {"invited_role": "org_admin"})
        return {"success": True, "organization_id": invite["org_id"], "message": "Organization administrator access granted. Sign in again to refresh your workspace."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Unable to accept this invitation.") from exc
