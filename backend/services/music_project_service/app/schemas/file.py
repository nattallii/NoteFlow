import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class UploadedFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID | None
    original_filename: str
    storage_filename: str
    mime_type: str
    file_extension: str
    file_size: int
    page_count: int | None
    uploaded_at: datetime
