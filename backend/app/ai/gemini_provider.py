
import os
import json
import asyncio

from google import genai


class GeminiProvider:

    def __init__(self):
        api_key = os.getenv("GEMINI_API_KEY")

        if not api_key:
            raise ValueError("GEMINI_API_KEY is not configured")

        self.client = genai.Client(api_key=api_key)

        self.model = os.getenv(
            "GEMINI_MODEL",
            "gemini-2.5-flash"
        )

    async def analyze(self, text: str) -> dict:

        prompt = f"""
You are a cybersecurity threat detection assistant
for the Rakshaya project.

Analyze the following text for scams, phishing,
fraud, malicious links, and suspicious activity.

Return ONLY valid JSON in this format:

{{
    "verdict": "safe, suspicious, or malicious",
    "risk_score": 0.0,
    "confidence": 0.0,
    "explanation": "Short explanation",
    "reasons": ["reason 1", "reason 2"]
}}

Risk score and confidence must be between 0 and 1.

If evidence is insufficient, use verdict "unknown".

TEXT TO ANALYZE:
{text}
"""

        try:
            response = await asyncio.wait_for(
                self.client.aio.models.generate_content(
                    model=self.model,
                    contents=prompt
                ),
                timeout=30
            )

            if not response.text:
                raise RuntimeError("Gemini returned an empty response")

            result = json.loads(response.text)

            allowed_verdicts = {
                "safe",
                "suspicious",
                "malicious",
                "unknown"
            }

            if result.get("verdict") not in allowed_verdicts:
                raise ValueError("Invalid Gemini verdict")

            risk_score = float(result["risk_score"])
            confidence = float(result["confidence"])

            if not 0 <= risk_score <= 1:
                raise ValueError("Invalid risk score")

            if not 0 <= confidence <= 1:
                raise ValueError("Invalid confidence")

            return {
                "status": "success",
                "provider": "gemini",
                "model": self.model,
                "verdict": result["verdict"],
                "risk_score": risk_score,
                "confidence": confidence,
                "explanation": result.get("explanation", ""),
                "reasons": result.get("reasons", [])
            }

        except Exception:
            raise
