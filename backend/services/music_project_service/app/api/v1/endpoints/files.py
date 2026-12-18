from uuid import UUID
from datetime import datetime, timedelta, timezone
import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Response, UploadFile, File, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user_id
from app.db.session import get_db
from app.schemas.file import UploadedFileOut
from app.services.file_service import FileService
from app.services.storage_service import StorageService
from app.models.uploaded_file import UploadedFile
from app.models.guest_uploaded_file import GuestUploadedFile
from app.core.security import get_current_principal
from app.core.config import settings
from app.services.file_validation_service import build_storage_filename, validate_upload
from app.core.guest_limits import enforce_guest_rate_limit

router = APIRouter(tags=["files"])


@router.post("/guest/files")
async def upload_guest_file(
    upload: UploadFile = File(...),
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    if principal["kind"] != "guest":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "A guest session is required")
    enforce_guest_rate_limit(principal)
    data, mime_type, extension, page_count = await validate_upload(upload)
    storage_filename, storage_path = build_storage_filename(extension)
    object_name = f"guests/{principal['guest_session_id']}/{storage_path.removeprefix('sheet-music/')}"
    StorageService().upload(object_name, data, mime_type)
    guest_file = GuestUploadedFile(
        guest_session_id=principal["guest_session_id"],
        original_filename=(upload.filename or "unnamed")[:255],
        storage_filename=storage_filename,
        storage_path=object_name,
        mime_type=mime_type,
        file_extension=extension,
        file_size=len(data),
        page_count=page_count,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=settings.GUEST_SESSION_EXPIRE_MINUTES),
    )
    db.add(guest_file)
    await db.commit()
    await db.refresh(guest_file)
    return {
        "id": str(guest_file.id),
        "guest_session_id": guest_file.guest_session_id,
        "original_filename": guest_file.original_filename,
        "mime_type": guest_file.mime_type,
        "file_extension": guest_file.file_extension,
        "file_size": guest_file.file_size,
        "page_count": guest_file.page_count,
        "expires_at": guest_file.expires_at,
    }


def verify_internal_api_key(x_internal_api_key: str | None = Header(default=None)) -> None:
    from app.core.config import settings
    if not settings.INTERNAL_API_KEY:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Internal API is not configured")
    if not x_internal_api_key or not hmac.compare_digest(x_internal_api_key, settings.INTERNAL_API_KEY):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid internal API key")


@router.post("/projects/{project_id}/files", response_model=UploadedFileOut, status_code=status.HTTP_201_CREATED)
async def upload_file(
    project_id: UUID,
    upload: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await FileService(db, StorageService()).upload(project_id, user_id, upload)


@router.post("/files", response_model=UploadedFileOut, status_code=status.HTTP_201_CREATED)
async def upload_standalone_file(
    upload: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await FileService(db, StorageService()).upload(None, user_id, upload)


@router.get("/projects/{project_id}/files", response_model=list[UploadedFileOut])
async def list_project_files(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await FileService(db, StorageService()).list(project_id, user_id)


@router.get("/files/{file_id}", response_model=UploadedFileOut)
async def get_file(
    file_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await FileService(db, StorageService()).get(file_id, user_id)


@router.get("/files/{file_id}/download")
async def download_file(
    file_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = FileService(db, StorageService())
    uploaded, data = await service.download(file_id, user_id)
    return Response(
        content=data,
        media_type=uploaded.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{uploaded.original_filename}"'},
    )


@router.delete("/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(
    file_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    await FileService(db, StorageService()).delete(file_id, user_id)


@router.get(
    "/internal/files/{file_id}",
    dependencies=[Depends(verify_internal_api_key)],
)
async def get_file_internal(
    file_id: UUID,
    user_id: int,
    project_id: UUID | None = None,
    db: AsyncSession = Depends(get_db),
):
    uploaded = await FileService(db, StorageService()).repo.get_owned(file_id, user_id)
    if uploaded is None or uploaded.project_id != project_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return {
        "id": str(uploaded.id),
        "project_id": str(uploaded.project_id) if uploaded.project_id else None,
        "original_filename": uploaded.original_filename,
        "storage_filename": uploaded.storage_filename,
        "storage_path": uploaded.storage_path,
        "mime_type": uploaded.mime_type,
        "file_extension": uploaded.file_extension,
        "file_size": uploaded.file_size,
        "page_count": uploaded.page_count,
    }


@router.get(
    "/internal/files/{file_id}/download",
    dependencies=[Depends(verify_internal_api_key)],
)
async def download_file_internal(
    file_id: UUID,
    user_id: int,
    project_id: UUID | None = None,
    db: AsyncSession = Depends(get_db),
):
    metadata = await get_file_internal(file_id, user_id, project_id, db)
    uploaded = await db.get(UploadedFile, file_id)
    data, _ = StorageService().download(uploaded.storage_path)
    return Response(
        content=data,
        media_type=uploaded.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{metadata["original_filename"]}"'},
    )


@router.get(
    "/internal/guest/files/{file_id}",
    dependencies=[Depends(verify_internal_api_key)],
)
async def get_guest_file_internal(
    file_id: UUID,
    guest_session_id: str,
    db: AsyncSession = Depends(get_db),
):
    uploaded = await db.get(GuestUploadedFile, file_id)
    if (
        uploaded is None
        or uploaded.guest_session_id != guest_session_id
        or uploaded.expires_at <= datetime.now(timezone.utc)
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Guest file not found or expired")
    return {
        "id": str(uploaded.id),
        "guest_session_id": uploaded.guest_session_id,
        "original_filename": uploaded.original_filename,
        "storage_filename": uploaded.storage_filename,
        "storage_path": uploaded.storage_path,
        "mime_type": uploaded.mime_type,
        "file_extension": uploaded.file_extension,
        "file_size": uploaded.file_size,
        "page_count": uploaded.page_count,
    }


@router.get(
    "/internal/guest/files/{file_id}/download",
    dependencies=[Depends(verify_internal_api_key)],
)
async def download_guest_file_internal(
    file_id: UUID,
    guest_session_id: str,
    db: AsyncSession = Depends(get_db),
):
    uploaded = await db.get(GuestUploadedFile, file_id)
    if (
        uploaded is None
        or uploaded.guest_session_id != guest_session_id
        or uploaded.expires_at <= datetime.now(timezone.utc)
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Guest file not found or expired")
    data, _ = StorageService().download(uploaded.storage_path)
    return Response(
        content=data,
        media_type=uploaded.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{uploaded.original_filename}"'},
    )
