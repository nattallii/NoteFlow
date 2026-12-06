from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import forbidden, not_found
from app.models.project import MusicProject
from app.repositories.project_repository import ProjectRepository
from app.schemas.project import ProjectCreate, ProjectUpdate


class ProjectService:
    def __init__(self, db: AsyncSession):
        self.repo = ProjectRepository(db)

    async def create(self, user_id: int, payload: ProjectCreate) -> MusicProject:
        return await self.repo.add(MusicProject(
            user_id=user_id,
            title=payload.title.strip(),
            description=payload.description,
        ))

    async def list(self, user_id: int, skip: int, limit: int, search: str | None):
        return await self.repo.list_owned(user_id, skip, limit, search)

    async def get(self, project_id: UUID, user_id: int) -> MusicProject:
        project = await self.repo.get_owned(project_id, user_id)
        if project is None:
            raise not_found("Project")
        return project

    async def update(self, project_id: UUID, user_id: int, payload: ProjectUpdate) -> MusicProject:
        project = await self.get(project_id, user_id)
        if payload.title is not None:
            project.title = payload.title.strip()
        if payload.description is not None:
            project.description = payload.description
        return await self.repo.update(project)

    async def delete(self, project: MusicProject) -> None:
        await self.repo.delete(project)
