import httpx

from app.core.config import settings


class MusicProjectClientError(Exception):
    pass


class MusicProjectClient:
    def __init__(self):
        self.base_url = settings.MUSIC_PROJECT_SERVICE_URL.rstrip("/")
        self.headers = {"X-Internal-Api-Key": settings.INTERNAL_API_KEY}

    async def get_file(self, project_id, file_id, user_id: int) -> dict:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/internal/files/{file_id}",
                headers=self.headers,
                params={"project_id": str(project_id), "user_id": user_id},
            )
            if response.status_code == 404:
                raise MusicProjectClientError("File or project ownership not found")
            if response.status_code >= 400:
                raise MusicProjectClientError("Music Project Service rejected the file request")
            return response.json()

    async def download_file(self, project_id, file_id, user_id: int) -> tuple[bytes, dict]:
        metadata = await self.get_file(project_id, file_id, user_id)
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/internal/files/{file_id}/download",
                headers=self.headers,
                params={"project_id": str(project_id), "user_id": user_id},
            )
            if response.status_code >= 400:
                raise MusicProjectClientError("Could not download the original file")
            return response.content, metadata
