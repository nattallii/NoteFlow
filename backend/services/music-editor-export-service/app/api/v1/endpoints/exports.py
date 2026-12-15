import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_principal
from app.db.session import get_db
from app.models.export import ExportJob
from app.models.score import ScoreVersion
from app.schemas.export import CreateExportRequest, ExportResponse
from app.services.export_service import ExportError, ExportService
from app.services.musicxml_service import MusicXMLValidationError
from app.services.score_service import ScoreService

router = APIRouter(tags=["exports"])


@router.post("/scores/{score_id}/exports", response_model=ExportResponse)
async def create_export(
    score_id: uuid.UUID,
    payload: CreateExportRequest,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    service = ScoreService(db)
    if principal["kind"] == "guest":
        score = await service.get_guest_score(score_id, principal["guest_session_id"])
    else:
        score = await service.get_owned_score(score_id, principal["user_id"])

    if payload.version_id:
        version = await service.get_version(score, payload.version_id)
        musicxml = version.musicxml_content
    else:
        musicxml = score.draft_musicxml_content

    job = ExportJob(
        score_id=score.id,
        version_id=version.id if payload.version_id else None,
        user_id=principal["user_id"] if principal["kind"] == "user" else None,
        guest_session_id=principal["guest_session_id"] if principal["kind"] == "guest" else None,
        format=payload.format,
        status="processing",
    )
    db.add(job)
    await db.flush()

    try:
        if payload.format == "musicxml":
            path = ExportService.export_musicxml(musicxml, job.id)
        elif payload.format == "midi":
            path = ExportService.export_midi(musicxml, job.id)
        else:
            path = ExportService.export_pdf(musicxml, job.id)
        job.status = "completed"
        job.storage_path = str(path)
        job.completed_at = datetime.now(timezone.utc)
        await db.commit()
    except (ExportError, MusicXMLValidationError, OSError, ValueError) as exc:
        job.status = "failed"
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        await db.commit()
    await db.refresh(job)
    if job.status == "failed":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, job.error_message)
    return job


@router.get("/exports/{export_id}", response_model=ExportResponse)
async def get_export(
    export_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    if principal["kind"] == "guest":
        result = await db.execute(select(ExportJob).where(
            ExportJob.id == export_id,
            ExportJob.guest_session_id == principal["guest_session_id"],
        ))
    else:
        result = await db.execute(select(ExportJob).where(
            ExportJob.id == export_id,
            ExportJob.user_id == principal["user_id"],
        ))
    job = result.scalar_one_or_none()
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Export not found")
    return job


@router.get("/exports/{export_id}/download")
async def download_export(
    export_id: uuid.UUID,
    principal=Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
):
    if principal["kind"] == "guest":
        result = await db.execute(select(ExportJob).where(
            ExportJob.id == export_id,
            ExportJob.guest_session_id == principal["guest_session_id"],
        ))
    else:
        result = await db.execute(select(ExportJob).where(
            ExportJob.id == export_id,
            ExportJob.user_id == principal["user_id"],
        ))
    job = result.scalar_one_or_none()
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Export not found")
    if job.status != "completed" or not job.storage_path:
        raise HTTPException(status.HTTP_409_CONFLICT, "Export is not available")
    path = Path(job.storage_path)
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Export file not found")
    media_types = {
        "musicxml": "application/vnd.recordare.musicxml+xml",
        "midi": "audio/midi",
        "pdf": "application/pdf",
    }
    return FileResponse(
        path,
        media_type=media_types[job.format],
        filename=f"score-{job.score_id}.{job.format if job.format != 'midi' else 'mid'}",
    )
