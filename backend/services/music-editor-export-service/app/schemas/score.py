import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ImportScoreRequest(BaseModel):
    recognition_id: uuid.UUID


class ScoreResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: int | None
    project_id: uuid.UUID | None
    recognition_result_id: uuid.UUID
    title: str
    current_version_id: uuid.UUID | None
    draft_revision: int
    created_at: datetime
    updated_at: datetime


class ScoreContentResponse(BaseModel):
    score_id: uuid.UUID
    revision: int
    musicxml: str
    element_id: str | None = None


class ScoreUpdateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)


class NoteUpdateRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    pitch: str | None = None
    octave: int | None = Field(default=None, ge=0, le=9)
    accidental: Literal["sharp", "flat", "natural", "double-sharp", "double-flat"] | None = None
    quarter_length: float | None = Field(default=None, gt=0)


class RestUpdateRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    quarter_length: float = Field(gt=0)


class AddNoteRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    measure_number: int = Field(ge=1)
    part_id: str | None = None
    voice_id: str | None = None
    position: float | None = Field(default=None, ge=0)
    pitch: str = Field(min_length=1, max_length=16)
    octave: int | None = Field(default=None, ge=0, le=9)
    accidental: Literal["sharp", "flat", "natural", "double-sharp", "double-flat"] | None = None
    quarter_length: float = Field(gt=0)


class AddRestRequest(BaseModel):
    expected_revision: int = Field(ge=1)
    measure_number: int = Field(ge=1)
    part_id: str | None = None
    voice_id: str | None = None
    position: float | None = Field(default=None, ge=0)
    quarter_length: float = Field(gt=0)


class ElementResponse(BaseModel):
    id: str
    kind: Literal["note", "rest", "chord"]
    pitch: str | None = None
    octave: int | None = None
    quarter_length: float
    measure_number: int
    part_id: str


class ScoreContentStructure(BaseModel):
    revision: int
    parts: list[dict]
    notes_and_rests: list[ElementResponse]


class NotationNote(BaseModel):
    id: str
    kind: Literal["note", "rest", "chord"]
    pitch: str | None = None
    octave: int | None = None
    accidental: str | None = None
    pitch_accidentals: list[str | None] = Field(default_factory=list)
    tone_ids: list[str] = Field(default_factory=list)
    duration: float
    type: str | None = None
    dotted: bool = False
    dots: int = 0
    grace: bool = False
    slash: bool = False
    tie: str | None = None
    tuplets: list[dict[str, Any]] = Field(default_factory=list)
    source_id: str | None = None
    offset: float = Field(ge=0)
    measure_number: int
    part_id: str
    voice_id: str | None = None
    staff: int = Field(default=1, ge=1)


class NotationMeasure(BaseModel):
    number: int
    clef: str | None = None
    key_signature: str | None = None
    time_signature: str | None = None
    elements: list[NotationNote]


class NotationPart(BaseModel):
    id: str
    name: str
    instrument: str | None = None
    staves: list[int] = Field(default_factory=list)
    measures: list[NotationMeasure]


class NotationResponse(BaseModel):
    score_id: uuid.UUID
    title: str
    composer: str | None = None
    tempo: float | None = None
    key_signature: str | None = None
    time_signature: str | None = None
    revision: int
    parts: list[NotationPart]
