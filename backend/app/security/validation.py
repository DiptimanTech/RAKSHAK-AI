
import re
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException, status
from pydantic import EmailStr


ALLOWED_FILE_EXTENSIONS = {
    ".pdf",
    ".png",
    ".jpg",
    ".jpeg",
    ".doc",
    ".docx",
    ".txt",
    ".csv"
}

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB


def validate_url(url: str) -> str:
    """Validate an HTTP or HTTPS URL."""

    if not url or not url.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="URL cannot be empty."
        )

    url = url.strip()

    try:
        parsed = urlparse(url)

        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or any(char.isspace() for char in url)
            or parsed.username is not None
            or parsed.password is not None
        ):
            raise ValueError("Invalid URL")

        parsed.hostname.encode("idna")

        if parsed.port is not None and not (1 <= parsed.port <= 65535):
            raise ValueError("Invalid port")

    except (ValueError, UnicodeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide a valid HTTP or HTTPS URL."
        )

    return url


def validate_email(email: str) -> str:
    """Validate an email address."""

    if not email or not email.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email address cannot be empty."
        )

    try:
        validated = EmailStr._validate(email.strip())
        return str(validated)
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid email address."
        )


def validate_filename(filename: str) -> str:
    """Validate an uploaded filename and its extension."""

    if not filename or not filename.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Filename cannot be empty."
        )

    filename = filename.strip()

    if (
        filename in {".", ".."}
        or Path(filename).name != filename
        or "/" in filename
        or "\\" in filename
        or any(ord(char) < 32 for char in filename)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename."
        )

    extension = Path(filename).suffix.lower()

    if extension not in ALLOWED_FILE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File type is not allowed."
        )

    return filename


def validate_file_size(file_size: int) -> bool:
    """Ensure uploaded files do not exceed 10 MB."""

    if file_size < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file size."
        )

    if file_size > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File size exceeds the 10 MB limit."
        )

    return True
