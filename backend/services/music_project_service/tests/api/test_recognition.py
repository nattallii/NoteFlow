import jwt
import pytest

from app.core.config import settings
from app.models.project import MusicProject
from app.models.uploaded_file import UploadedFile
from app.services.recognition_service import RecognitionIntegrationAdapter


def token(user_id: int = 21):
    return jwt.encode({"sub": str(user_id), "type": "access", "exp": 4102444800}, settings.JWT_SECRET, algorithm=settings.JWT_ALG)


@pytest.mark.asyncio
async def test_create_and_retrieve_recognition_request(client, db_session, monkeypatch):
    task_id = "0e4b7991-4787-48f0-ac78-6be55e820071"

    async def dispatch(self, file_id, project_id, user_id):
        return task_id

    async def get_task(self, recognition_task_id, authorization):
        assert recognition_task_id == task_id
        assert authorization.startswith("Bearer ")
        return {
            "id": task_id,
            "file_id": str(uploaded.id),
            "project_id": str(project.id),
            "status": "processing",
            "error_message": None,
        }

    monkeypatch.setattr(RecognitionIntegrationAdapter, "dispatch", dispatch)
    monkeypatch.setattr(RecognitionIntegrationAdapter, "get_task", get_task)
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
    assert created.json()["recognition_service_task_id"] == task_id
    request_id = created.json()["id"]

    fetched = await client.get(f"/api/v1/recognition/{request_id}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["file_id"] == str(uploaded.id)
    assert fetched.json()["status"] == "processing"

    duplicate = await client.post(f"/api/v1/files/{uploaded.id}/recognition", headers=headers)
    assert duplicate.status_code == 409
