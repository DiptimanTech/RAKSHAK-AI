
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import AnyHttpUrl, BaseModel

from app.integrations.firebase_admin import get_firestore_client

router = APIRouter(
    prefix="/news",
    tags=["Cyber Fraud News"]
)

logger = logging.getLogger(__name__)


class CyberNewsResponse(BaseModel):
    id: str
    title: str
    publisher: str
    original_url: AnyHttpUrl
    publication_date: Optional[str] = None
    location: Optional[str] = None
    verification_status: str
    summary: Optional[str] = None
    summary_type: str = "original"
    content: Optional[str] = None
    image_url: Optional[AnyHttpUrl] = None
    category: Optional[str] = None
    managed: bool = False


def _managed_news_item(news_id: str, article: dict) -> dict:
    return {
        "id": f"MANAGED-{news_id}",
        "title": article.get("title", "Untitled advisory"),
        "publisher": article.get("publisher", "RAKSHAK AI"),
        "original_url": article.get("original_url"),
        "publication_date": article.get("publication_date"),
        "location": "India",
        "verification_status": "admin_published",
        "summary": article.get("summary"),
        "summary_type": "admin_summary",
        "content": article.get("content"),
        "image_url": article.get("image_url"),
        "category": article.get("category"),
        "managed": True,
    }


def _get_published_admin_news(limit: int) -> list[dict]:
    try:
        db = get_firestore_client()
        if db is None:
            return []
        documents = db.collection("managed_news").where("status", "==", "published").stream()
        articles = [_managed_news_item(document.id, document.to_dict() or {}) for document in documents]
        articles.sort(key=lambda article: article.get("publication_date") or "", reverse=True)
        return articles[:limit]
    except Exception:
        logger.exception("Unable to retrieve administrator-published news.")
        return []


@router.get("/", response_model=list[CyberNewsResponse])
async def get_cyber_news(
    location: Optional[str] = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50)
):
    """Return only published updates created in the administrator news studio."""

    del location
    return _get_published_admin_news(limit)


@router.get("/{news_id}", response_model=CyberNewsResponse)
async def get_news_details(news_id: str):
    """
    Retrieve a specific cyber-fraud news article.
    """

    if news_id.startswith("MANAGED-"):
        managed_id = news_id.removeprefix("MANAGED-")
        try:
            db = get_firestore_client()
            if db is None:
                raise HTTPException(status_code=503, detail="News database is unavailable.")
            snapshot = db.collection("managed_news").document(managed_id).get()
            article = snapshot.to_dict() if snapshot.exists else None
            if not article or article.get("status") != "published":
                raise HTTPException(status_code=404, detail="News article not found.")
            return _managed_news_item(managed_id, article)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=500, detail="Unable to retrieve news article.") from exc

    raise HTTPException(status_code=404, detail="News article not found.")
