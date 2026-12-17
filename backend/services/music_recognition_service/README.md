# Music Recognition Service

The Music Recognition Service converts uploaded printed sheet music into
MusicXML. It owns recognition task state, OMR execution, temporary processing,
and persistent generated MusicXML results.

## Architecture

- FastAPI exposes protected recognition APIs.
- Celery and Redis execute OMR outside HTTP requests.
- PostgreSQL stores tasks, results, and attempts.
- Audiveris performs Optical Music Recognition.
- OpenCV and Pillow preprocess JPG, JPEG, PNG, and PDF inputs.
- Music21 validates generated MusicXML and persists notation/page-count diagnostics
  with each recognition result.
- The Music Project Service remains the owner of original files and project
  ownership. The recognition service retrieves originals only through its
  authenticated internal API.

## Audiveris licensing

Audiveris is selected because it is a mature, batch-capable printed-sheet OMR
engine with direct MusicXML export and is practical to run with Java in Docker.
Audiveris is AGPL-3.0 licensed. Deployments that distribute or expose modified
Audiveris components should obtain appropriate legal review.

## Run

```bash
cp backend/services/music_recognition_service/.env.example backend/services/music_recognition_service/.env
docker compose up --build -d
```

Set `JWT_SECRET` to the Auth Service secret and set
`INTERNAL_API_KEY` to the same value in the project and recognition services.

## API

- `POST /api/v1/recognition`
- `POST /api/v1/recognition/internal` (internal service key)
- `GET /api/v1/recognition/{recognition_id}`
- `GET /api/v1/recognition/{recognition_id}/result`
- `GET /api/v1/recognition/{recognition_id}/download`
- `POST /api/v1/recognition/{recognition_id}/retry`
- `DELETE /api/v1/recognition/{recognition_id}`

Create request example:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"project_id":"'$PROJECT_ID'","file_id":"'$FILE_ID'"}' \
  http://localhost:8003/api/v1/recognition
```

## Environment

| Variable | Purpose |
|---|---|
| `RECOGNITION_DATABASE_URL` | Recognition PostgreSQL URL |
| `JWT_SECRET` | Shared Auth Service HS256 secret |
| `JWT_ALG` | JWT algorithm |
| `INTERNAL_API_KEY` | Shared service-to-service key |
| `MUSIC_PROJECT_SERVICE_URL` | Internal project-service base URL |
| `CELERY_BROKER_URL` | Redis broker URL |
| `CELERY_RESULT_BACKEND` | Redis result URL |
| `RESULT_STORAGE_DIR` | Persistent private MusicXML volume |
| `AUDIVERIS_BIN` | Audiveris executable name or path |
| `OMR_TIMEOUT_SECONDS` | Per-page recognition timeout |
| `MAX_INPUT_SIZE_BYTES` | Maximum original file size |
| `MAX_PDF_PAGE_COUNT` | Maximum PDF page count |

## Known limitations

- Recognition accuracy depends strongly on scan quality and printed notation
  complexity.
- Audiveris primarily targets printed music; handwritten recognition is not
  guaranteed.
- PDFs above the configured page count are rejected rather than silently truncated.
- Diagnostics report notation counts and validation results, not note-level confidence
  or source-image coordinates.
- No public storage paths are returned by APIs.
