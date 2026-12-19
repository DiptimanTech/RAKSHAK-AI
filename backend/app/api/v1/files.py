
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    status,
)
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.dependencies import get_current_customer
from app.integrations.virustotal import VirusTotalFileError
from app.services.file_service import FILE_TOO_LARGE, MAX_FILE_SIZE, FileTooLarge, file_service


router = APIRouter(
    prefix="/files",
    tags=["File Management"],
)


MAX_MULTIPART_SIZE = MAX_FILE_SIZE + 64 * 1024


class UploadBodyTooLarge(MultiPartException):
    """Stop multipart parsing so the temporary upload is closed."""


class SingleFileParser(MultiPartParser):
    """Bound multipart headers and keep large file contents in the spooled request file."""

    header_bytes = 0

    def count_header_bytes(self, size: int) -> None:
        self.header_bytes += size
        if self.header_bytes > 16 * 1024:
            raise MultiPartException("File upload headers are too large.")

    def on_header_field(self, data: bytes, start: int, end: int) -> None:
        self.count_header_bytes(end - start)
        super().on_header_field(data, start, end)

    def on_header_value(self, data: bytes, start: int, end: int) -> None:
        self.count_header_bytes(end - start)
        super().on_header_value(data, start, end)


async def bounded_upload_stream(request: Request):
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_MULTIPART_SIZE:
            raise UploadBodyTooLarge(FILE_TOO_LARGE)
        yield chunk


@router.post("/validate", openapi_extra={
    "requestBody": {"required": True, "content": {
        "multipart/form-data": {"schema": {
            "type": "object", "required": ["file"],
            "properties": {"file": {"type": "string", "format": "binary"}},
        }},
    }},
})
async def validate_file(
    request: Request,
    scan: bool = False,
    current_user: dict = Depends(get_current_customer),
):
    """Validate an upload, or check it with public VirusTotal when scan is true."""
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if content_type != "multipart/form-data":
        raise HTTPException(status_code=415, detail="Upload a file as multipart form data.")
    content_length = request.headers.get("content-length")
    try:
        if content_length is not None and int(content_length) > MAX_MULTIPART_SIZE:
            raise UploadBodyTooLarge(FILE_TOO_LARGE)
        parser = SingleFileParser(request.headers, bounded_upload_stream(request), max_files=1, max_fields=0)
        form = await parser.parse()
        try:
            file = form.get("file")
            if not isinstance(file, UploadFile):
                raise HTTPException(status_code=422, detail="Choose a file to upload.")
            return await file_service.validate_upload(file=file, owner_uid=current_user["uid"], scan=scan)
        finally:
            await form.close()
    except (FileTooLarge, UploadBodyTooLarge) as exc:
        raise HTTPException(
            status_code=413,
            detail=FILE_TOO_LARGE,
        ) from exc
    except VirusTotalFileError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except MultiPartException as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/my-files")
async def get_my_files(
    current_user: dict = Depends(get_current_customer),
):
    """Retrieve files belonging to the authenticated user."""

    try:
        return file_service.get_user_files(
            owner_uid=current_user["uid"],
        )

    except RuntimeError as exc:
        message = str(exc)

        if "database is unavailable" in message.lower():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="File database is unavailable.",
            ) from exc

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to retrieve file records.",
        ) from exc
