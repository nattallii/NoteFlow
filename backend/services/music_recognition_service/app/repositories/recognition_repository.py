import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.recognition_task import RecognitionTask
from app.models.recognition_result import RecognitionResult
from app.models.recognition_attempt import RecognitionAttempt


class RecognitionRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def add(self, task: RecognitionTask) -> RecognitionTask:
        self.db.add(task)
        await self.db.commit()
        await self.db.refresh(task)
        return task

    async def get(self, task_id: uuid.UUID) -> RecognitionTask | None:
        result = await self.db.execute(
            select(RecognitionTask).options(selectinload(RecognitionTask.result)).where(RecognitionTask.id == task_id)
        )
        return result.scalar_one_or_none()

    async def get_owned(self, task_id: uuid.UUID, user_id: int) -> RecognitionTask | None:
        result = await self.db.execute(
            select(RecognitionTask).options(selectinload(RecognitionTask.result)).where(
                RecognitionTask.id == task_id,
                RecognitionTask.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_guest_owned(self, task_id: uuid.UUID, guest_session_id: str) -> RecognitionTask | None:
        result = await self.db.execute(
            select(RecognitionTask).options(selectinload(RecognitionTask.result)).where(
                RecognitionTask.id == task_id,
                RecognitionTask.guest_session_id == guest_session_id,
            )
        )
        return result.scalar_one_or_none()

    async def active_for_file(self, file_id: uuid.UUID) -> RecognitionTask | None:
        result = await self.db.execute(
            select(RecognitionTask).where(
                RecognitionTask.file_id == file_id,
                RecognitionTask.status.in_(("pending", "processing")),
            )
        )
        return result.scalar_one_or_none()

    async def active_count_for_guest(self, guest_session_id: str) -> int:
        result = await self.db.execute(
            select(RecognitionTask).where(
                RecognitionTask.guest_session_id == guest_session_id,
                RecognitionTask.status.in_(("pending", "processing")),
            )
        )
        return len(result.scalars().all())

    async def delete(self, task: RecognitionTask) -> None:
        await self.db.delete(task)
        await self.db.commit()

    async def add_result(self, result: RecognitionResult) -> RecognitionResult:
        self.db.add(result)
        await self.db.commit()
        await self.db.refresh(result)
        return result

    async def add_attempt(self, attempt: RecognitionAttempt) -> RecognitionAttempt:
        self.db.add(attempt)
        await self.db.flush()
        return attempt
