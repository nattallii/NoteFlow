from uuid import UUID
import httpx

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import not_found
from app.models.recognition_request import RecognitionRequest
from app.repositories.file_repository import FileRepository
from app.repositories.recognition_repository import RecognitionRepository


class RecognitionIntegrationAdapter:
    def dispatch(self, file_id: UUID, project_id: UUID, user_id: int) -> str | None:
        from app.core.config import settings
        if not settings.INTERNAL_API_KEY:
            return None
        try:
            response = httpx.post(
                f"{settings.RECOGNITION_SERVICE_URL}/api/v1/recognition/internal",
                headers={"X-Internal-Api-Key": settings.INTERNAL_API_KEY},
                json={
                    "project_id": str(project_id),
                    "file_id": str(file_id),
                    "user_id": user_id,
                },
                timeout=10.0,
            )
            response.raise_for_status()
            return str(response.json()["id"])
        except (httpx.HTTPError, KeyError, ValueError):
            # Keep the project request pending; it can be retried after the
            # recognition service is available.
            return None


class RecognitionService:
    def __init__(self, db: AsyncSession):
        self.repo = RecognitionRepository(db)
        self.file_repo = FileRepository(db)
        self.adapter = RecognitionIntegrationAdapter()

    async def create(self, file_id: UUID, user_id: int) -> RecognitionRequest:
        uploaded = await self.file_repo.get_owned(file_id, user_id)
        if uploaded is None:
            raise not_found("File")
        active = await self.repo.active_for_file(file_id)
        if active is not None:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "An active recognition request already exists for this file",
            )
        request = RecognitionRequest(file_id=file_id, status="pending")
        task_id = self.adapter.dispatch(file_id, uploaded.project_id, user_id)
        if task_id:
            request.recognition_service_task_id = task_id
            request.status = "uploaded"
        return await self.repo.add(request)

    async def get(self, request_id: UUID, user_id: int) -> RecognitionRequest:
        request = await self.repo.get_owned(request_id, user_id)
        if request is None:
            raise not_found("Recognition request")
        return request
