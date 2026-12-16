import json
import logging
from uuid import UUID

from fastapi import HTTPException, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import not_found
from app.models.uploaded_file import UploadedFile
from app.repositories.file_repository import FileRepository
from app.services.file_validation_service import build_storage_filename, validate_upload
from app.services.storage_service import StorageService

logger = logging.getLogger(__name__)


class FileService:
    def __init__(self, db: AsyncSession, storage: StorageService):
        self.repo = FileRepository(db)
        self.storage = storage

    async def upload(self, project_id: UUID | None, user_id: int, upload: UploadFile) -> UploadedFile:
        if project_id is not None and await self.repo.project_owned(project_id, user_id) is None:
            raise not_found("Project")
        data, mime_type, extension, page_count = await validate_upload(upload)
        storage_filename, storage_path = build_storage_filename(extension)
        object_name = storage_path.removeprefix("sheet-music/")
        self.storage.upload(object_name, data, mime_type)
        try:
            uploaded = await self.repo.add(UploadedFile(
                project_id=project_id,
                user_id=user_id if project_id is None else None,
                original_filename=(upload.filename or "unnamed")[:255],
                storage_filename=storage_filename,
                storage_path=object_name,
                mime_type=mime_type,
                file_extension=extension,
                file_size=len(data),
                page_count=page_count,
            ))
            logger.info(json.dumps({
                "event": "sheet_music_uploaded",
                "file_id": str(uploaded.id),
                "project_id": str(project_id) if project_id else None,
                "file_size": uploaded.file_size,
                "page_count": uploaded.page_count,
            }))
            return uploaded
        except Exception:
            self.storage.delete(object_name)
            raise

    async def list(self, project_id: UUID, user_id: int) -> list[UploadedFile]:
        project = await self.repo.project_owned(project_id, user_id)
        if project is None:
            raise not_found("Project")
        return await self.repo.list_for_project(project_id)

    async def get(self, file_id: UUID, user_id: int) -> UploadedFile:
        uploaded = await self.repo.get_owned(file_id, user_id)
        if uploaded is None:
            raise not_found("File")
        return uploaded

    async def download(self, file_id: UUID, user_id: int) -> tuple[UploadedFile, bytes]:
        uploaded = await self.get(file_id, user_id)
        data, _ = self.storage.download(uploaded.storage_path)
        return uploaded, data

    async def delete(self, file_id: UUID, user_id: int) -> None:
        uploaded = await self.get(file_id, user_id)
        self.storage.delete(uploaded.storage_path)
        await self.repo.delete(uploaded)
