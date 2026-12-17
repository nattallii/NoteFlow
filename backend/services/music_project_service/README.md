# Music Project Service

The Music Project Service owns music projects, original sheet-music uploads,
and recognition request status for NoteFlow. It validates JWT access tokens
issued by the Auth Service but does not access the Auth database or duplicate
authentication logic. Local development uses SeaweedFS as the private S3-compatible object store.

## Run with Docker Compose

```bash
cp backend/services/music_project_service/.env.example backend/services/music_project_service/.env
# Set JWT_SECRET to the same value as the Auth Service.
docker compose up --build -d
```

The service is available at `http://localhost:8002`, with Swagger at
`http://localhost:8002/docs`. The S3 endpoint is private to the Compose network
and is not published to the host.

## Local development

```bash
cd backend/services/music_project_service
uv sync --all-groups
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8002
```

Run tests:

```bash
uv run pytest
```

## Environment variables

| Variable | Purpose |
|---|---|
| `PROJECT_DATABASE_URL` | Async PostgreSQL URL |
| `JWT_SECRET` | Shared HS256 signing secret from Auth Service |
| `JWT_ALG` | JWT algorithm, normally `HS256` |
| `SEAWEEDFS_ENDPOINT` | S3-compatible storage host and port |
| `SEAWEEDFS_ACCESS_KEY` | S3 access key |
| `SEAWEEDFS_SECRET_KEY` | S3 secret key |
| `SEAWEEDFS_BUCKET` | Private original-file bucket |
| `SEAWEEDFS_SECURE` | Use HTTPS for object storage |
| `MAX_UPLOAD_SIZE_BYTES` | Maximum upload size |
| `MAX_PDF_PAGE_COUNT` | Maximum accepted PDF page count |

Set `SEAWEEDFS_ACCESS_KEY` and `SEAWEEDFS_SECRET_KEY` in the service `.env` file to
matching values for the SeaweedFS container. SeaweedFS is available at
`seaweedfs:8333` on the Compose network.

## API

- `POST /api/v1/projects`
- `GET /api/v1/projects?skip=0&limit=50&search=...`
- `GET /api/v1/projects/{project_id}`
- `PATCH /api/v1/projects/{project_id}`
- `DELETE /api/v1/projects/{project_id}`
- `POST /api/v1/projects/{project_id}/files`
- `POST /api/v1/files` (authenticated, project-free upload)
- `GET /api/v1/projects/{project_id}/files`
- `GET /api/v1/files/{file_id}`
- `GET /api/v1/files/{file_id}/download`
- `DELETE /api/v1/files/{file_id}`
- `POST /api/v1/files/{file_id}/recognition`
- `GET /api/v1/recognition/{request_id}`

Example:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Piano Sonata","description":"First draft"}' \
  http://localhost:8002/api/v1/projects

curl -H "Authorization: Bearer $TOKEN" \
  -F "upload=@score.pdf" \
  http://localhost:8002/api/v1/projects/$PROJECT_ID/files
```

## Recognition integration

The editor can upload directly to `POST /api/v1/files` and submit its `id` to
the Recognition Service's `POST /api/v1/recognition` without a `project_id`.
Standalone files remain accessible only to their owning user. Apply the latest
Alembic migration before deploying this workflow.

Recognition requests are dispatched to the Music Recognition Service using the
internal API key. `GET /api/v1/recognition/{request_id}` synchronizes the
project-side status with the linked Recognition task; use its
`recognition_service_task_id` when importing the completed result into the
Editor & Export Service. If dispatch is unavailable, the request fails
explicitly rather than remaining pending without a task.
