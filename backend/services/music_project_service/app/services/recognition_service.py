import json
import logging
from uuid import UUID

import httpx

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import not_found
from app.models.recognition_request import RecognitionRequest
from app.repositories.file_repository import FileRepository
from app.repositories.recognition_repository import RecognitionRepository

logger = logging.getLogger(__name__)


class RecognitionIntegrationAdapter:
    async def dispatch(self, file_id: UUID, project_id: UUID, user_id: int) -> str:
        from app.core.config import settings

        if not settings.INTERNAL_API_KEY:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Recognition service integration is not configured",
            )
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(
                    f"{settings.RECOGNITION_SERVICE_URL.rstrip('/')}/api/v1/recognition/internal",
                    headers={"X-Internal-Api-Key": settings.INTERNAL_API_KEY},
                    json={
                        "project_id": str(project_id),
                        "file_id": str(file_id),
                        "user_id": user_id,
                    },
                )
                response.raise_for_status()
                task = response.json()
                if (
                    not isinstance(task, dict)
                    or task.get("file_id") != str(file_id)
                    or task.get("project_id") != str(project_id)
                ):
                    raise ValueError("Recognition task does not match the uploaded file")
                task_id = str(task["id"])
                UUID(task_id)
                return task_id
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            logger.error(json.dumps({
                "event": "recognition_dispatch_failed",
                "file_id": str(file_id),
                "project_id": str(project_id),
                "error_type": type(exc).__name__,
            }))
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Recognition service could not accept this file",
            ) from exc

    async def get_task(self, task_id: str, authorization: str) -> dict:
        from app.core.config import settings

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.get(
                    f"{settings.RECOGNITION_SERVICE_URL.rstrip('/')}/api/v1/recognition/{task_id}",
                    headers={"Authorization": authorization},
                )
                if response.status_code == status.HTTP_404_NOT_FOUND:
                    raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Recognition task was not found")
                response.raise_for_status()
                task = response.json()
                if not isinstance(task, dict) or task.get("id") != task_id or task.get("status") not in {
                    "pending",
                    "processing",
                    "completed",
                    "failed",
                }:
                    raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Recognition returned an invalid task")
                return task
        except httpx.HTTPStatusError as exc:
            logger.error(json.dumps({
                "event": "recognition_status_request_failed",
                "recognition_task_id": task_id,
                "status_code": exc.response.status_code,
            }))
            raise HTTPException(
                status.HTTP_502_BAD_GATEWAY,
                "Could not retrieve recognition task status",
            ) from exc
        except httpx.RequestError as exc:
            logger.error(json.dumps({
                "event": "recognition_status_request_failed",
                "recognition_task_id": task_id,
                "error_type": type(exc).__name__,
            }))
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Recognition service is unavailable",
            ) from exc
        except ValueError as exc:
            raise HTTPException(
                status.HTTP_502_BAD_GATEWAY,
                "Recognition service returned an invalid task response",
            ) from exc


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
        task_id = await self.adapter.dispatch(file_id, uploaded.project_id, user_id)
        request = RecognitionRequest(
            file_id=file_id,
            recognition_service_task_id=task_id,
            status="pending",
        )
        created = await self.repo.add(request)
        logger.info(json.dumps({
            "event": "recognition_task_dispatched",
            "file_id": str(file_id),
            "recognition_request_id": str(created.id),
            "recognition_task_id": task_id,
            "status": created.status,
        }))
        return created

    async def get(
        self,
        request_id: UUID,
        user_id: int,
        authorization: str,
    ) -> RecognitionRequest:
        request = await self.repo.get_owned(request_id, user_id)
        if request is None:
            raise not_found("Recognition request")

        if not request.recognition_service_task_id:
            request.status = "failed"
            request.error_message = "Recognition task was not dispatched; please submit the file again."
        else:
            task = await self.adapter.get_task(request.recognition_service_task_id, authorization)
            uploaded = await self.file_repo.get_owned(request.file_id, user_id)
            if uploaded is None or (
                task.get("file_id") != str(request.file_id)
                or task.get("project_id") != str(uploaded.project_id)
            ):
                raise HTTPException(
                    status.HTTP_502_BAD_GATEWAY,
                    "Recognition task is not associated with this uploaded file",
                )
            request.status = task["status"]
            request.error_message = task.get("error_message")

        await self.repo.db.commit()
        await self.repo.db.refresh(request)
        logger.info(json.dumps({
            "event": "recognition_status_synchronized",
            "recognition_request_id": str(request.id),
            "recognition_task_id": request.recognition_service_task_id,
            "file_id": str(request.file_id),
            "status": request.status,
        }))
        return request
