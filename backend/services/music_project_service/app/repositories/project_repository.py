from uuid import UUID

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.project import MusicProject


class ProjectRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def add(self, project: MusicProject) -> MusicProject:
        self.db.add(project)
        await self.db.commit()
        await self.db.refresh(project)
        return project

    async def get_owned(self, project_id: UUID, user_id: int) -> MusicProject | None:
        result = await self.db.execute(
            select(MusicProject).options(selectinload(MusicProject.files)).where(
                MusicProject.id == project_id,
                MusicProject.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def list_owned(
        self, user_id: int, skip: int, limit: int, search: str | None
    ) -> tuple[list[MusicProject], int]:
        query = select(MusicProject).where(MusicProject.user_id == user_id)
        count_query = select(func.count()).select_from(MusicProject).where(MusicProject.user_id == user_id)
        if search:
            pattern = f"%{search}%"
            query = query.where(MusicProject.title.ilike(pattern))
            count_query = count_query.where(MusicProject.title.ilike(pattern))
        query = query.order_by(MusicProject.created_at.desc()).offset(skip).limit(limit)
        items = (await self.db.execute(query)).scalars().all()
        total = (await self.db.execute(count_query)).scalar_one()
        return list(items), total

    async def update(self, project: MusicProject) -> MusicProject:
        await self.db.commit()
        await self.db.refresh(project)
        return project

    async def delete(self, project: MusicProject) -> None:
        await self.db.delete(project)
        await self.db.commit()
