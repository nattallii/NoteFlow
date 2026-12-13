import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user_id
from app.db.session import get_db
from app.schemas.version import CreateVersionRequest, RestoreVersionRequest, ScoreVersionResponse
from app.services.score_service import ScoreService

router = APIRouter(prefix="/scores", tags=["versions"])


@router.post("/{score_id}/versions", response_model=ScoreVersionResponse)
async def create_version(
    score_id: uuid.UUID,
    payload: CreateVersionRequest,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    return await service.save_version(
        score,
        payload.expected_revision,
        payload.description,
        user_id,
    )


@router.get("/{score_id}/versions", response_model=list[ScoreVersionResponse])
async def list_versions(
    score_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    return await service.get_versions(score)


@router.get("/{score_id}/versions/{version_id}", response_model=ScoreVersionResponse)
async def get_version(
    score_id: uuid.UUID,
    version_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    return await service.get_version(score, version_id)


@router.post("/{score_id}/versions/{version_id}/restore", response_model=ScoreVersionResponse)
async def restore_version(
    score_id: uuid.UUID,
    version_id: uuid.UUID,
    payload: RestoreVersionRequest,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    version = await service.get_version(score, version_id)
    return await service.restore_version(score, version, payload.expected_revision)
