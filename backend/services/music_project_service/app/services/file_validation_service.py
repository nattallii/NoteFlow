import io
import pathlib
import uuid

from fastapi import HTTPException, status, UploadFile
from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader

from app.core.config import settings


ALLOWED = {
    ".jpg": ("image/jpeg", ["ffd8ff"]),
    ".jpeg": ("image/jpeg", ["ffd8ff"]),
    ".png": ("image/png", ["89504e470d0a1a0a"]),
    ".pdf": ("application/pdf", ["25504446"]),
}


class FileValidationError(HTTPException):
    pass


def validate_extension(filename: str) -> tuple[str, str]:
    suffix = pathlib.PurePath(filename or "").suffix.lower()
    if suffix not in ALLOWED:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Unsupported file type")
    return suffix, ALLOWED[suffix][0]


async def validate_upload(upload: UploadFile) -> tuple[bytes, str, str, int | None]:
    extension, expected_mime = validate_extension(upload.filename or "")
    data = await upload.read()
    if len(data) > settings.MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Uploaded file exceeds the configured size limit")
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Uploaded file is empty")

    signatures = ALLOWED[extension][1]
    if not any(data.startswith(bytes.fromhex(signature)) for signature in signatures):
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "File signature does not match its extension")

    page_count = None
    if extension == ".pdf":
        try:
            reader = PdfReader(io.BytesIO(data))
            page_count = len(reader.pages)
            if page_count == 0:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "PDF contains no pages")
            if page_count > settings.MAX_PDF_PAGE_COUNT:
                raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "PDF page count exceeds the configured limit")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Corrupted or invalid PDF") from exc
    else:
        try:
            with Image.open(io.BytesIO(data)) as image:
                image.verify()
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Corrupted or invalid image") from exc

    return data, expected_mime, extension, page_count


def build_storage_filename(extension: str) -> tuple[str, str]:
    storage_filename = f"{uuid.uuid4().hex}{extension}"
    object_name = f"projects/{uuid.uuid4().hex}/{storage_filename}"
    return storage_filename, object_name
