import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class CreateRecognitionRequest(BaseModel):
    project_id: uuid.UUID | None = None
    file_id: uuid.UUID


class InternalCreateRecognitionRequest(BaseModel):
    project_id: uuid.UUID
    file_id: uuid.UUID
    user_id: int


class RecognitionTaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID | None = None
    file_id: uuid.UUID
    status: Literal["pending", "processing", "completed", "failed"]
    error_message: str | None
    processing_started_at: datetime | None
    processing_completed_at: datetime | None
    processing_duration: float | None
    created_at: datetime
    updated_at: datetime


class RecognitionResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    recognition_task_id: uuid.UUID
    original_filename: str
    result_filename: str
    file_size: int
    page_count: int
    engine_name: str
    engine_version: str
    diagnostics: dict[str, int]
    created_at: datetime


class RecognitionResultResponse(BaseModel):
    task_status: Literal["pending", "processing", "completed", "failed"]
    result: RecognitionResultOut | None = None
