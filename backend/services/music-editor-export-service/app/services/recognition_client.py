
import httpx
from fastapi import HTTPException, status

from app.core.config import settings


class RecognitionClientError(RuntimeError):
    pass


class RecognitionClient:
    def __init__(self, authorization: str | None):
        self.authorization = authorization

    async def get_completed_result(
        self,
        recognition_id: str,
    ) -> tuple[str, str | None, str]:

        headers = {
            "X-Internal-API-Key": settings.INTERNAL_API_KEY,
        }

        if self.authorization:
            headers["Authorization"] = self.authorization

        if settings.VERCEL_AUTOMATION_BYPASS_SECRET:
            headers["x-vercel-protection-bypass"] = (
                settings.VERCEL_AUTOMATION_BYPASS_SECRET
            )

        base = settings.MUSIC_RECOGNITION_SERVICE_URL.rstrip("/")
        timeout = httpx.Timeout(
            settings.RECOGNITION_REQUEST_TIMEOUT_SECONDS
        )

        async with httpx.AsyncClient(timeout=timeout) as client:
            try:
                # 1. Отримуємо статус завдання
                task_response = await client.get(
                    f"{base}/api/v1/recognition/{recognition_id}",
                    headers=headers,
                )

                if task_response.status_code == 401:
                    raise HTTPException(
                        status.HTTP_401_UNAUTHORIZED,
                        "Recognition authentication failed",
                    )

                if task_response.status_code == 404:
                    raise HTTPException(
                        status.HTTP_404_NOT_FOUND,
                        "Recognition task not found",
                    )

                if task_response.status_code >= 400:
                    raise RecognitionClientError(
                        f"Recognition task request failed "
                        f"({task_response.status_code}): "
                        f"{task_response.text[:500]}"
                    )

                task = task_response.json()

                if task.get("status") != "completed":
                    raise HTTPException(
                        status.HTTP_409_CONFLICT,
                        f"Recognition is not completed "
                        f"(status: {task.get('status')})",
                    )

                # 2. Отримуємо метадані результату
                result_response = await client.get(
                    f"{base}/api/v1/recognition/"
                    f"{recognition_id}/result",
                    headers=headers,
                )

                if result_response.status_code >= 400:
                    raise RecognitionClientError(
                        f"Recognition result request failed "
                        f"({result_response.status_code}): "
                        f"{result_response.text[:500]}"
                    )

                result = result_response.json().get("result")

                if not result:
                    raise RecognitionClientError(
                        "Recognition result metadata is missing"
                    )

                # 3. Завантажуємо MusicXML
                download_response = await client.get(
                    f"{base}/api/v1/recognition/"
                    f"{recognition_id}/download",
                    headers=headers,
                )

                if download_response.status_code >= 400:
                    raise RecognitionClientError(
                        f"Recognition MusicXML download failed "
                        f"({download_response.status_code}): "
                        f"{download_response.text[:500]}"
                    )

                content_type = download_response.headers.get(
                    "content-type", ""
                )

                content = download_response.content

                if (
                    "musicxml" not in content_type
                    and not content.lstrip().startswith(b"<?xml")
                ):
                    raise RecognitionClientError(
                        "Recognition response is not MusicXML"
                    )

                musicxml = content.decode("utf-8")

                return (
                    musicxml,
                    str(task["project_id"])
                    if task.get("project_id")
                    else None,
                    str(result["id"]),
                )

            except httpx.TimeoutException as exc:
                raise RecognitionClientError(
                    "Recognition service request timed out"
                ) from exc

            except httpx.RequestError as exc:
                raise RecognitionClientError(
                    f"Recognition service connection failed: "
                    f"{type(exc).__name__}: {exc}"
                ) from exc
