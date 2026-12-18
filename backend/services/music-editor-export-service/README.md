# Music Editor & Export Service

The Music Editor & Export Service provides the final editing and export stage
of NoteFlow. It imports completed recognition results, edits canonical
MusicXML with music21, stores immutable score versions, and generates real
MusicXML, MIDI, and PDF files.

## Architecture

- FastAPI provides the user-facing REST API.
- PostgreSQL stores score, version, and export metadata.
- MusicXML is stored directly in PostgreSQL for simple transactional version
  history. Generated files are stored in a persistent Docker volume.
- The service calls the Music Recognition Service API; it never accesses the
  recognition database directly.
- JWT access tokens use the same `JWT_SECRET` and `JWT_ALG` as Auth Service.
- Edits operate on a server-side draft and use a `draft_revision` optimistic
  concurrency token. Saving creates an immutable numbered version.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/v1/scores/import` | Import a completed recognition result |
| GET | `/api/v1/scores` | List the authenticated user's scores |
| GET | `/api/v1/scores/{score_id}` | Get score metadata |
| GET | `/api/v1/scores/{score_id}/content` | Get draft MusicXML and revision |
| GET | `/api/v1/scores/{score_id}/notation` | Get structured editable notation JSON |
| DELETE | `/api/v1/scores/{score_id}` | Delete a score |
| PATCH | `/api/v1/scores/{score_id}/notes/{note_id}` | Edit a note |
| POST | `/api/v1/scores/{score_id}/notes` | Add a note |
| DELETE | `/api/v1/scores/{score_id}/notes/{note_id}` | Delete a note |
| PATCH | `/api/v1/scores/{score_id}/rests/{rest_id}` | Edit a rest |
| POST | `/api/v1/scores/{score_id}/rests` | Add a rest |
| DELETE | `/api/v1/scores/{score_id}/rests/{rest_id}` | Delete a rest |
| POST | `/api/v1/scores/{score_id}/versions` | Save an immutable version |
| GET | `/api/v1/scores/{score_id}/versions` | List versions |
| GET | `/api/v1/scores/{score_id}/versions/{version_id}` | Get version metadata |
| POST | `/api/v1/scores/{score_id}/versions/{version_id}/restore` | Restore a version into the draft |
| POST | `/api/v1/scores/{score_id}/exports` | Create an export |
| GET | `/api/v1/exports/{export_id}` | Get export status |
| GET | `/api/v1/exports/{export_id}/download` | Download an export |

All user-facing endpoints require `Authorization: Bearer <access-token>`.

Import example:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"recognition_id":"<recognition-task-uuid>"}' \
  http://localhost:8004/api/v1/scores/import
```

Edit example:

```bash
curl -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"expected_revision":1,"pitch":"D4","quarter_length":2}' \
  http://localhost:8004/api/v1/scores/<score-id>/notes/<note-id>
```

If `expected_revision` does not match the current draft, the API returns HTTP
409. The client must reload the score content and retry.

## Environment

| Variable | Purpose |
|---|---|
| `EDITOR_DATABASE_URL` | Editor PostgreSQL async SQLAlchemy URL |
| `JWT_SECRET` | Shared Auth Service HS256 secret |
| `JWT_ALG` | JWT algorithm |
| `MUSIC_RECOGNITION_SERVICE_URL` | Recognition Service base URL |
| `INTERNAL_API_KEY` | Optional shared internal key metadata |
| `RECOGNITION_REQUEST_TIMEOUT_SECONDS` | Recognition HTTP timeout |
| `STORAGE_DIR` | Persistent service storage root |
| `EXPORT_STORAGE_DIR` | Persistent generated export directory |
| `MUSESCORE_BIN` | MuseScore executable name or path |
| `MAX_MUSICXML_BYTES` | Maximum accepted MusicXML document size |

## Docker

```bash
cp backend/services/music-editor-export-service/.env.example \
   backend/services/music-editor-export-service/.env
docker compose up --build -d
```

The Docker Compose stack creates `music_editor_db`, exposes the service on port
8004, mounts `music_editor_data`, and runs Alembic before Uvicorn. MuseScore is
installed in the service image for PDF generation.

## Database migrations

The image also runs `alembic upgrade head` before starting Uvicorn, using
`EDITOR_DATABASE_URL` for both migrations and application queries. It listens
on `PORT` when set, or 8000 otherwise. On Railway, build this Dockerfile and
remove any custom start command that bypasses it; if a start command is needed,
it must run `alembic upgrade head` successfully before starting Uvicorn.
Set `EDITOR_DATABASE_URL` to the intended editor database using an async
SQLAlchemy PostgreSQL URL (`postgresql+asyncpg://...`). Do not use the Docker
Compose hostname `music_editor_db` outside that network.

```bash
cd backend/services/music-editor-export-service
alembic upgrade head
python -m app.db.check_score_schema
```

The check compares the `scores` columns, types, nullability and server defaults
with the SQLAlchemy model and exits with an error on differences. It uses the
same database URL as the service and does not change the schema or data.
On Railway run it in the editor service environment. If the check fails, verify
the deployment revision, database URL and `alembic current` before migrating;
do not use `alembic stamp` to bypass missing migrations.

## Exports

- `musicxml`: validates and returns canonical, re-parsable MusicXML.
- `midi`: generates a real MIDI file with music21.
- `pdf`: invokes MuseScore, verifies the `%PDF-` header, and stores the result.

If MuseScore is unavailable, PDF export returns a clear export failure. MIDI
and MusicXML do not depend on MuseScore.

## Tests

```bash
cd backend/services/music-editor-export-service
uv run pytest
```
