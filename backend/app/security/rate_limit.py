
import logging

from fastapi import HTTPException, Request, status
from slowapi import Limiter
from slowapi.util import get_remote_address

logger = logging.getLogger(__name__)

# Create a shared rate limiter using the client's IP address.
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["200 per day", "50 per hour"],
    headers_enabled=True
)


def get_rate_limit_status(request: Request) -> dict:
    """
    Return basic information about the rate-limit configuration.
    """

    return {
        "enabled": True,
        "default_limits": [
            "200 requests per day",
            "50 requests per hour"
        ],
        "client_ip": get_remote_address(request)
    }


def enforce_content_size(
    content_length: int | None,
    max_size_bytes: int = 10 * 1024 * 1024
) -> bool:
    """
    Reject requests whose declared content size exceeds the limit.
    """

    if content_length is None:
        return True

    if content_length < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid content length."
        )

    if content_length > max_size_bytes:
        logger.warning(
            "Request rejected because content size exceeded the limit."
        )

        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Request content is too large."
        )

    return True
