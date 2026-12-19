"""Idempotently create canonical Firestore access profiles for Firebase users."""

import argparse

from firebase_admin import auth

from app.integrations.firebase_admin import get_firestore_client, initialize_firebase
from app.services.account_access_service import access_document, ensure_account_access


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill account_access records without deleting existing data.")
    parser.add_argument("--apply", action="store_true", help="Write missing profiles. Without this flag, only report counts.")
    args = parser.parse_args()

    if initialize_firebase() is None:
        parser.error("Firebase is unavailable. Configure backend/.env first.")
    db = get_firestore_client()
    if db is None:
        parser.error("Firestore is unavailable.")

    users_seen = 0
    profiles_missing = 0
    profiles_created = 0
    for user in auth.list_users().iterate_all():
        users_seen += 1
        snapshot = access_document(db, user.uid).get()
        if snapshot.exists:
            continue
        profiles_missing += 1
        if args.apply:
            ensure_account_access(
                db,
                uid=user.uid,
                claims=user.custom_claims or {},
                email=user.email,
                display_name=user.display_name,
            )
            profiles_created += 1

    family_memberships_linked = 0
    family_membership_conflicts = 0
    for family_snapshot in db.collection("families").stream():
        family = family_snapshot.to_dict() or {}
        for uid in set(family.get("member_uids", [])):
            profile_ref = access_document(db, uid)
            profile_snapshot = profile_ref.get()
            if not profile_snapshot.exists:
                continue
            profile = profile_snapshot.to_dict() or {}
            existing_family_id = profile.get("family_id")
            if existing_family_id == family_snapshot.id:
                continue
            if existing_family_id or profile.get("role") != "customer":
                family_membership_conflicts += 1
                continue
            if args.apply:
                profile_ref.update({"family_id": family_snapshot.id})
            family_memberships_linked += 1

    print(f"Firebase accounts inspected: {users_seen}")
    print(f"Missing access profiles: {profiles_missing}")
    print(f"Profiles created: {profiles_created}")
    family_label = "Legacy family memberships linked" if args.apply else "Legacy family memberships eligible to link"
    print(f"{family_label}: {family_memberships_linked}")
    print(f"Family membership conflicts skipped: {family_membership_conflicts}")
    if not args.apply:
        print("Dry run only. Re-run with --apply to create missing profiles.")
    print("Existing Firestore data was not deleted. Existing profile roles and non-empty family links were not overwritten.")


if __name__ == "__main__":
    main()
