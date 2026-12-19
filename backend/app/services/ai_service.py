
import logging

from app.ai.orchestrator import AIOrchestrator

logger = logging.getLogger(__name__)


class AIService:
    """Service layer for RAKSHAK-AI threat analysis."""

    def __init__(self):
        self.orchestrator = AIOrchestrator()

    async def analyze(self, text: str) -> dict:
        """
        Analyze submitted content using the AI provider
        fallback system.
        """

        if not isinstance(text, str) or not text.strip():
            return {
                "status": "unavailable",
                "verdict": "unknown",
                "risk_score": None,
                "confidence": None,
                "provider": None,
                "model": None,
                "explanation": "No valid text was provided.",
                "reasons": [],
                "attempts": []
            }

        try:
            result = await self.orchestrator.analyze(text.strip())

            logger.info(
                "AI analysis completed with status: %s",
                result.get("status")
            )

            return result

        except Exception:
            logger.exception("AI service analysis failed.")

            return {
                "status": "unavailable",
                "verdict": "unknown",
                "risk_score": None,
                "confidence": None,
                "provider": None,
                "model": None,
                "explanation": "AI analysis is temporarily unavailable.",
                "reasons": [],
                "attempts": []
            }


ai_service = AIService()
