
import os
import logging
from pathlib import Path

import firebase_admin
from firebase_admin import credentials, firestore
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

# Project root directory
PROJECT_ROOT = Path(__file__).resolve().parents[3]

# Load environment variables from the root .env file
load_dotenv(PROJECT_ROOT / "backend" / ".env")

_firebase_app = None
_firestore_client = None


def initialize_firebase():
    """Initialize Firebase Admin SDK and Firestore."""
    global _firebase_app, _firestore_client

    if _firestore_client is not None:
        return _firestore_client

    # Reuse an already initialized default Firebase app
    try:
        _firebase_app = firebase_admin.get_app()
        _firestore_client = firestore.client(_firebase_app)
        return _firestore_client
    except ValueError:
        pass

    credentials_path = os.getenv("FIREBASE_CREDENTIALS")

    if not credentials_path:
        logger.warning("FIREBASE_CREDENTIALS is not configured.")
        return None

    credentials_file = Path(credentials_path)

    if not credentials_file.is_absolute():
        credentials_file = PROJECT_ROOT / credentials_file

    if not credentials_file.is_file():
        raise FileNotFoundError(
            f"Firebase credentials file not found: {credentials_file}"
        )

    try:
        cred = credentials.Certificate(str(credentials_file))

        _firebase_app = firebase_admin.initialize_app(cred)
        _firestore_client = firestore.client(_firebase_app)

        logger.info("Firebase and Firestore initialized successfully.")

        return _firestore_client

    except Exception:
        logger.exception("Firebase initialization failed.")
        raise


def get_firestore_client():
    """Get the initialized Firestore client."""
    if _firestore_client is not None:
        return _firestore_client

    return initialize_firebase()
