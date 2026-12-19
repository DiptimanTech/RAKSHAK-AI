
from fastapi import APIRouter

from app.integrations.firebase_admin import get_firestore_client

router = APIRouter()


@router.get("/health")
async def health_check():
    firestore_status = "healthy"
    try:
        db = get_firestore_client()
        if db is None:
            firestore_status = "unavailable"
        else:
            db.collection("support_tickets").limit(1).get()
    except Exception:
        firestore_status = "unavailable"

    overall_status = "healthy" if firestore_status == "healthy" else "degraded"
    return {
        "status": overall_status,
        "message": "RAKSHAK AI backend and database are responding." if overall_status == "healthy" else "RAKSHAK AI backend is responding, but the database is unavailable.",
        "checks": {
            "api": "healthy",
            "firestore": firestore_status,
        },
    }
