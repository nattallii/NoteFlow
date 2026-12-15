import uuid
import json
import logging

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import not_found
from app.core.security import get_current_user_id
from app.db.session import get_db
from app.schemas.score import (
    AddNoteRequest,
    AddRestRequest,
    ImportScoreRequest,
    NoteUpdateRequest,
    RestUpdateRequest,
    ScoreContentResponse,
    ScoreResponse,
    NotationResponse,
)
from app.services.musicxml_service import MusicXMLService, MusicXMLValidationError
from app.services.recognition_client import RecognitionClient, RecognitionClientError
from app.services.score_service import ScoreService

router = APIRouter(prefix="/scores", tags=["scores"])
logger = logging.getLogger(__name__)


@router.post("/import", response_model=ScoreResponse, status_code=status.HTTP_201_CREATED)
async def import_score(
    payload: ImportScoreRequest,
    authorization: str = Header(..., alias="Authorization"),
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    try:
        musicxml, project_id, recognition_result_id = await RecognitionClient(
            authorization
        ).get_completed_result(str(payload.recognition_id))
        score = await ScoreService(db).create_score(
            user_id=user_id,
            project_id=uuid.UUID(project_id),
            recognition_result_id=uuid.UUID(recognition_result_id),
            musicxml=musicxml,
            title=f"Recognized score {payload.recognition_id}",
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
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    except RecognitionClientError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc


@router.get("", response_model=list[ScoreResponse])
async def list_scores(
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await ScoreService(db).list_scores(user_id)


@router.get("/{score_id}", response_model=ScoreResponse)
async def get_score(
    score_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await ScoreService(db).get_owned_score(score_id, user_id)


@router.get("/{score_id}/content", response_model=ScoreContentResponse)
async def get_content(
    score_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    return ScoreContentResponse(
        score_id=score.id,
        revision=score.draft_revision,
        musicxml=score.draft_musicxml_content,
    )


@router.get("/{score_id}/notation", response_model=NotationResponse)
async def get_notation(
    score_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    draft = service.get_draft(score)
    return MusicXMLService.build_notation(draft, score.id, score.draft_revision)


@router.delete("/{score_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_score(
    score_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    await service.delete_score(score)


@router.patch("/{score_id}/notes/{note_id}", response_model=ScoreContentResponse)
async def update_note(
    score_id: uuid.UUID,
    note_id: str,
    payload: NoteUpdateRequest,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    revision = await service.update_note(
        score,
        note_id,
        payload.expected_revision,
        payload.pitch,
        payload.octave,
        payload.accidental,
        payload.quarter_length,
    )
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.post("/{score_id}/notes", response_model=ScoreContentResponse, status_code=status.HTTP_201_CREATED)
async def add_note(
    score_id: uuid.UUID,
    payload: AddNoteRequest,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    revision, _ = await service.add_note(
        score,
        payload.expected_revision,
        payload.measure_number,
        payload.part_id,
        payload.pitch,
        payload.quarter_length,
    )
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.delete("/{score_id}/notes/{note_id}", response_model=ScoreContentResponse)
async def delete_note(
    score_id: uuid.UUID,
    note_id: str,
    expected_revision: int,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    revision = await service.delete_note_or_rest(score, note_id, expected_revision)
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.post("/{score_id}/rests", response_model=ScoreContentResponse, status_code=status.HTTP_201_CREATED)
async def add_rest(
    score_id: uuid.UUID,
    payload: AddRestRequest,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    revision, _ = await service.add_rest(
        score,
        payload.expected_revision,
        payload.measure_number,
        payload.part_id,
        payload.quarter_length,
    )
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.patch("/{score_id}/rests/{rest_id}", response_model=ScoreContentResponse)
async def update_rest(
    score_id: uuid.UUID,
    rest_id: str,
    payload: RestUpdateRequest,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    revision = await service.update_rest(score, rest_id, payload.expected_revision, payload.quarter_length)
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)


@router.delete("/{score_id}/rests/{rest_id}", response_model=ScoreContentResponse)
async def delete_rest(
    score_id: uuid.UUID,
    rest_id: str,
    expected_revision: int,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    service = ScoreService(db)
    score = await service.get_owned_score(score_id, user_id)
    revision = await service.delete_note_or_rest(score, rest_id, expected_revision)
    return ScoreContentResponse(score_id=score.id, revision=revision, musicxml=score.draft_musicxml_content)
