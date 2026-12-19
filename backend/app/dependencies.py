
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

import firebase_admin
from firebase_admin import auth

from app.integrations.firebase_admin import initialize_firebase
from app.services.account_access_service import ensure_account_access


bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(
        bearer_scheme
    )
):
    """Verify Firebase ID token and return authenticated user."""

    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required."
        )

    try:
        firestore_client = initialize_firebase()

        if firestore_client is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Firebase is not configured."
            )

        firebase_app = firebase_admin.get_app()

        decoded_token = auth.verify_id_token(
            credentials.credentials,
            app=firebase_app,
            check_revoked=True
        )

        uid = decoded_token.get("uid")
        if not uid:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.")

        access = ensure_account_access(
            firestore_client,
            uid=uid,
            claims=decoded_token,
            email=decoded_token.get("email"),
            display_name=decoded_token.get("name"),
        )
        if access.get("status", "active") != "active":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "account_blocked", "message": "This account is blocked. Contact support for assistance."},
            )

        if access.get("password_change_required") and request.url.path not in {
            "/api/v1/auth/session",
            "/api/v1/auth/password-change/complete",
        }:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "password_change_required", "message": "Change your temporary password before continuing."},
            )

        return {
            "uid": uid,
            "email": decoded_token.get("email") or access.get("email"),
            "email_verified": decoded_token.get("email_verified", False),
            "name": access.get("display_name") or decoded_token.get("name"),
            "picture": decoded_token.get("picture"),
            "admin": access.get("role") in {"legacy_admin", "super_admin"},
            "support": access.get("role") == "support",
            "role": access.get("role", "customer"),
            "status": access.get("status", "active"),
            "org_id": access.get("org_id"),
            "department_id": access.get("department_id"),
            "family_id": access.get("family_id"),
            "username": access.get("username"),
            "password_change_required": access.get("password_change_required", False),
        }

    except HTTPException:
        raise

    except auth.InvalidIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token."
        )

    except auth.ExpiredIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired."
        )

    except auth.RevokedIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has been revoked."
        )

    except auth.UserDisabledError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is disabled."
        )

    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is unavailable."
        ) from exc


async def get_current_customer(
    current_user: dict = Depends(get_current_user),
):
    """Reject staff sessions from customer-only endpoints."""

    if current_user.get("role") in {"legacy_admin", "super_admin", "support", "org_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff accounts can only access their assigned workspace. Sign out and use a customer account for other features.",
        )
    return current_user


async def get_current_family_user(current_user: dict = Depends(get_current_user)):
    """Keep family membership separate from organization and staff roles."""

    if current_user.get("role") != "customer" or current_user.get("org_id"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Family access is available only to personal accounts.",
        )
    return current_user


async def get_current_support(
    current_user: dict = Depends(get_current_user),
):
    """Allow only support-team accounts to use the support desk API."""

    if current_user.get("role") != "support":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Support-team access required.",
        )
    return current_user


async def get_current_super_admin(current_user: dict = Depends(get_current_user)):
    if current_user.get("role") != "super_admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Super-administrator access required.")
    return current_user


async def get_current_org_admin(current_user: dict = Depends(get_current_user)):
    if current_user.get("role") != "org_admin" or not current_user.get("org_id"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organization-administrator access required.")
    return current_user
