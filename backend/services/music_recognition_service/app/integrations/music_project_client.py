
import httpx

from app.core.config import settings


class MusicProjectClientError(Exception):
    pass


class MusicProjectClient:
    def __init__(self):
        self.base_url = settings.MUSIC_PROJECT_SERVICE_URL.rstrip("/")
        self.headers = {
    "X-Internal-Api-Key": settings.INTERNAL_API_KEY,
    "x-vercel-protection-bypass": settings.VERCEL_AUTOMATION_BYPASS_SECRET,
}

    def _check_response(self, response: httpx.Response) -> None:
        if response.status_code != 200:
            location = response.headers.get("location", "not provided")
            content_type = response.headers.get(
                "content-type", "not provided"
            )

            raise MusicProjectClientError(
                f"Music Project Service returned HTTP "
                f"{response.status_code}. "
                f"Location: {location}. "
                f"Content-Type: {content_type}. "
                f"Response: {response.text[:500]}"
            )

    def _parse_json(self, response: httpx.Response) -> dict:
        self._check_response(response)

        try:
            return response.json()
        except ValueError as exc:
            raise MusicProjectClientError(
                "Music Project Service returned invalid JSON"
            ) from exc

    async def get_guest_file(self, guest_session_id: str, file_id) -> dict:
        async with httpx.AsyncClient(
            timeout=15.0,
            follow_redirects=False,
        ) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/internal/guest/files/{file_id}",
                headers=self.headers,
                params={"guest_session_id": guest_session_id},
            )
            return self._parse_json(response)

    async def download_guest_file(
        self,
        guest_session_id: str,
        file_id,
    ) -> tuple[bytes, dict]:
        metadata = await self.get_guest_file(guest_session_id, file_id)

        async with httpx.AsyncClient(
            timeout=60.0,
            follow_redirects=False,
        ) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/internal/guest/files/{file_id}/download",
                headers=self.headers,
                params={"guest_session_id": guest_session_id},
            )
            self._check_response(response)

            return response.content, metadata

    async def get_file(self, project_id, file_id, user_id: int) -> dict:
        params = {"user_id": user_id}

        if project_id is not None:
            params["project_id"] = str(project_id)

        async with httpx.AsyncClient(
            timeout=15.0,
            follow_redirects=False,
        ) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/internal/files/{file_id}",
                headers=self.headers,
                params=params,
            )
            if response.status_code == 404:
                raise MusicProjectClientError(
                    "File or project ownership not found"
                )

            return self._parse_json(response)

    async def download_file(
        self,
        project_id,
        file_id,
        user_id: int,
    ) -> tuple[bytes, dict]:
        metadata = await self.get_file(project_id, file_id, user_id)

        params = {"user_id": user_id}

        if project_id is not None:
            params["project_id"] = str(project_id)

        async with httpx.AsyncClient(
            timeout=60.0,
            follow_redirects=False,
        ) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/internal/files/{file_id}/download",
                headers=self.headers,
                params=params,
            )
            self._check_response(response)

            return response.content, metadata
