import asyncio
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints import recognition


@pytest.fixture
def completed_task(monkeypatch):
    task_id = uuid.uuid4()
    result = SimpleNamespace(
        id=uuid.uuid4(),
        recognition_task_id=task_id,
        musicxml_storage_path="results/score.musicxml",
        original_filename="score.pdf",
        result_filename="score.musicxml",
        file_size=10,
        page_count=1,
        engine_name="test",
        engine_version="1",
        diagnostics={},
        created_at=datetime.now(timezone.utc),
    )
    task = SimpleNamespace(id=task_id, status="completed", result=result)
    service = SimpleNamespace(get=AsyncMock(return_value=task), get_guest=AsyncMock(return_value=task))
    storage = Mock()
    monkeypatch.setattr(recognition, "RecognitionService", lambda db: service)
    monkeypatch.setattr(recognition, "StorageService", lambda: storage)
    return task, service, storage


def test_result_checks_storage_size_for_guest(completed_task):
    task, service, storage = completed_task
    storage.get_size.return_value = task.result.file_size
    guest_id = uuid.uuid4()

    response = asyncio.run(
        recognition.get_recognition_result(task.id, {"kind": "guest", "guest_session_id": guest_id}, None)
    )

    service.get_guest.assert_awaited_once_with(task.id, guest_id)
    storage.get_size.assert_called_once_with(task.result.musicxml_storage_path)
    assert response.task_status == "completed"
    assert response.result.id == task.result.id


@pytest.mark.parametrize("storage_error", [False, True])
def test_result_unavailable_when_size_mismatches_or_storage_fails(completed_task, caplog, storage_error):
    task, service, storage = completed_task
    if storage_error:
        storage.get_size.side_effect = OSError("storage unavailable")
    else:
        storage.get_size.return_value = task.result.file_size - 1

    with pytest.raises(HTTPException) as exc:
        asyncio.run(recognition.get_recognition_result(task.id, {"kind": "user", "user_id": 7}, None))

    service.get.assert_awaited_once_with(task.id, 7)
    assert exc.value.status_code == 404
    assert exc.value.detail == "Persisted MusicXML result is unavailable"
    if storage_error:
        assert any(
            record.message == "Failed to verify MusicXML result"
            and record.recognition_id == str(task.id)
            for record in caplog.records
        )


def test_result_preserves_storage_http_exception(completed_task):
    task, _, storage = completed_task
    storage.get_size.side_effect = HTTPException(503, "Storage unavailable")

    with pytest.raises(HTTPException) as exc:
        asyncio.run(recognition.get_recognition_result(task.id, {"kind": "user", "user_id": 7}, None))

    assert exc.value.status_code == 503
    assert exc.value.detail == "Storage unavailable"


def test_download_reads_storage_for_guest(completed_task):
    task, service, storage = completed_task
    storage.read.return_value = b"0123456789"
    guest_id = uuid.uuid4()

    response = asyncio.run(
        recognition.download_recognition(task.id, {"kind": "guest", "guest_session_id": guest_id}, None)
    )

    service.get_guest.assert_awaited_once_with(task.id, guest_id)
    storage.read.assert_called_once_with(task.result.musicxml_storage_path)
    assert response.body == b"0123456789"
    assert response.media_type == "application/vnd.recordare.musicxml+xml"
    assert response.headers["content-disposition"] == 'attachment; filename="score.musicxml"'


@pytest.mark.parametrize("storage_error", [False, True])
def test_download_unavailable_when_size_mismatches_or_storage_fails(completed_task, caplog, storage_error):
    task, service, storage = completed_task
    if storage_error:
        storage.read.side_effect = OSError("storage unavailable")
    else:
        storage.read.return_value = b"short"

    with pytest.raises(HTTPException) as exc:
        asyncio.run(recognition.download_recognition(task.id, {"kind": "user", "user_id": 7}, None))

    service.get.assert_awaited_once_with(task.id, 7)
    assert exc.value.status_code == 404
    assert exc.value.detail == "Persisted MusicXML result is unavailable"
    if storage_error:
        assert any(
            record.message == "Failed to download MusicXML result"
            and record.recognition_id == str(task.id)
            for record in caplog.records
        )


def test_download_preserves_storage_http_exception(completed_task):
    task, _, storage = completed_task
    storage.read.side_effect = HTTPException(503, "Storage unavailable")

    with pytest.raises(HTTPException) as exc:
        asyncio.run(recognition.download_recognition(task.id, {"kind": "user", "user_id": 7}, None))

    assert exc.value.status_code == 503
    assert exc.value.detail == "Storage unavailable"
