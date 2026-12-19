import asyncio
import json
import logging
import os
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.ai.local_model import LocalModelProvider, local_model_configured
from app.dependencies import get_current_customer

logger = logging.getLogger(__name__)
router = APIRouter(
    prefix="/protection",
    tags=["Protection Summary"],
    dependencies=[Depends(get_current_customer)],
)

Tool = Literal["url", "qr", "ip", "file"]
Outcome = Literal["malicious", "suspicious", "pending", "unknown", "no_flags", "unsupported"]

# Match the detection engine's hosted tier order and model settings.
HOSTED_TIERS = (
    ("gemini", "gemini-2.5-flash", "https://generativelanguage.googleapis.com/v1beta/models"),
    ("groq", "llama-3.3-70b-versatile", "https://api.groq.com/openai/v1/chat/completions"),
    ("cerebras", "llama-3.3-70b", "https://api.cerebras.ai/v1/chat/completions"),
    ("openrouter", "openai/gpt-4o-mini", "https://openrouter.ai/api/v1/chat/completions"),
    ("mistral", "mistral-small-latest", "https://api.mistral.ai/v1/chat/completions"),
)

PRIORITY = {"malicious": 0, "suspicious": 1, "pending": 2, "unknown": 2, "unsupported": 2, "no_flags": 3}

PRECAUTIONS = {
    "official_channel": "Verify the request through the sender's official website or known phone number.",
    "protect_credentials": "Keep passwords, one-time codes, and payment details private.",
    "use_file_source": "Get an expected attachment or download directly from its official source.",
    "check_more": "Wait for incomplete scans and verify the source before opening anything.",
    "verify_ip_context": "Check connection logs and confirm who owns the IP before making a blocking decision.",
}


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Tool
    outcome: Outcome


class AdviceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    findings: list[Finding] = Field(min_length=1, max_length=4)


@router.get("/tiers")
async def get_protection_tiers():
    return {
        "configured": {
            **{name: bool(os.getenv(f"{name.upper()}_API_KEY")) for name, _, _ in HOSTED_TIERS},
            "local": local_model_configured(),
        },
    }


async def request_plan(client: httpx.AsyncClient, tier: tuple[str, str, str], key: str, prompt: str) -> dict:
    name, default_model, endpoint = tier
    model = os.getenv(f"{name.upper()}_MODEL", default_model)
    async with asyncio.timeout(7):
        if name == "gemini":
            response = await client.post(
                f"{endpoint}/{model.removeprefix('models/')}:generateContent",
                headers={"x-goog-api-key": key},
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json"},
                },
            )
            response.raise_for_status()
            parts = response.json()["candidates"][0]["content"]["parts"]
            content = "".join(part.get("text", "") for part in parts if not part.get("thought"))
        else:
            response = await client.post(
                endpoint,
                headers={"Authorization": f"Bearer {key}"},
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": prompt}],
                    "response_format": {"type": "json_object"},
                    "temperature": 0.1,
                },
            )
            response.raise_for_status()
            content = response.json()["choices"][0]["message"]["content"]
        plan = json.loads(content)
        if not isinstance(plan, dict):
            raise ValueError("Invalid protection plan.")
        return plan


@router.post("/advice")
async def prioritize_protection_advice(request: AdviceRequest):
    findings = {item.tool: item.outcome for item in request.findings}
    if len(findings) != len(request.findings):
        raise HTTPException(422, detail="Send at most one result per protection tool.")
    local_order = sorted(findings, key=lambda tool: PRIORITY[findings[tool]])
    tips = {"official_channel": PRECAUTIONS["official_channel"]}
    if "url" in findings or "qr" in findings:
        tips["protect_credentials"] = PRECAUTIONS["protect_credentials"]
    if "file" in findings:
        tips["use_file_source"] = PRECAUTIONS["use_file_source"]
    if "ip" in findings:
        tips["verify_ip_context"] = PRECAUTIONS["verify_ip_context"]
    if any(PRIORITY[outcome] == 2 for outcome in findings.values()):
        tips["check_more"] = PRECAUTIONS["check_more"]

    prompt = (
        "Prioritize defensive precautions based on the supplied protection outcomes. "
        "Keep malicious and suspicious results first. Return only a JSON object with "
        "order (all supplied tool IDs exactly once) and tip (one supplied precaution ID). "
        f"Outcomes: {json.dumps(findings)}. Precautions: {json.dumps(tips)}"
    )
    attempts = []
    async with httpx.AsyncClient(follow_redirects=False) as client:
        for tier in HOSTED_TIERS:
            name = tier[0]
            key = os.getenv(f"{name.upper()}_API_KEY")
            if not key:
                continue
            attempts.append(name)
            try:
                plan = await request_plan(client, tier, key, prompt)
                order, tip = plan.get("order"), plan.get("tip")
                if (
                    not isinstance(order, list)
                    or len(order) != len(findings)
                    or any(not isinstance(tool, str) for tool in order)
                    or set(order) != set(findings)
                    or not isinstance(tip, str)
                    or tip not in tips
                ):
                    raise ValueError("Invalid protection plan.")
                order.sort(key=lambda tool: PRIORITY[findings[tool]])
                return {"order": order, "tip": tips[tip], "provider": name, "attempts": attempts}
            except (httpx.HTTPError, TimeoutError, ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
                logger.info("Protection advice tier %s unavailable (%s).", name, type(exc).__name__)

    if local_model_configured():
        attempts.append("local")
        tool_names = {"url": "web link", "qr": "QR code destination", "ip": "IP address", "file": "downloaded file"}
        tool_tips = {"url": "protect_credentials", "qr": "protect_credentials", "ip": "verify_ip_context", "file": "use_file_source"}
        primary = local_order[0]
        outcome = findings[primary]
        context = f"The check for the {tool_names[primary]} returned {outcome.replace('_', ' ')}. What precaution should I take?"
        choices = {name: tips[name] for name in ("official_channel", tool_tips[primary])}
        if PRIORITY[outcome] == 2:
            choices["check_more"] = tips["check_more"]
        try:
            tip = await LocalModelProvider().choose_guidance(context, choices)
            return {"order": local_order, "tip": tips[tip], "provider": "local", "attempts": attempts}
        except Exception as exc:
            logger.info("Local protection advice unavailable (%s).", type(exc).__name__)

    default_tip = "check_more" if "check_more" in tips else "official_channel"
    return {"order": local_order, "tip": tips[default_tip], "provider": "rules", "attempts": attempts}
