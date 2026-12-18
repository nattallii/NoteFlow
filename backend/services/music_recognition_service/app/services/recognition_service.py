import uuid
from datetime import datetime, timedelta, timezone

from app.core.config import settings

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import forbidden, not_found
from app.integrations.music_project_client import MusicProjectClient, MusicProjectClientError
from app.models.recognition_task import RecognitionTask
from app.repositories.recognition_repository import RecognitionRepository


class RecognitionService:
    def __init__(self, db: AsyncSession):
        self.repo = RecognitionRepository(db)
        self.project_client = MusicProjectClient()

    async def create_guest(self, file_id: uuid.UUID, guest_session_id: str) -> RecognitionTask:
        try:
            metadata = await self.project_client.get_guest_file(guest_session_id, file_id)
        except MusicProjectClientError as exc:
            raise forbidden("Guest file") from exc
        active = await self.repo.active_for_file(file_id)
        if active is not None:
            from fastapi import HTTPException, status
            raise HTTPException(status.HTTP_409_CONFLICT, "An active recognition task already exists")
        active_count = await self.repo.active_count_for_guest(guest_session_id)
        from app.core.config import settings
        if active_count >= settings.GUEST_MAX_CONCURRENT_TASKS:
            from fastapi import HTTPException, status
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Guest concurrent task limit exceeded")
        filename = str(metadata["original_filename"])
        extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        task = RecognitionTask(
            user_id=None,
            guest_session_id=guest_session_id,
            project_id=None,
            file_id=file_id,
            status="pending",
            original_filename=filename[:255],
            input_format=extension,
            omr_engine="audiveris",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=settings.GUEST_SESSION_EXPIRE_MINUTES),
        )
        return await self.repo.add(task)

    async def create(self, project_id: uuid.UUID | None, file_id: uuid.UUID, user_id: int) -> RecognitionTask:
        try:
            metadata = await self.project_client.get_file(project_id, file_id, user_id)
        except MusicProjectClientError as exc:
            raise forbidden("File") from exc

        active = await self.repo.active_for_file(file_id)
        if active is not None:
            from fastapi import HTTPException, status
            raise HTTPException(status.HTTP_409_CONFLICT, "An active recognition task already exists")

        filename = str(metadata["original_filename"])
        extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        task = RecognitionTask(
            user_id=user_id,
            project_id=project_id,
            file_id=file_id,
            status="pending",
            original_filename=filename[:255],
            input_format=extension,
            omr_engine="audiveris",
        )
        return await self.repo.add(task)

    async def get(self, task_id: uuid.UUID, user_id: int) -> RecognitionTask:
        task = await self.repo.get_owned(task_id, user_id)
        if task is None:
            raise not_found("Recognition task")
        return task

    async def get_guest(self, task_id: uuid.UUID, guest_session_id: str) -> RecognitionTask:
        task = await self.repo.get_guest_owned(task_id, guest_session_id)
        if task is None:
            raise not_found("Recognition task")
        return task

    async def retry(self, task_id: uuid.UUID, user_id: int) -> RecognitionTask:
        task = await self.get(task_id, user_id)
        if task.status != "failed":
            from fastapi import HTTPException, status
            raise HTTPException(status.HTTP_409_CONFLICT, "Only failed tasks can be retried")
        try:
            await self.project_client.get_file(task.project_id, task.file_id, task.user_id)
        except MusicProjectClientError as exc:
            raise not_found("Original file") from exc
        task.status = "pending"
        task.error_message = None
        task.result_id = None
        await self.repo.db.commit()
        await self.repo.db.refresh(task)
        return task

    async def delete(self, task_id: uuid.UUID, user_id: int) -> None:
        task = await self.get(task_id, user_id)
        if task.result:
            from app.services.storage_service import StorageService
            StorageService().delete_by_path(task.result.musicxml_storage_path)
        await self.repo.delete(task)

    async def retry_guest(self, task_id: uuid.UUID, guest_session_id: str) -> RecognitionTask:
        task = await self.get_guest(task_id, guest_session_id)
        if task.status != "failed":
            from fastapi import HTTPException, status
            raise HTTPException(status.HTTP_409_CONFLICT, "Only failed tasks can be retried")
        task.status = "pending"
        task.error_message = None
        task.result_id = None
        await self.repo.db.commit()
        await self.repo.db.refresh(task)
        return task

    async def delete_guest(self, task_id: uuid.UUID, guest_session_id: str) -> None:
        task = await self.get_guest(task_id, guest_session_id)
        if task.result:
            from app.services.storage_service import StorageService
            StorageService().delete_by_path(task.result.musicxml_storage_path)
        await self.repo.delete(task)
