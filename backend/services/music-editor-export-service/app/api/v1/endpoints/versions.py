import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_principal
from app.db.session import get_db
from app.schemas.version import CreateVersionRequest, RestoreVersionRequest, ScoreVersionResponse
from app.services.score_service import ScoreService

router = APIRouter(prefix="/scores", tags=["versions"])


async def get_version_score(service: ScoreService, score_id, principal, for_update=False):
    if principal["kind"] == "guest":
        return await service.get_guest_score(
            score_id,
            principal["guest_session_id"],
            for_update=for_update,
        )
    return await service.get_owned_score(
        score_id,
        principal["user_id"],
        for_update=for_update,
    )


@router.post("/{score_id}/versions", response_model=ScoreVersionResponse)
async def create_version(
    score_id: uuid.UUID,
    payload: CreateVersionRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await get_version_score(service, score_id, principal, for_update=True)
    created_by = principal["user_id"] if principal["kind"] == "user" else None
    return await service.save_version(
        score,
        payload.expected_revision,
        payload.description,
        created_by,
    )


@router.get("/{score_id}/versions", response_model=list[ScoreVersionResponse])
async def list_versions(
    score_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await get_version_score(service, score_id, principal)
    return await service.get_versions(score)


@router.get("/{score_id}/versions/{version_id}", response_model=ScoreVersionResponse)
async def get_version(
    score_id: uuid.UUID,
    version_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await get_version_score(service, score_id, principal)
    return await service.get_version(score, version_id)


@router.post("/{score_id}/versions/{version_id}/restore", response_model=ScoreVersionResponse)
async def restore_version(
    score_id: uuid.UUID,
    version_id: uuid.UUID,
    payload: RestoreVersionRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await get_version_score(service, score_id, principal, for_update=True)
    version = await service.get_version(score, version_id)
    return await service.restore_version(score, version, payload.expected_revision)
