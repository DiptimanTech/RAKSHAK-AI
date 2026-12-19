"""Grant the Firebase admin custom claim to an existing account.

Run from the backend folder:
    python -m app.scripts.grant_admin owner@example.com
"""

import argparse

from firebase_admin import auth

from app.integrations.firebase_admin import initialize_firebase


def main() -> None:
    parser = argparse.ArgumentParser(description="Grant the RAKSHAK AI administrator role.")
    parser.add_argument("email", help="Email address of an existing Firebase Auth account")
    email = parser.parse_args().email.strip()

    if initialize_firebase() is None:
        parser.error("Firebase is unavailable. Configure FIREBASE_CREDENTIALS first.")

    user = auth.get_user_by_email(email)
    claims = dict(user.custom_claims or {})
    claims.pop("support", None)
    claims["admin"] = True
    auth.set_custom_user_claims(user.uid, claims)
    print(f"Administrator access granted to {user.email} ({user.uid}).")
    print("Ask them to sign out and sign in again to refresh their Firebase ID token.")


if __name__ == "__main__":
    main()

