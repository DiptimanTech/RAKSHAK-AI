
import asyncio
import logging

from app.ai.gemini_provider import GeminiProvider
from app.ai.groq_provider import GroqProvider
from app.ai.cerebras_provider import CerebrasProvider
from app.ai.openrouter_provider import OpenRouterProvider
from app.ai.mistral_provider import MistralProvider
from app.ai.local_model import LocalModelProvider


logger = logging.getLogger(__name__)


class AIOrchestrator:

    def __init__(self):

        self.providers = [
            ("gemini", GeminiProvider),
            ("groq", GroqProvider),
            ("cerebras", CerebrasProvider),
            ("openrouter", OpenRouterProvider),
            ("mistral", MistralProvider),
            ("local", LocalModelProvider),
        ]

        self.timeout = 35

    def _validate_result(self, result):

        if not isinstance(result, dict):
            return False

        if result.get("status") != "success":
            return False

        if result.get("verdict") not in {
            "safe",
            "suspicious",
            "malicious",
            "unknown"
        }:
            return False

        return True

    async def analyze(self, text: str) -> dict:

        if not isinstance(text, str) or not text.strip():
            return {
                "status": "unavailable",
                "verdict": "unknown",
                "risk_score": None,
                "confidence": None,
                "provider": None,
                "model": None,
                "explanation": "No valid text was provided.",
                "reasons": []
            }

        attempts = []

        for provider_name, provider_class in self.providers:

            try:
                logger.info(
                    "Trying AI provider: %s",
                    provider_name
                )

                provider = provider_class()

                result = await asyncio.wait_for(
                    provider.analyze(text),
                    timeout=self.timeout
                )

                if not self._validate_result(result):
                    raise ValueError(
                        f"{provider_name} returned an invalid result"
                    )

                logger.info(
                    "AI analysis completed using %s",
                    provider_name
                )

                result["attempts"] = attempts + [provider_name]

                return result

            except Exception as error:

                logger.warning(
                    "Provider %s failed: %s",
                    provider_name,
                    error
                )

                attempts.append(provider_name)

                continue

        logger.error("All AI providers failed.")

        return {
            "status": "unavailable",
            "verdict": "unknown",
            "risk_score": None,
            "confidence": None,
            "provider": None,
            "model": None,
            "explanation": (
                "All cloud AI providers and the local "
                "classifier were unavailable."
            ),
            "reasons": [],
            "attempts": attempts
        }
