
import hashlib
import logging
from pathlib import Path

from fastapi import UploadFile
from starlette.concurrency import run_in_threadpool

from app.integrations.firebase_admin import get_firestore_client
from app.integrations.virustotal import virustotal

logger = logging.getLogger(__name__)

MAX_FILE_SIZE = 200 * 1024 * 1024
FILE_TOO_LARGE = "File exceeds the 200 MB size limit."


class FileTooLarge(ValueError):
    """The upload exceeds the file size limit."""


class FileService:
    """Handles file validation and user file metadata."""

    async def validate_upload(self, file: UploadFile, owner_uid: str, scan: bool = False) -> dict:
        """Validate an upload and optionally submit it to the public VirusTotal API."""

        filename = (file.filename or "").strip()

        if (
            not filename
            or filename in {".", ".."}
            or "/" in filename
            or "\\" in filename
            or Path(filename).name != filename
        ):
            raise ValueError("Invalid filename.")

        extension = Path(filename).suffix.lower()

        size_bytes = 0
        digest = hashlib.sha256() if scan else None
        if file.size is not None and file.size > MAX_FILE_SIZE:
            raise FileTooLarge(FILE_TOO_LARGE)

        while chunk := await file.read(1024 * 1024):
            size_bytes += len(chunk)
            if size_bytes > MAX_FILE_SIZE:
                raise FileTooLarge(FILE_TOO_LARGE)
            if digest is not None:
                digest.update(chunk)

        if not size_bytes:
            raise ValueError("Uploaded file is empty.")

        result = {
            "success": True,
            "message": "File validation successful. File was not stored.",
            "filename": filename,
            "extension": extension,
            "size_bytes": size_bytes,
            "owner_uid": owner_uid,
            "storage_status": "pending_integration",
        }
        if digest is not None:
            sha256 = digest.hexdigest()
            scan_result = await run_in_threadpool(virustotal.scan_file, file.file, filename, size_bytes, sha256)
            result["sha256"] = sha256
            result["scan"] = scan_result
            result["message"] = (
                "VirusTotal accepted the file for analysis."
                if scan_result["status"] == "submitted"
                else "An existing VirusTotal report matched this file. The file was not uploaded to VirusTotal."
            )
        return result

    def get_user_files(self, owner_uid: str) -> dict:
        """Retrieve file metadata belonging only to the specified user."""

        db = get_firestore_client()

        if db is None:
            raise RuntimeError("File database is unavailable.")

        try:
            documents = (
                db.collection("user_files")
                .where("owner_uid", "==", owner_uid)
                .stream()
            )

            results = []

            for document in documents:
                file_data = document.to_dict() or {}
                file_data["file_id"] = document.id
                results.append(file_data)

            return {
                "success": True,
                "count": len(results),
                "files": results,
            }

        except Exception:
            logger.exception("Unable to retrieve file records.")
            raise RuntimeError("Unable to retrieve file records.") from None


file_service = FileService()
