import uuid
import json
import logging

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.exceptions import not_found
from app.core.security import get_current_user_id, get_current_principal
from app.db.session import get_db
from app.schemas.score import (
    AddNoteRequest,
    AddRestRequest,
    ImportScoreRequest,
    NoteUpdateRequest,
    RestUpdateRequest,
    ScoreContentResponse,
    ScoreResponse,
    ScoreUpdateRequest,
    NotationResponse,
)
from app.services.musicxml_service import MusicXMLService, MusicXMLValidationError
from app.services.recognition_client import RecognitionClient, RecognitionClientError
from app.services.score_service import ScoreService
from app.models.score import Score

router = APIRouter(prefix="/scores", tags=["scores"])
logger = logging.getLogger(__name__)


async def owned_score(
    service: ScoreService,
    score_id: uuid.UUID,
    principal: dict,
    for_update: bool = False,
):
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


@router.post("/import", response_model=ScoreResponse, status_code=status.HTTP_201_CREATED)
async def import_score(
    payload: ImportScoreRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    try:
        musicxml, project_id, recognition_result_id = await RecognitionClient(
            f"Bearer {principal['token']}"
        ).get_completed_result(str(payload.recognition_id))

        guest_session_id = (
            principal["guest_session_id"]
            if principal["kind"] == "guest"
            else None
        )
        user_id = (
            principal["user_id"]
            if principal["kind"] == "user"
            else None
        )

        score = await ScoreService(db).create_score(
            user_id=user_id,
            project_id=uuid.UUID(project_id) if project_id else None,
            recognition_result_id=uuid.UUID(recognition_result_id),
            musicxml=musicxml,
            title=f"Recognized score {payload.recognition_id}",
            guest_session_id=guest_session_id,
        )

        logger.info(json.dumps({
            "event": "recognition_score_imported",
            "recognition_task_id": str(payload.recognition_id),
            "recognition_result_id": recognition_result_id,
            "score_id": str(score.id),
            "score_revision": score.draft_revision,
        }))

        return score

    except MusicXMLValidationError as exc:
        logger.exception(
            "MusicXML validation failed during score import"
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    except RecognitionClientError as exc:
        logger.exception(
            "Recognition service failed during score import: %s",
            exc,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc


@router.get("", response_model=list[ScoreResponse])
async def list_scores(
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    if principal["kind"] == "guest":
        result = await db.execute(
            select(Score).where(Score.guest_session_id == principal["guest_session_id"])
        )
        return list(result.scalars().all())
    return await service.list_scores(principal["user_id"])


@router.get("/{score_id}", response_model=ScoreResponse)
async def get_score(
    score_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    return await owned_score(ScoreService(db), score_id, principal)


@router.post("/{score_id}/claim", response_model=ScoreResponse)
async def claim_guest_score(
    score_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    if principal["kind"] != "user":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authorization is required to save a score")
    service = ScoreService(db)
    guest_session_id = principal.get("guest_session_id")
    if not guest_session_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "No active guest session is available")
    score = await service.get_guest_score(score_id, guest_session_id, for_update=True)
    score.user_id = principal["user_id"]
    score.guest_session_id = None
    score.expires_at = None
    await db.commit()
    await db.refresh(score)
    return score


@router.patch("/{score_id}", response_model=ScoreResponse)
async def update_score(
    score_id: uuid.UUID,
    payload: ScoreUpdateRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    title = payload.title.strip()
    if not title:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Score name must not be empty")
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    return await service.rename_score(score, title)


@router.get("/{score_id}/content", response_model=ScoreContentResponse)
async def get_content(
    score_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal)
    return ScoreContentResponse(
        score_id=score.id,
        revision=score.draft_revision,
        musicxml=score.draft_musicxml_content,
    )


@router.get("/{score_id}/notation", response_model=NotationResponse)
async def get_notation(
    score_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal)
    draft = service.get_draft(score)
    return MusicXMLService.build_notation(draft, score.id, score.draft_revision)


@router.delete("/{score_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_score(
    score_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    await service.delete_score(score)


@router.patch("/{score_id}/notes/{note_id}", response_model=ScoreContentResponse)
async def update_note(
    score_id: uuid.UUID,
    note_id: str,
    payload: NoteUpdateRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    revision = await service.update_note(
        score,
        note_id,
        payload.expected_revision,
        payload.pitch,
        payload.octave,
        payload.accidental,
        payload.quarter_length,
        accidental_provided="accidental" in payload.model_fields_set,
    )
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.post("/{score_id}/notes", response_model=ScoreContentResponse, status_code=status.HTTP_201_CREATED)
async def add_note(
    score_id: uuid.UUID,
    payload: AddNoteRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    revision, element_id = await service.add_note(
        score,
        payload.expected_revision,
        payload.measure_number,
        payload.part_id,
        payload.pitch,
        payload.quarter_length,
        position=payload.position,
        voice_id=payload.voice_id,
        octave=payload.octave,
        accidental=payload.accidental,
    )
    return ScoreContentResponse(
        score_id=score.id,
        revision=revision,
        musicxml=score.draft_musicxml_content,
        element_id=element_id,
    )


@router.delete("/{score_id}/notes/{note_id}", response_model=ScoreContentResponse)
async def delete_note(
    score_id: uuid.UUID,
    note_id: str,
    expected_revision: int,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    revision = await service.delete_note_or_rest(score, note_id, expected_revision)
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.post("/{score_id}/rests", response_model=ScoreContentResponse, status_code=status.HTTP_201_CREATED)
async def add_rest(
    score_id: uuid.UUID,
    payload: AddRestRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    revision, element_id = await service.add_rest(
        score,
        payload.expected_revision,
        payload.measure_number,
        payload.part_id,
        payload.quarter_length,
        position=payload.position,
        voice_id=payload.voice_id,
    )
    return ScoreContentResponse(
        score_id=score.id,
        revision=revision,
        musicxml=score.draft_musicxml_content,
        element_id=element_id,
    )


@router.patch("/{score_id}/rests/{rest_id}", response_model=ScoreContentResponse)
async def update_rest(
    score_id: uuid.UUID,
    rest_id: str,
    payload: RestUpdateRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    revision = await service.update_rest(score, rest_id, payload.expected_revision, payload.quarter_length)
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.delete("/{score_id}/rests/{rest_id}", response_model=ScoreContentResponse)
async def delete_rest(
    score_id: uuid.UUID,
    rest_id: str,
    expected_revision: int,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    score = await owned_score(service, score_id, principal, for_update=True)
    revision = await service.delete_note_or_rest(score, rest_id, expected_revision)
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)
