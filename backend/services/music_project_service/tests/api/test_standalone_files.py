import io
import uuid

import jwt
import pytest
from PIL import Image

from app.core.config import settings
from app.services.storage_service import StorageService


def headers(user_id):
    token = jwt.encode(
        {"sub": str(user_id), "type": "access", "exp": 4102444800},
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALG,
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_standalone_upload_is_owned_and_available_to_recognition(client, monkeypatch):
    monkeypatch.setattr(StorageService, "upload", lambda *args: None)
    monkeypatch.setattr(settings, "INTERNAL_API_KEY", "test-internal-key")
    image = io.BytesIO()
    Image.new("RGB", (10, 10), "white").save(image, format="PNG")

    response = await client.post(
        "/api/v1/files",
        headers=headers(7),
        files={"upload": ("score.png", image.getvalue(), "image/png")},
    )
    assert response.status_code == 201
    assert response.json()["project_id"] is None
    file_id = response.json()["id"]

    assert (await client.get(f"/api/v1/files/{file_id}", headers=headers(7))).status_code == 200
    assert (await client.get(f"/api/v1/files/{file_id}", headers=headers(8))).status_code == 404
    internal_headers = {"X-Internal-Api-Key": "test-internal-key"}
    assert (await client.get(
        f"/api/v1/internal/files/{file_id}", params={"user_id": 7}, headers=internal_headers,
    )).status_code == 200
    assert (await client.get(
        f"/api/v1/internal/files/{file_id}", params={"user_id": 8}, headers=internal_headers,
    )).status_code == 404
    assert (await client.get(
        f"/api/v1/internal/files/{file_id}",
        params={"user_id": 7, "project_id": str(uuid.uuid4())},
        headers=internal_headers,
    )).status_code == 404
    assert (await client.get(
        f"/api/v1/internal/files/{file_id}", params={"user_id": 7},
    )).status_code == 401
    client.cookies.set("noteflow_access", headers(7)["Authorization"].split()[1])
    assert (await client.get(f"/api/v1/files/{file_id}")).status_code == 200


@pytest.mark.asyncio
async def test_standalone_upload_requires_account_and_valid_file(client):
    assert (await client.post(
        "/api/v1/files", files={"upload": ("score.png", b"invalid", "image/png")},
    )).status_code == 401
    assert (await client.post(
        "/api/v1/files", headers=headers(7),
        files={"upload": ("score.txt", b"invalid", "text/plain")},
    )).status_code == 415
