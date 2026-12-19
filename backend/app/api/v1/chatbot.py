
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.dependencies import get_current_customer
from app.services.support_chat_service import support_chat_service


router = APIRouter(
    prefix="/chatbot",
    tags=["AI Chatbot"]
)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=3000)


class ChatbotMessageRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=12)


@router.post("/message")
async def send_chatbot_message(
    request: ChatbotMessageRequest,
    current_user: dict = Depends(get_current_customer)
):
    """Reply to a product-support conversation using the AI fallback system."""

    messages = [
        {"role": message.role, "content": message.content.strip()}
        for message in request.messages
        if message.content.strip()
    ]

    if not messages or messages[-1]["role"] != "user":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The latest chat message must be a non-empty user message."
        )

    try:
        result = await support_chat_service.reply(messages)
        response = {
            "success": True,
            "reply": result["reply"],
            "handoff_recommended": result["handoff_recommended"],
            "handoff_reason": result["handoff_reason"],
            "provider": result["provider"],
            "model": result["model"],
        }
        if result.get("category"):
            response["category"] = result["category"]
        return response

    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI support assistant is temporarily unavailable. You can submit a support ticket instead."
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to process the threat analysis request."
        ) from exc


@router.get("/status")
async def chatbot_status():
    """Check chatbot API and AI analysis integration status."""
    return support_chat_service.get_status()
