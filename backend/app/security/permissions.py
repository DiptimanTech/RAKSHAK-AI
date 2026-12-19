
from fastapi import Depends, HTTPException, status

from app.dependencies import get_current_user


def require_admin(
    current_user: dict = Depends(get_current_user)
) -> dict:
    """
    Allow access only to authenticated administrators.

    Admin status comes from the verified Firebase token
    custom claim returned by get_current_user.
    """

    if current_user.get("admin") is not True or current_user.get("support") is True:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required."
        )

    return current_user


def check_resource_owner(
    resource_owner_uid: str,
    current_user: dict
) -> bool:
    """
    Check whether the authenticated user owns a resource
    or has administrator privileges.
    """

    if not resource_owner_uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resource owner information is missing."
        )

    if current_user.get("support") is True:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Support-team accounts cannot access customer resources."
        )

    if current_user.get("admin") is True:
        return True

    if current_user.get("uid") != resource_owner_uid:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this resource."
        )

    return True



