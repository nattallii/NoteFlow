from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.project import MusicProject
from app.models.uploaded_file import UploadedFile
from app.models.recognition_request import RecognitionRequest


class RecognitionRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def add(self, request: RecognitionRequest) -> RecognitionRequest:
        self.db.add(request)
        await self.db.commit()
        await self.db.refresh(request)
        return request

    async def get_owned(self, request_id: UUID, user_id: int) -> RecognitionRequest | None:
        result = await self.db.execute(
            select(RecognitionRequest)
            .join(UploadedFile, RecognitionRequest.file_id == UploadedFile.id)
            .join(MusicProject, UploadedFile.project_id == MusicProject.id)
            .where(RecognitionRequest.id == request_id, MusicProject.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def active_for_file(self, file_id: UUID) -> RecognitionRequest | None:
        result = await self.db.execute(
            select(RecognitionRequest).where(
                RecognitionRequest.file_id == file_id,
                RecognitionRequest.status.in_(("uploaded", "pending", "processing")),
            )
        )
        return result.scalar_one_or_none()
