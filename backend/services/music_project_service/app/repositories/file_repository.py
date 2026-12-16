from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.project import MusicProject
from app.models.uploaded_file import UploadedFile


class FileRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def project_owned(self, project_id: UUID, user_id: int) -> MusicProject | None:
        result = await self.db.execute(
            select(MusicProject).where(
                MusicProject.id == project_id,
                MusicProject.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def add(self, uploaded_file: UploadedFile) -> UploadedFile:
        self.db.add(uploaded_file)
        await self.db.commit()
        await self.db.refresh(uploaded_file)
        return uploaded_file

    async def list_for_project(self, project_id: UUID) -> list[UploadedFile]:
        result = await self.db.execute(
            select(UploadedFile)
            .where(UploadedFile.project_id == project_id)
            .order_by(UploadedFile.uploaded_at.desc())
        )
        return list(result.scalars().all())

    async def get_owned(self, file_id: UUID, user_id: int) -> UploadedFile | None:
        result = await self.db.execute(
            select(UploadedFile)
            .outerjoin(MusicProject, UploadedFile.project_id == MusicProject.id)
            .where(
                UploadedFile.id == file_id,
                or_(
                    and_(UploadedFile.project_id.is_(None), UploadedFile.user_id == user_id),
                    MusicProject.user_id == user_id,
                ),
            )
        )
        return result.scalar_one_or_none()

    async def delete(self, uploaded_file: UploadedFile) -> None:
        await self.db.delete(uploaded_file)
        await self.db.commit()
