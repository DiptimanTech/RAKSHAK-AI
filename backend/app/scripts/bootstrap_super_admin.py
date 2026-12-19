"""Set the first platform super-admin explicitly from a trusted operator shell."""

import argparse

from firebase_admin import auth

from app.integrations.firebase_admin import get_firestore_client, initialize_firebase
from app.services.account_access_service import access_document, update_profile_role


def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap the first RAKSHAK AI super administrator.")
    parser.add_argument("email", help="Existing Firebase Auth email for the initial super-admin")
    email = parser.parse_args().email.strip().lower()

    if initialize_firebase() is None:
        parser.error("Firebase is unavailable. Configure backend/.env first.")
    db = get_firestore_client()
    if db is None:
        parser.error("Firestore is unavailable.")

    user = auth.get_user_by_email(email)
    current_super_admins = [
        document.id
        for document in db.collection("account_access").where("role", "==", "super_admin").stream()
    ]
    if current_super_admins and user.uid not in current_super_admins:
        parser.error("A super-admin is already configured. Use the protected admin workflow to change access.")

    profile_snapshot = access_document(db, user.uid).get()
    profile = profile_snapshot.to_dict() or {}
    if profile.get("status", "active") != "active" or user.disabled:
        parser.error("The selected Firebase account is disabled or blocked.")

    update_profile_role(
        db,
        user.uid,
        "super_admin",
        email=user.email,
        display_name=user.display_name,
        status="active",
        org_id=None,
        department_id=None,
    )
    claims = dict(user.custom_claims or {})
    claims.pop("support", None)
    claims["admin"] = True
    auth.set_custom_user_claims(user.uid, claims)
    auth.revoke_refresh_tokens(user.uid)
    print(f"Super-admin access granted to {user.email}.")
    print("Sign out and sign back in to refresh the Firebase token.")


if __name__ == "__main__":
    main()
