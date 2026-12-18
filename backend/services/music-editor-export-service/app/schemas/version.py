import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class CreateVersionRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    description: str | None = Field(default=None, max_length=1024)


class ScoreVersionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    score_id: uuid.UUID
    version_number: int
    description: str | None
    created_by: int | None
    musicxml_content: str
    created_at: datetime


class RestoreVersionRequest(BaseModel):
    expected_revision: int = Field(ge=1)
