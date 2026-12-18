import hmac
import logging
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user_id, verify_internal_api_key, get_current_principal
from app.db.session import get_db
from app.schemas.recognition import (
    CreateRecognitionRequest,
    InternalCreateRecognitionRequest,
    RecognitionResultResponse,
    RecognitionTaskOut,
)
from app.services.recognition_service import RecognitionService
from app.services.storage_service import StorageService
from app.workers.recognition_tasks import process_recognition_task
from app.core.guest_limits import enforce_guest_rate_limit

router = APIRouter(prefix="/recognition", tags=["recognition"])
logger = logging.getLogger(__name__)


@router.post("", response_model=RecognitionTaskOut, status_code=status.HTTP_201_CREATED)
async def create_recognition(
    payload: CreateRecognitionRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    enforce_guest_rate_limit(principal)
    if principal["kind"] == "guest":
        task = await RecognitionService(db).create_guest(payload.file_id, principal["guest_session_id"])
    else:
        task = await RecognitionService(db).create(payload.project_id, payload.file_id, principal["user_id"])
    process_recognition_task.delay(str(task.id))
    return task


@router.post("/internal", response_model=RecognitionTaskOut, status_code=status.HTTP_201_CREATED)
async def create_recognition_internal(
    payload: InternalCreateRecognitionRequest,
    db: AsyncSession = Depends(get_db),
    _: None = Depends(verify_internal_api_key),
):
    task = await RecognitionService(db).create(payload.project_id, payload.file_id, payload.user_id)
    process_recognition_task.delay(str(task.id))
    return task


@router.get("/{recognition_id}", response_model=RecognitionTaskOut)
async def get_recognition(
    recognition_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    enforce_guest_rate_limit(principal)
    service = RecognitionService(db)
    if principal["kind"] == "guest":
        return await service.get_guest(recognition_id, principal["guest_session_id"])
    return await service.get(recognition_id, principal["user_id"])


@router.get("/{recognition_id}/result", response_model=RecognitionResultResponse)
async def get_recognition_result(
    recognition_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    enforce_guest_rate_limit(principal)
    service = RecognitionService(db)
    task = (
        await service.get_guest(recognition_id, principal["guest_session_id"])
        if principal["kind"] == "guest"
        else await service.get(recognition_id, principal["user_id"])
    )
    if task.status != "completed":
        if task.status in {"pending", "processing"}:
            raise HTTPException(status.HTTP_202_ACCEPTED, "Recognition is not complete")
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, task.error_message or "Recognition failed")
    if task.result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recognition result not found")
    storage = StorageService()
    try:
        result_size = storage.get_size(task.result.musicxml_storage_path)
        if result_size != task.result.file_size:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Persisted MusicXML result is unavailable")
    except HTTPException:
        raise
    except Exception:
        logger.exception(
            "Failed to verify MusicXML result",
            extra={"recognition_id": str(recognition_id)},
        )
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Persisted MusicXML result is unavailable")
    return RecognitionResultResponse(task_status=task.status, result=task.result)


@router.get("/{recognition_id}/download")
async def download_recognition(
    recognition_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    enforce_guest_rate_limit(principal)
    service = RecognitionService(db)
    task = (
        await service.get_guest(recognition_id, principal["guest_session_id"])
        if principal["kind"] == "guest"
        else await service.get(recognition_id, principal["user_id"])
    )
    if task.status != "completed" or task.result is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Recognition result is not available")
    storage = StorageService()
    try:
        content = storage.read(task.result.musicxml_storage_path)
        if len(content) != task.result.file_size:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Persisted MusicXML result is unavailable")
    except HTTPException:
        raise
    except Exception:
        logger.exception(
            "Failed to download MusicXML result",
            extra={"recognition_id": str(recognition_id)},
        )
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Persisted MusicXML result is unavailable")
    return Response(
        content=content,
        media_type="application/vnd.recordare.musicxml+xml",
        headers={"Content-Disposition": f'attachment; filename="{task.result.result_filename}"'},
    )


@router.post("/{recognition_id}/retry", response_model=RecognitionTaskOut)
async def retry_recognition(
    recognition_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = RecognitionService(db)
    if principal["kind"] == "guest":
        task = await service.retry_guest(recognition_id, principal["guest_session_id"])
    else:
        task = await service.retry(recognition_id, principal["user_id"])
    process_recognition_task.delay(str(task.id))
    return task


@router.delete("/{recognition_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_recognition(
    recognition_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = RecognitionService(db)
    if principal["kind"] == "guest":
        await service.delete_guest(recognition_id, principal["guest_session_id"])
    else:
        await service.delete(recognition_id, principal["user_id"])
