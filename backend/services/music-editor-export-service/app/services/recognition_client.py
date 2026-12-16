import httpx
from fastapi import HTTPException, status

from app.core.config import settings


class RecognitionClientError(RuntimeError):
    pass


class RecognitionClient:
    def __init__(self, authorization: str | None):
        self.authorization = authorization

    async def get_completed_result(self, recognition_id: str) -> tuple[str, str | None, str]:
        headers = {"X-Internal-API-Key": settings.INTERNAL_API_KEY}
        if self.authorization:
            headers["Authorization"] = self.authorization
        base = settings.MUSIC_RECOGNITION_SERVICE_URL.rstrip("/")
        timeout = httpx.Timeout(settings.RECOGNITION_REQUEST_TIMEOUT_SECONDS)
        async with httpx.AsyncClient(timeout=timeout) as client:
            try:
                task_response = await client.get(
                    f"{base}/api/v1/recognition/{recognition_id}",
                    headers=headers,
                )
                if task_response.status_code == 401:
                    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Recognition authentication failed")
                if task_response.status_code == 404:
                    raise HTTPException(status.HTTP_404_NOT_FOUND, "Recognition task not found")
                if task_response.status_code >= 400:
                    raise RecognitionClientError(
                        f"Recognition task request failed ({task_response.status_code})"
                    )
                task = task_response.json()
                if task.get("status") != "completed":
                    raise HTTPException(
                        status.HTTP_409_CONFLICT,
                        f"Recognition is not completed (status: {task.get('status')})",
                    )

                result_response = await client.get(
                    f"{base}/api/v1/recognition/{recognition_id}/result",
                    headers=headers,
                )
                if result_response.status_code >= 400:
                    raise RecognitionClientError(
                        f"Recognition result request failed ({result_response.status_code})"
                    )
                result = result_response.json().get("result")
                if not result:
                    raise RecognitionClientError("Recognition result metadata is missing")

                download_response = await client.get(
                    f"{base}/api/v1/recognition/{recognition_id}/download",
                    headers=headers,
                )
                if download_response.status_code >= 400:
                    raise RecognitionClientError(
                        f"Recognition MusicXML download failed ({download_response.status_code})"
                    )
                content_type = download_response.headers.get("content-type", "")
                if "musicxml" not in content_type and not download_response.content.strip().startswith(b"<?xml"):
                    raise RecognitionClientError("Recognition response is not MusicXML")
                musicxml = download_response.text
                return musicxml, str(task["project_id"]) if task.get("project_id") else None, str(result["id"])
            except httpx.TimeoutException as exc:
                raise RecognitionClientError("Recognition service request timed out") from exc
            except httpx.RequestError as exc:
                raise RecognitionClientError("Recognition service is unavailable") from exc
