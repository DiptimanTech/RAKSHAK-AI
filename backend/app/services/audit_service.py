"""Append-only audit records for privileged account and tenant actions."""

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import Depends, HTTPException, Request, status

from app.integrations.firebase_admin import get_firestore_client
from app.dependencies import get_current_user


def begin_admin_action(
    actor: dict,
    action: str,
    resource_type: str,
    resource_id: str | None = None,
    org_id: str | None = None,
):
    db = get_firestore_client()
    if db is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Audit log is unavailable.")
    document_id = uuid4().hex
    reference = db.collection("admin_audit_logs").document(document_id)
    reference.create({
        "audit_id": document_id,
        "actor_uid": actor.get("uid"),
        "actor_email": actor.get("email"),
        "actor_role": actor.get("role"),
        "action": action,
        "resource_type": resource_type,
        "resource_id": resource_id,
        "org_id": org_id,
        "status": "attempted",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return reference


def finish_admin_action(reference, outcome: str, metadata: dict | None = None) -> None:
    changes = {
        "status": outcome,
        "completed_at": datetime.now(timezone.utc).isoformat(),
    }
    if metadata:
        changes["metadata"] = metadata
    reference.update(changes)


async def audit_admin_mutation(request: Request, actor: dict = Depends(get_current_user)):
    """Audit every state-changing action routed through the platform admin API."""

    if request.method not in {"POST", "PUT", "PATCH", "DELETE"}:
        yield
        return
    route = request.scope.get("route")
    resource = getattr(route, "path", request.url.path)
    action = f"{request.method.lower()}:{resource}"
    reference = begin_admin_action(actor, action, "admin_api")
    try:
        yield
    except Exception:
        finish_admin_action(reference, "failed")
        raise
    else:
        finish_admin_action(reference, "succeeded")
