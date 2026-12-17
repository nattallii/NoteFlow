
from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "noteflow_music_recognition",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=["app.workers.recognition_tasks"],
)

celery_app.conf.update(
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_time_limit=settings.OMR_TIMEOUT_SECONDS + 300,
)
