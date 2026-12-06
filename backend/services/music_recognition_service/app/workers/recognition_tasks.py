import asyncio
import uuid
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.integrations.music_project_client import MusicProjectClient
from app.models.recognition_attempt import RecognitionAttempt
from app.models.recognition_result import RecognitionResult
from app.models.recognition_task import RecognitionTask
from app.omr.audiveris_engine import AudiverisEngine, OMREngineError
from app.services.image_processing_service import ImageProcessingService
from app.services.musicxml_service import merge_musicxml, validate_musicxml
from app.services.storage_service import StorageService
from app.workers.celery_app import celery_app


async def process_task(task_id: str) -> None:
    task_uuid = uuid.UUID(task_id)
    async with AsyncSessionLocal() as db:
        task = await db.scalar(select(RecognitionTask).where(RecognitionTask.id == task_uuid))
        if task is None:
            return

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
        try:
            data, metadata = await MusicProjectClient().download_file(
                task.project_id,
                task.file_id,
                task.user_id,
            )
            pages, preprocess_temp = ImageProcessingService().load_and_preprocess(
                data,
                str(metadata["original_filename"]),
            )

            engine = AudiverisEngine()
            engine_output = Path(temp.name) / "musicxml"
            recognized = engine.recognize(pages, engine_output)

            merged_output = Path(temp.name) / "result.musicxml"
            merge_musicxml(recognized, merged_output)
            validate_musicxml(merged_output)

            storage_path, result_filename, file_size = StorageService().store(
                merged_output.read_bytes(),
                task.original_filename,
            )

            result = RecognitionResult(
                recognition_task_id=task.id,
                musicxml_storage_path=storage_path,
                original_filename=task.original_filename,
                result_filename=result_filename,
                file_size=file_size,
                page_count=len(pages),
                engine_name="Audiveris",
                engine_version=engine.get_engine_info()["engine_version"],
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
            preprocess_temp.cleanup()
        except Exception as exc:
            completed = datetime.now(timezone.utc)
            task.status = "failed"
            task.processing_completed_at = completed
            task.processing_duration = (completed - start).total_seconds()
            task.error_message = (
                "No score could be recognized. Upload a clearer, higher-resolution scan."
                if isinstance(exc, OMREngineError)
                else "Recognition failed. Review the task logs for technical details."
            )
            attempt.status = "failed"
            attempt.error_message = str(exc)[:1000]
            attempt.completed_at = completed
            db.add(task)
            db.add(attempt)
            await db.commit()
            # Technical details are intentionally retained only in worker logs.
            print(f"Recognition task {task.id} failed: {type(exc).__name__}: {exc}")
        finally:
            temp.cleanup()


@celery_app.task(bind=True, name="recognition.process", autoretry_for=(Exception,), retry_backoff=True, max_retries=1)
def process_recognition_task(self, task_id: str) -> None:
    asyncio.run(process_task(task_id))
