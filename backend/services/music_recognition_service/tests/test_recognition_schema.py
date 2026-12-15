import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

from app.schemas.recognition import RecognitionResultOut


def test_recognition_result_schema_accepts_orm_attributes():
    result = SimpleNamespace(
        id=uuid.uuid4(),
        recognition_task_id=uuid.uuid4(),
        original_filename="score.jpg",
        result_filename="score.musicxml",
        file_size=1024,
        page_count=1,
        engine_name="Audiveris",
        engine_version="5.6.2",
        diagnostics={"part_count": 1, "page_count": 1},
        created_at=datetime.now(timezone.utc),
    )

    parsed = RecognitionResultOut.model_validate(result)

    assert parsed.id == result.id
    assert parsed.result_filename == result.result_filename
    assert parsed.diagnostics == result.diagnostics
