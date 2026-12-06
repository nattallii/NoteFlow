import jwt
import pytest

from app.core.config import settings
from app.models.project import MusicProject
from app.models.uploaded_file import UploadedFile


def token(user_id: int = 21):
    return jwt.encode({"sub": str(user_id), "type": "access", "exp": 4102444800}, settings.JWT_SECRET, algorithm=settings.JWT_ALG)


@pytest.mark.asyncio
async def test_create_and_retrieve_recognition_request(client, db_session):
    headers = {"Authorization": f"Bearer {token()}"}
    project = MusicProject(user_id=21, title="Recognition")
    db_session.add(project)
    await db_session.flush()
    uploaded = UploadedFile(
        project_id=project.id,
        original_filename="score.pdf",
        storage_filename="score.pdf",
        storage_path="projects/test/score.pdf",
        mime_type="application/pdf",
        file_extension=".pdf",
        file_size=100,
    )
    db_session.add(uploaded)
    await db_session.commit()
    await db_session.refresh(uploaded)

    created = await client.post(f"/api/v1/files/{uploaded.id}/recognition", headers=headers)
    assert created.status_code == 201
    assert created.json()["status"] == "pending"
    request_id = created.json()["id"]

    fetched = await client.get(f"/api/v1/recognition/{request_id}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["file_id"] == str(uploaded.id)

    duplicate = await client.post(f"/api/v1/files/{uploaded.id}/recognition", headers=headers)
    assert duplicate.status_code == 409
