
from fastapi import APIRouter, Depends, HTTPException, status

from app.dependencies import get_current_user
from app.integrations.firebase_admin import get_firestore_client

router = APIRouter(
    prefix="/organization",
    tags=["Organization"]
)


@router.get("/status")
async def organization_status(
    current_user: dict = Depends(get_current_user)
):
    """Check the organization module status."""

    return {
        "success": True,
        "module": "Organization Management",
        "status": "available"
    }


@router.get("/my-organization")
async def get_my_organization(
    current_user: dict = Depends(get_current_user)
):
    """Retrieve organizations associated with the authenticated user."""

    if current_user.get("role") == "employee":
        from app.services.organization_access_service import OrganizationAccessService
        return {"success": True, "count": 1, "organizations": [], "employee": OrganizationAccessService().get_employee_summary(current_user)}

    if current_user.get("role") == "org_admin":
        from app.services.organization_access_service import OrganizationAccessService
        service = OrganizationAccessService()
        organization_id = service.org_id_for_admin(current_user)
        organization = service.get_org(organization_id)
        return {"success": True, "count": 1, "organizations": [{"organization_id": organization_id, "name": organization.get("name"), "role": "org_admin"}]}

    if current_user.get("role") != "customer":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organization membership is not available for this account.")

    db = get_firestore_client()

    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Organization database is unavailable."
        )

    try:
        documents = db.collection("organizations").where(
            "member_uids",
            "array_contains",
            current_user["uid"]
        ).stream()

        organizations = []

        for document in documents:
            organization = document.to_dict()
            organization["organization_id"] = document.id
            organizations.append(organization)

        return {
            "success": True,
            "count": len(organizations),
            "organizations": organizations
        }

    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to retrieve organization records."
        ) from exc
