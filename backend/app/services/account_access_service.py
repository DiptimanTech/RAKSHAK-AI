"""Canonical application roles and account status stored in Firestore."""

from datetime import datetime, timezone

from firebase_admin import firestore


ACCOUNT_ACCESS_COLLECTION = "account_access"
SUPPORTED_ROLES = {
    "customer",
    "legacy_admin",
    "support",
    "super_admin",
    "org_admin",
    "employee",
}


def legacy_role_from_claims(claims: dict) -> str:
    """Map existing Firebase claims once, without promoting anyone to super-admin."""

    if claims.get("admin") is True and claims.get("support") is not True:
        return "legacy_admin"
    if claims.get("support") is True and claims.get("admin") is not True:
        return "support"
    return "customer"


def access_document(db, uid: str):
    return db.collection(ACCOUNT_ACCESS_COLLECTION).document(uid)


def ensure_account_access(db, *, uid: str, claims: dict, email: str | None = None, display_name: str | None = None) -> dict:
    """Create a safe default profile for old and newly registered Firebase users."""

    reference = access_document(db, uid)
    now = datetime.now(timezone.utc).isoformat()

    @firestore.transactional
    def ensure(transaction):
        snapshot = reference.get(transaction=transaction)
        if snapshot.exists:
            return snapshot.to_dict() or {}

        profile = {
            "uid": uid,
            "email": email.lower().strip() if email else None,
            "display_name": display_name,
            "role": legacy_role_from_claims(claims),
            "status": "active",
            "org_id": None,
            "department_id": None,
            "family_id": None,
            "username": None,
            "password_change_required": False,
            "created_at": now,
            "updated_at": now,
        }
        transaction.create(reference, profile)
        return profile

    return ensure(db.transaction())


def update_profile_role(db, uid: str, role: str, **fields) -> dict:
    if role not in SUPPORTED_ROLES:
        raise ValueError("Unsupported account role.")
    reference = access_document(db, uid)
    snapshot = reference.get()
    now = datetime.now(timezone.utc).isoformat()
    values = {"role": role, "updated_at": now, **fields}
    if snapshot.exists:
        reference.update(values)
        updated = snapshot.to_dict() or {}
        updated.update(values)
        return updated

    profile = {
        "uid": uid,
        "email": None,
        "display_name": None,
        "role": role,
        "status": "active",
        "org_id": None,
        "department_id": None,
        "family_id": None,
        "username": None,
        "password_change_required": False,
        "created_at": now,
        **values,
    }
    reference.create(profile)
    return profile
