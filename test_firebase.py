
from backend.app.integrations.firebase_admin import get_firestore_client


def test_firebase_connection():
    print("Connecting to Firebase...")

    try:
        db = get_firestore_client()

        if db is None:
            print("FAILED: Firebase credentials are not configured.")
            return

        # Test Firestore read access
        collection = db.collection("firebase_connection_test")
        documents = list(collection.limit(1).stream())

        print("SUCCESS: Firebase connected!")
        print("SUCCESS: Firestore is accessible!")
        print(f"Existing test documents: {len(documents)}")

    except Exception as error:
        print("FIREBASE CONNECTION FAILED")
        print(f"Error: {type(error).__name__}: {error}")


if __name__ == "__main__":
    test_firebase_connection()
