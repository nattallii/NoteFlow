import unittest
import uuid
from unittest.mock import AsyncMock, patch

import httpx

from app.integrations.music_project_client import MusicProjectClient
from app.services.recognition_service import RecognitionService


class ProjectFreeRecognitionTests(unittest.IsolatedAsyncioTestCase):
    async def test_authenticated_task_checks_file_ownership_without_project(self):
        file_id = uuid.uuid4()
        service = RecognitionService(None)
        service.project_client.get_file = AsyncMock(return_value={"original_filename": "score.pdf"})
        service.repo.active_for_file = AsyncMock(return_value=None)
        service.repo.add = AsyncMock(side_effect=lambda task: task)

        task = await service.create(None, file_id, 7)

        service.project_client.get_file.assert_awaited_once_with(None, file_id, 7)
        self.assertIsNone(task.project_id)
        self.assertEqual(task.file_id, file_id)
        self.assertEqual(task.user_id, 7)
        self.assertEqual(task.input_format, "pdf")

    async def test_project_free_file_lookup_and_download_omit_project_id(self):
        requests = []

        def respond(request):
            requests.append(request)
            if request.url.path.endswith("/download"):
                return httpx.Response(200, content=b"sheet music")
            return httpx.Response(200, json={"original_filename": "score.pdf"})

        client_class = httpx.AsyncClient
        with patch(
            "app.integrations.music_project_client.httpx.AsyncClient",
            side_effect=lambda **kwargs: client_class(transport=httpx.MockTransport(respond), **kwargs),
        ):
            data, metadata = await MusicProjectClient().download_file(None, uuid.uuid4(), 7)
        self.assertEqual(data, b"sheet music")
        self.assertEqual(metadata["original_filename"], "score.pdf")
        for request in requests:
            self.assertEqual(request.url.params["user_id"], "7")
            self.assertNotIn("project_id", request.url.params)


if __name__ == "__main__":
    unittest.main()
