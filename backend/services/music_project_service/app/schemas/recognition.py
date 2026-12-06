import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class RecognitionRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    file_id: uuid.UUID
    status: Literal["uploaded", "pending", "processing", "completed", "failed"]
    recognition_service_task_id: str | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime
