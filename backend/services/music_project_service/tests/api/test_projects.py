import jwt
import pytest
import datetime
from app.core.config import settings
from app.main import app
from app.services.storage_service import StorageService


def token(user_id: int = 7):
    return jwt.encode({"sub": str(user_id), "type": "access", "exp": 4102444800}, settings.JWT_SECRET, algorithm=settings.JWT_ALG)


@pytest.mark.asyncio
async def test_create_list_update_and_delete_project(client):
    headers = {"Authorization": f"Bearer {token()}"}
    created = await client.post("/api/v1/projects", json={"title": "Sonata", "description": "Draft"}, headers=headers)
    assert created.status_code == 201
    project_id = created.json()["id"]

    listed = await client.get("/api/v1/projects?search=Son", headers=headers)
    assert listed.status_code == 200
    assert listed.json()[0]["id"] == project_id

    updated = await client.patch(f"/api/v1/projects/{project_id}", json={"title": "Piano Sonata"}, headers=headers)
    assert updated.status_code == 200
    assert updated.json()["title"] == "Piano Sonata"

    deleted = await client.delete(f"/api/v1/projects/{project_id}", headers=headers)
    assert deleted.status_code == 204


@pytest.mark.asyncio
async def test_project_access_is_user_isolated(client):
    first_headers = {"Authorization": f"Bearer {token(11)}"}
    second_headers = {"Authorization": f"Bearer {token(12)}"}
    created = await client.post("/api/v1/projects", json={"title": "Private"}, headers=first_headers)
    project_id = created.json()["id"]
    response = await client.get(f"/api/v1/projects/{project_id}", headers=second_headers)
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_authentication_is_required(client):
    response = await client.get("/api/v1/projects")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_creating_a_project_requires_authentication(client):
    response = await client.post(
        "/api/v1/projects",
        json={"title": "Guest project"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_expired_token_is_rejected(client):
    expired = jwt.encode(
        {
            "sub": "7",
            "type": "access",
            "exp": datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=1),
        },
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALG,
    )
    response = await client.get(
        "/api/v1/projects",
        headers={"Authorization": f"Bearer {expired}"},
    )
    assert response.status_code == 401
