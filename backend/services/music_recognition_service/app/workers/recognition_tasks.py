import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select

from app.db.session import AsyncSessionLocal, engine
from app.integrations.music_project_client import MusicProjectClient
from app.models.recognition_attempt import RecognitionAttempt
from app.models.recognition_result import RecognitionResult
from app.models.recognition_task import RecognitionTask
from app.omr.audiveris_engine import AudiverisEngine, OMREngineError
from app.services.image_processing_service import ImageProcessingError, ImageProcessingService
from app.services.musicxml_service import MusicXMLValidationError, merge_musicxml, validate_musicxml
from app.services.storage_service import StorageService
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)


async def process_task(task_id: str) -> None:
    task_uuid = uuid.UUID(task_id)
    async with AsyncSessionLocal() as db:
        task = await db.scalar(select(RecognitionTask).where(RecognitionTask.id == task_uuid))
        if task is None:
            return

        logger.info(json.dumps({
            "event": "recognition_started",
            "recognition_task_id": str(task.id),
            "file_id": str(task.file_id),
            "omr_engine": task.omr_engine,
        }))
        start = datetime.now(timezone.utc)
        task.status = "processing"
        task.processing_started_at = start
        task.error_message = None

        attempts = await db.execute(
            select(RecognitionAttempt).where(RecognitionAttempt.recognition_task_id == task.id)
        )
        attempt_count = len(attempts.scalars().all()) + 1
        attempt = RecognitionAttempt(
            recognition_task_id=task.id,
            attempt_number=attempt_count,
            status="processing",
        )
        db.add(task)
        db.add(attempt)
        await db.commit()

        temp = TemporaryDirectory(prefix="noteflow-omr-")
        preprocess_temp = None
        try:
            if task.guest_session_id:
                data, metadata = await MusicProjectClient().download_guest_file(
                    task.guest_session_id,
                    task.file_id,
                )
            else:
                data, metadata = await MusicProjectClient().download_file(
                    task.project_id,
                    task.file_id,
                    task.user_id,
                )
            logger.info(json.dumps({
                "event": "recognition_source_downloaded",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "input_bytes": len(data),
                "input_format": task.input_format,
            }))
            pages, preprocess_temp = ImageProcessingService().load_and_preprocess(
                data,
                str(metadata["original_filename"]),
            )
            logger.info(json.dumps({
                "event": "recognition_preprocessing_completed",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "processed_page_count": len(pages),
            }))

            engine = AudiverisEngine()
            engine_info = engine.get_engine_info()
            logger.info(json.dumps({
                "event": "omr_started",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "omr_engine": engine_info["engine_name"],
                "omr_engine_version": engine_info["engine_version"],
                "processed_page_count": len(pages),
            }))
            engine_output = Path(temp.name) / "musicxml"
            recognized = engine.recognize(pages, engine_output)

            merged_output = Path(temp.name) / "result.musicxml"
            merge_musicxml(recognized, merged_output)
            summary = validate_musicxml(merged_output)
            logger.info(json.dumps({
                "event": "musicxml_validated",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "musicxml_path": str(merged_output),
                **summary,
            }))

            storage_path, result_filename, file_size = StorageService().store(
                merged_output.read_bytes(),
                task.original_filename,
            )
            logger.info(json.dumps({
                "event": "recognition_output_stored",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "result_path": storage_path,
                "result_file_size": file_size,
            }))

            result = RecognitionResult(
                recognition_task_id=task.id,
                musicxml_storage_path=storage_path,
                original_filename=task.original_filename,
                result_filename=result_filename,
                file_size=file_size,
                page_count=len(pages),
                engine_name=engine_info["engine_name"],
                engine_version=engine_info["engine_version"],
                diagnostics={**summary, "page_count": len(pages)},
            )
            db.add(result)
            await db.flush()
            task.result_id = result.id
            task.status = "completed"
            task.processing_completed_at = datetime.now(timezone.utc)
            task.processing_duration = (task.processing_completed_at - start).total_seconds()
            attempt.status = "completed"
            attempt.completed_at = task.processing_completed_at
            await db.commit()
            logger.info(json.dumps({
                "event": "recognition_completed",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "recognition_result_id": str(result.id),
                **summary,
            }))
        except Exception as exc:
            completed = datetime.now(timezone.utc)
            task.status = "failed"
            task.processing_completed_at = completed
            task.processing_duration = (completed - start).total_seconds()
            task.error_message = (
                str(exc)[:1000]
                if isinstance(exc, (OMREngineError, ImageProcessingError, MusicXMLValidationError))
                else "Recognition failed due to an internal processing error."
            )
            attempt.status = "failed"
            attempt.error_message = str(exc)[:1000]
            attempt.completed_at = completed
            db.add(task)
            db.add(attempt)
            await db.commit()
            logger.exception(json.dumps({
                "event": "recognition_failed",
                "recognition_task_id": str(task.id),
                "file_id": str(task.file_id),
                "error_type": type(exc).__name__,
                "error_message": task.error_message,
            }))
        finally:
            if preprocess_temp is not None:
                preprocess_temp.cleanup()
            temp.cleanup()


@celery_app.task(bind=True, name="recognition.process", autoretry_for=(Exception,), retry_backoff=True, max_retries=1)
def process_recognition_task(self, task_id: str) -> None:
    run_task_with_engine_cleanup(task_id)


def run_task_with_engine_cleanup(task_id: str) -> None:
    async def run_and_dispose() -> None:
        try:
            await process_task(task_id)
        finally:
            await engine.dispose()

    asyncio.run(run_and_dispose())
