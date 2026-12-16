import httpx
import pytest

from app.services.recognition_client import RecognitionClient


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
