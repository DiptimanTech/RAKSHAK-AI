"""Privacy-preserving attack-attempt events and server-calculated scores."""

import hashlib
import logging
from datetime import datetime, timezone

from firebase_admin import firestore
from fastapi import HTTPException, status

from app.config import ATTACK_ATTEMPT_SCORE_PENALTY
from app.integrations.firebase_admin import get_firestore_client

logger = logging.getLogger(__name__)


def safety_score_for_attempts(attempts: int) -> int:
    return max(0, 100 - ATTACK_ATTEMPT_SCORE_PENALTY * max(0, attempts))


def risk_band_for_score(score: int) -> str:
    if score >= 80:
        return "low"
    if score >= 60:
        return "medium"
    if score >= 40:
        return "high"
    return "critical"


def content_hash_for_user(user_id: str, content: str) -> str:
    normalized_content = content.strip()
    return hashlib.sha256(f"{user_id}\0{normalized_content}".encode("utf-8")).hexdigest()


def attack_event_id(user_id: str, content_hash: str, org_id: str | None = None) -> str:
    scope = f"org:{org_id}" if org_id else "personal"
    return hashlib.sha256(f"{scope}\0{user_id}\0{content_hash}".encode("utf-8")).hexdigest()


class AttackEventService:
    COLLECTION_NAME = "attack_events"
    COUNTED_VERDICTS = {"suspicious", "malicious"}
    VERDICT_RANK = {"suspicious": 1, "malicious": 2}

    def __init__(self):
        self.db = get_firestore_client()
        if self.db is None:
            raise RuntimeError("Attack-event database is unavailable.")

    def record_detection(
        self,
        *,
        user_id: str,
        content: str,
        scan_type: str,
        verdict: str,
        org_id: str | None = None,
    ) -> dict | None:
        if verdict not in self.COUNTED_VERDICTS:
            return None
        if not user_id or not content.strip():
            raise ValueError("A user and scanned content are required to record an attack event.")

        content_hash = content_hash_for_user(user_id, content)
        event_id = attack_event_id(user_id, content_hash, org_id)
        reference = self.db.collection(self.COLLECTION_NAME).document(event_id)
        now = datetime.now(timezone.utc).isoformat()

        @firestore.transactional
        def upsert(transaction):
            snapshot = reference.get(transaction=transaction)
            if snapshot.exists:
                existing = snapshot.to_dict() or {}
                scan_types = sorted(set(existing.get("scan_types", [existing.get("type", scan_type)])) | {scan_type})
                latest_verdict = max(
                    (existing.get("verdict", "suspicious"), verdict),
                    key=lambda value: self.VERDICT_RANK.get(value, 0),
                )
                changes = {
                    "scan_types": scan_types,
                    "verdict": latest_verdict,
                    "last_detected_at": now,
                }
                transaction.update(reference, changes)
                return False

            transaction.create(reference, {
                "event_id": event_id,
                "user_id": user_id,
                "org_id": org_id,
                "type": scan_type,
                "scan_types": [scan_type],
                "verdict": verdict,
                "content_hash": content_hash,
                "detected_at": now,
                "last_detected_at": now,
            })
            return True

        created = upsert(self.db.transaction())
        return {"event_id": event_id, "created": created, "type": scan_type, "verdict": verdict}

    def get_member_summary(self, user_id: str, *, org_id: str | None = None, personal_only: bool = False) -> dict:
        if not user_id:
            raise HTTPException(status_code=401, detail="Authenticated user information is missing.")
        try:
            documents = self.db.collection(self.COLLECTION_NAME).where("user_id", "==", user_id).stream()
            attack_types: dict[str, int] = {}
            attempts = 0
            for document in documents:
                event = document.to_dict() or {}
                if event.get("verdict") not in self.COUNTED_VERDICTS:
                    continue
                if org_id is not None and event.get("org_id") != org_id:
                    continue
                if personal_only and event.get("org_id") is not None:
                    continue
                attempts += 1
                for scan_type in event.get("scan_types") or [event.get("type", "unknown")]:
                    attack_types[scan_type] = attack_types.get(scan_type, 0) + 1
            score = safety_score_for_attempts(attempts)
            return {
                "attempts_detected": attempts,
                "safety_score": score,
                "risk_percent": 100 - score,
                "risk_band": risk_band_for_score(score),
                "attack_types": attack_types,
            }
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Unable to calculate the member safety score.")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Safety score data is temporarily unavailable.",
            ) from exc

