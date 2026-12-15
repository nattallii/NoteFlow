import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class CreateExportRequest(BaseModel):
    format: Literal["musicxml", "midi", "pdf"]
    version_id: uuid.UUID | None = None


class ExportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    score_id: uuid.UUID
    version_id: uuid.UUID | None
    format: str
    status: Literal["pending", "processing", "completed", "failed"]
    error_message: str | None
    created_at: datetime
    completed_at: datetime | None
