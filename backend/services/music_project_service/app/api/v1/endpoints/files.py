from uuid import UUID
import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Response, UploadFile, File, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.security import get_current_user_id
from app.db.session import get_db
from app.schemas.file import UploadedFileOut
from app.services.file_service import FileService
from app.services.storage_service import StorageService
from app.models.project import MusicProject
from app.models.uploaded_file import UploadedFile

router = APIRouter(tags=["files"])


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
    project_id: UUID,
    user_id: int,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(UploadedFile)
        .join(MusicProject, UploadedFile.project_id == MusicProject.id)
        .where(
            UploadedFile.id == file_id,
            MusicProject.id == project_id,
            MusicProject.user_id == user_id,
        )
    )
    uploaded = result.scalar_one_or_none()
    if uploaded is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return {
        "id": str(uploaded.id),
        "project_id": str(uploaded.project_id),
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
    project_id: UUID,
    user_id: int,
    db: AsyncSession = Depends(get_db),
):
    metadata = await get_file_internal(file_id, project_id, user_id, db)
    uploaded = await db.get(UploadedFile, file_id)
    data, _ = StorageService().download(uploaded.storage_path)
    return Response(
        content=data,
        media_type=uploaded.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{metadata["original_filename"]}"'},
    )
