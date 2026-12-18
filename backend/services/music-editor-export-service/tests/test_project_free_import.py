import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi import HTTPException

from app.api.v1.endpoints import scores
from app.schemas.score import ImportScoreRequest
from app.schemas.version import ScoreVersionResponse
from app.services.musicxml_service import MusicXMLValidationError
from app.services.recognition_client import RecognitionClient, RecognitionClientError


def test_guest_score_version_response_accepts_null_creator():
    response = ScoreVersionResponse(
        id=uuid.uuid4(),
        score_id=uuid.uuid4(),
        version_number=1,
        description=None,
        created_by=None,
        musicxml_content="<score/>",
        created_at=datetime.now(timezone.utc),
    )

    assert response.created_by is None


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", [None, "d88dd334-4cff-46ce-a0c2-66ed879894a0"])
async def test_recognition_client_preserves_optional_project_id(monkeypatch, project_id):
    result_id = "fb068b63-cbe9-4edd-a6ae-100dfc567ca6"

    def respond(request):
        if request.url.path.endswith("/result"):
            return httpx.Response(200, json={"result": {"id": result_id}})
        if request.url.path.endswith("/download"):
            return httpx.Response(200, text='<?xml version="1.0"?><score-partwise/>')
        return httpx.Response(200, json={"status": "completed", "project_id": project_id})

    client_class = httpx.AsyncClient
    monkeypatch.setattr(
        "app.services.recognition_client.httpx.AsyncClient",
        lambda **kwargs: client_class(transport=httpx.MockTransport(respond), **kwargs),
    )
    musicxml, actual_project_id, actual_result_id = await RecognitionClient("Bearer token").get_completed_result("task")
    assert musicxml.startswith("<?xml")
    assert actual_project_id == project_id
    assert actual_result_id == result_id


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["guest", "user"])
async def test_import_score_preserves_ownership_and_recognition_ids(monkeypatch, kind):
    task_id = uuid.uuid4()
    result_id = uuid.uuid4()
    project_id = uuid.uuid4() if kind == "user" else None
    guest_id = uuid.uuid4()
    principal = {"kind": kind, "token": "token"}
    principal.update({"user_id": 7} if kind == "user" else {"guest_session_id": guest_id})
    client = SimpleNamespace(
        get_completed_result=AsyncMock(return_value=("<score/>", str(project_id) if project_id else None, str(result_id)))
    )
    score = SimpleNamespace(id=uuid.uuid4(), draft_revision=1)
    service = SimpleNamespace(create_score=AsyncMock(return_value=score))
    client_factory = Mock(return_value=client)
    monkeypatch.setattr(scores, "RecognitionClient", client_factory)
    monkeypatch.setattr(scores, "ScoreService", lambda db: service)

    actual = await scores.import_score(ImportScoreRequest(recognition_id=task_id), principal, None)

    assert actual is score
    client_factory.assert_called_once_with("Bearer token")
    client.get_completed_result.assert_awaited_once_with(str(task_id))
    service.create_score.assert_awaited_once_with(
        user_id=7 if kind == "user" else None,
        project_id=project_id,
        recognition_result_id=result_id,
        musicxml="<score/>",
        title=f"Recognized score {task_id}",
        guest_session_id=guest_id if kind == "guest" else None,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("error", "expected_status"),
    [(MusicXMLValidationError("invalid MusicXML"), 422), (RecognitionClientError("recognition failed"), 502)],
)
async def test_import_score_maps_service_errors(monkeypatch, error, expected_status):
    client = SimpleNamespace(get_completed_result=AsyncMock(return_value=("<score/>", None, str(uuid.uuid4()))))
    service = SimpleNamespace(create_score=AsyncMock())
    if isinstance(error, RecognitionClientError):
        client.get_completed_result.side_effect = error
    else:
        service.create_score.side_effect = error
    monkeypatch.setattr(scores, "RecognitionClient", lambda token: client)
    monkeypatch.setattr(scores, "ScoreService", lambda db: service)

    with pytest.raises(HTTPException) as exc:
        await scores.import_score(
            ImportScoreRequest(recognition_id=uuid.uuid4()),
            {"kind": "user", "user_id": 7, "token": "token"},
            None,
        )

    assert exc.value.status_code == expected_status
    assert exc.value.detail == str(error)
    assert exc.value.__cause__ is error
