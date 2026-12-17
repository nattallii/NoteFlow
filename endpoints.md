# NoteFlow API and Frontend Integration

This document describes the FastAPI endpoints and workflows implemented in the
repository at the time of writing. It is based on the service routers, Pydantic
schemas, authentication dependencies, service clients, database models, and
Docker Compose configuration. Where the requested frontend journey is not
implemented, it is marked as missing instead of being treated as an API.

## 1. Project overview

NoteFlow consists of four independently deployed FastAPI services and a React
frontend. The APIs use JSON for metadata and XML or binary bodies for downloads.
All route paths below are direct paths when calling the published local ports;
for example, Auth Service is called at `http://localhost:8001/api/v1/auth/login`.
The `root_path` values configured in Auth and Music Project are not additional
path segments to add when calling those ports directly.

| Service | Responsibility and owned data | Local API |
|---|---|---|
| Auth Service | User accounts, password hashes, access and refresh JWT creation | `http://localhost:8001` |
| Music Project Service | User-owned projects, uploaded-file metadata, project-level recognition request records | `http://localhost:8002` |
| Music Recognition Service | Recognition tasks, attempts, results and generated MusicXML | `http://localhost:8003` |
| Music Editor & Export Service | Imported scores, MusicXML drafts, score versions and export jobs | `http://localhost:8004` |

These are local Docker Compose URLs. From a container, use service DNS names
(`auth_service`, `music_project_service`, `music_recognition_service`,
`music_editor_export_service`) and container port `8000`; from a browser on the
host, use the mapped ports above.

## 2. Microservices architecture

The architecture diagram is in Section 11.

The four relational databases are separate. A `user_id` is an integer from Auth
Service and is copied into the other services; a project, file, recognition
task, recognition result, score, version, or export uses its own UUID unless
otherwise noted. There are no cross-database foreign keys for these shared IDs.

Compose publishes API ports 8001–8004 and the SeaweedFS S3 gateway on 8333.
PostgreSQL and Redis are container-network-only in the supplied Compose file.
SeaweedFS stores original uploads in the `sheet-music` bucket. The
Recognition Service stores result MusicXML under `/data/results`; the Editor
Service stores exports under `/data/editor/exports`. Do not expose or construct
these storage paths in the browser: use the authenticated download endpoints.

### Service environment configuration

Environment values are loaded from service `.env` files; the Compose file
references those files. Do not copy secret values into a frontend bundle.

| Service | Settings read by the application |
|---|---|
| Auth | `DATABASE_URL`, `JWT_SECRET`, `JWT_ALG`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAY`, `INTERNAL_API_KEY` |
| Music Project | `PROJECT_DATABASE_URL`, `JWT_SECRET`, `JWT_ALG`, `SEAWEEDFS_ENDPOINT`, `SEAWEEDFS_ACCESS_KEY`, `SEAWEEDFS_SECRET_KEY`, `SEAWEEDFS_BUCKET`, `SEAWEEDFS_SECURE`, `MAX_UPLOAD_SIZE_BYTES`, `MAX_PDF_PAGE_COUNT`, `RECOGNITION_SERVICE_URL`, `INTERNAL_API_KEY` |
| Recognition | `RECOGNITION_DATABASE_URL`, `JWT_SECRET`, `JWT_ALG`, `INTERNAL_API_KEY`, `MUSIC_PROJECT_SERVICE_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`, `RESULT_STORAGE_DIR`, `TEMP_STORAGE_DIR`, `AUDIVERIS_BIN`, `OMR_TIMEOUT_SECONDS`, `MAX_INPUT_SIZE_BYTES`, `MAX_PDF_PAGE_COUNT` |
| Editor & Export | `EDITOR_DATABASE_URL`, `JWT_SECRET`, `JWT_ALG`, `MUSIC_RECOGNITION_SERVICE_URL`, `INTERNAL_API_KEY`, `RECOGNITION_REQUEST_TIMEOUT_SECONDS`, `STORAGE_DIR`, `EXPORT_STORAGE_DIR`, `MUSESCORE_BIN` |

Auth, Music Project, Recognition, and Editor validate user access tokens using
the shared `JWT_SECRET` and `JWT_ALG`; the secrets and algorithm therefore need
to agree across services. Internal calls use `INTERNAL_API_KEY` as described
below. Compose references an Editor `.env` file; configure it with the Editor
settings before starting that container.

## 3. Local service URLs and ports

| Service | Base URL | OpenAPI / Swagger |
|---|---|---|
| Auth | `http://localhost:8001` | `http://localhost:8001/docs` |
| Music Project | `http://localhost:8002` | `http://localhost:8002/docs` |
| Recognition | `http://localhost:8003` | `http://localhost:8003/docs` |
| Editor & Export | `http://localhost:8004` | `http://localhost:8004/docs` |
| SeaweedFS S3 API | `http://localhost:8333` | Not a NoteFlow API |

### Health and readiness routes

These endpoints do not require authentication. Only the routes listed here
exist; Recognition and Editor do not currently expose `/health/ready`.

| Service | Method and path | Example body | Success |
|---|---|---|---|
| Auth | `GET /health` | `none` | `200 {"status":"ok"}` |
| Auth | `GET /health/live` | `none` | `200 {"status":"ok"}` |
| Auth | `GET /health/ready` | `none` | `200 {"status":"ready"}` |
| Music Project | `GET /health` | `none` | `200 {"status":"ok"}` |
| Music Project | `GET /health/live` | `none` | `200 {"status":"ok"}` |
| Music Project | `GET /health/ready` | `none` | `200 {"status":"ready"}` |
| Recognition | `GET /health` | `none` | `200 {"status":"ok"}` |
| Recognition | `GET /health/live` | `none` | `200 {"status":"ok"}` |
| Editor & Export | `GET /health` | `none` | `200 {"status":"ok"}` |
| Editor & Export | `GET /health/live` | `none` | `200 {"status":"ok"}` |

Example: `curl http://localhost:8002/health/ready` returns
`{"status":"ready"}`. These handlers return fixed status values; they do not
prove that database, storage, Redis, or downstream dependencies are healthy.
All listed health routes are `GET`, require no headers or body, accept no path
or query parameters, and are intended for container/orchestrator probes rather
than application data flow. A successful response is `200`; an unavailable
process/network can still produce a connection failure or server error.

## 4. Authentication

### User-facing JWTs

`POST /api/v1/auth/register` and `POST /api/v1/auth/login` return:

```json
{
  "access_token": "<JWT>",
  "refresh_token": "<JWT>",
  "token_type": "bearer"
}
```

The access token has `type: "access"` and an integer user ID encoded as string
in `sub`. Its configured lifetime defaults to 30 minutes. The refresh token
has `type: "refresh"` and defaults to 7 days. All protected public APIs require
the access token:

```http
Authorization: Bearer <access_token>
```

The protected services verify the JWT signature and token type locally; they
do not call Auth for each request. Do not send the refresh token to protected
API routes.

**Refresh is not implemented.** There is no refresh, logout, token-revocation,
or user-profile endpoint. A refresh token is issued but no API accepts it to
exchange for a new access token. The frontend must handle access-token expiry
as a sign-in-required condition until a refresh route is implemented.

### Internal service authentication

Internal APIs use `X-Internal-Api-Key: <shared-secret>`. This key is for
service-to-service requests only and must never be embedded in the frontend.
The Project-to-Recognition dispatch, Recognition-to-Project file metadata and
download calls, Editor-to-Recognition import calls, and Auth internal user
lookup use this key. Some internal-to-public Recognition calls also carry a
user's `Authorization: Bearer ...` token.

### Shared error format

Handled HTTP errors generally return `{"detail":"..."}`. FastAPI request
validation errors return status `422` and a `detail` array with validation
locations/messages. File download routes return binary responses rather than
JSON. `401` means missing/invalid credentials; authorization to an object
owned by another user generally returns `403` or a concealed `404`, depending
on the service implementation.

## 5. Complete endpoint reference

Paths are relative to each service base URL. Protected routes use `Authorization: Bearer <access_token>`; internal routes use the listed API key. JSON uses `application/json`. UUIDs and datetimes are strings. Example IDs are illustrative. Each route heading gives the method/path; request bodies are shown explicitly below.

### 5.1 Auth Service

Auth request schemas: registration has `username: string` (1–255 characters,
trimmed), `email: EmailStr`, and `password: string` (at least 8 characters,
uppercase, lowercase, digit, special character, and no whitespace). Login has
`email: EmailStr` and `password: string`. Successful auth responses contain
only the three `Token` fields shown above, not a user object.

#### `POST /api/v1/auth/register`

- **Purpose / frontend:** create an account and sign the user in immediately.
- **Auth / parameters:** public; no path or query parameters.
- **Headers / body:** JSON body `{"username":"<string>","email":"<email>","password":"<strong password>"}`.
- **Example request body:** `{"username":"alex","email":"alex@example.com","password":"Melody!42"}`.
- **Success:** `200`, `Token`.

- **Example response:** `{"access_token":"<JWT>","refresh_token":"<JWT>","token_type":"bearer"}`.
- **Errors:** `409` email or normalized username already used; `422` invalid email, field limits, or password policy.

#### `POST /api/v1/auth/login`

- **Purpose / frontend:** sign in with email and password.
- **Auth / parameters:** public; no path or query parameters.
- **Headers / body:** JSON body `{"email":"<email>","password":"<string>"}`.
- **Example request body:** `{"email":"alex@example.com","password":"Melody!42"}`.
- **Success:** `200`, `Token`.
- **Example response:** `{"access_token":"<JWT>","refresh_token":"<JWT>","token_type":"bearer"}`.
- **Errors:** `401 {"detail":"Invalid email or password"}`; `422` invalid request shape or email.

#### `POST /api/v1/auth/refresh`

- **Purpose / frontend:** exchange a valid refresh JWT for a new access JWT and refresh JWT.
- **Auth / parameters:** public; no path or query parameters.
- **Headers / body:** JSON body `{"refresh_token":"<refresh JWT>"}`.
- **Success:** `200`, `Token`.
- **Example response:** `{"access_token":"<JWT>","refresh_token":"<JWT>","token_type":"bearer"}`.
- **Errors:** `401` missing, expired, invalid, or access-token-as-refresh-token; `422` missing request field.

#### `GET /api/v1/internal/users/{user_id}`

- **Purpose / frontend:** internal lookup of a user by integer Auth user ID; no current frontend workflow requires it.
- **Auth / parameters:** `X-Internal-Api-Key` required; `user_id: integer` path parameter.
- **Example request body:** none.
- **Success:** `200`, `{"id":7,"email":"alex@example.com"}` (`InternalUserOut`).
- **Errors:** `401` invalid/missing key; `404 {"detail":"User not found"}`; `503` internal lookup not configured; `422` invalid integer path.

#### `GET /api/v1/internal/users/by-email/{email}`

- **Purpose / frontend:** internal lookup by email; no current frontend workflow requires it.
- **Auth / parameters:** `X-Internal-Api-Key` required; `email: EmailStr` path parameter.
- **Example request body:** none.
- **Success:** `200`, `{"id":7,"email":"alex@example.com"}`.
- **Errors:** `401` invalid/missing key; `404` user not found; `503` internal lookup not configured; `422` invalid email path.

### 5.2 Music Project Service

Project schema: `{id: UUID, title: string, description: string|null, created_at:
datetime, updated_at: datetime}`. Project create requires `title` (1–255
characters) and optional `description` (up to 10,000 characters); update
accepts either field optionally. File metadata schema:
`{id: UUID, project_id: UUID|null, original_filename: string,
storage_filename: string, mime_type: string, file_extension: string,
file_size: integer, page_count: integer|null, uploaded_at: datetime}`.
Project recognition request schema:
`{id: UUID, file_id: UUID, status: "uploaded"|"pending"|"processing"|
"completed"|"failed", recognition_service_task_id: string|null,
error_message: string|null, created_at: datetime, updated_at: datetime}`.

#### `POST /api/v1/projects`

- **Purpose / frontend:** create a user-owned project before uploading files.
- **Auth / parameters:** access JWT; no path/query parameters.
- **Headers / body:** JSON `{"title":"<string>","description":"<string|null>"}`; `description` may be omitted.
- **Example request body:** `{"title":"Sonata study","description":"Piano score"}`.
- **Success:** `201`, `ProjectOut`.
- **Example response:** `{"id":"7e49ef48-963a-4a53-b51a-5391e18e792d","title":"Sonata study","description":"Piano score","created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401` invalid/missing access JWT; `422` invalid body.

#### `GET /api/v1/projects`

- **Purpose / frontend:** list the current user's projects.
- **Auth / parameters:** access JWT; query `skip: integer` default `0` (minimum `0`), `limit: integer` default `50` (1–200), optional `search: string`.
- **Example request body:** none.
- **Success:** `200`, array of `ProjectOut` (empty array if none).
- **Example response:** `[{"id":"7e49ef48-963a-4a53-b51a-5391e18e792d","title":"Sonata study","description":"Piano score","created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}]`.
- **Errors:** `401` invalid/missing JWT; `422` invalid pagination values. Search semantics are implemented by the service; no total-count field is returned.

#### `GET /api/v1/projects/{project_id}`

- **Purpose / frontend:** load one owned project.
- **Auth / parameters:** access JWT; `project_id: UUID` path parameter.
- **Example request body:** none.
- **Success:** `200`, `ProjectOut`.
- **Example response:** `{"id":"7e49ef48-963a-4a53-b51a-5391e18e792d","title":"Sonata study","description":"Piano score","created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401` invalid/missing JWT; `404` project not found or not owned; `422` malformed UUID.

#### `PATCH /api/v1/projects/{project_id}`

- **Purpose / frontend:** update project title and/or description.
- **Auth / parameters:** access JWT; `project_id: UUID`.
- **Headers / body:** JSON with optional `title: string|null` (if supplied, 1–255 characters) and `description: string|null` (up to 10,000 characters).
- **Example request body:** `{"title":"Revised sonata"}`.
- **Success:** `200`, `ProjectOut`.
- **Example response:** same `ProjectOut` shape with the revised title and updated timestamp.
- **Errors:** `401`; `404` not found/not owned; `422` invalid UUID or supplied fields.

#### `DELETE /api/v1/projects/{project_id}`

- **Purpose / frontend:** delete a project and attempt to remove its uploaded objects.
- **Auth / parameters:** access JWT; `project_id: UUID`.
- **Example request body:** none.
- **Success:** `204 No Content` (empty body).
- **Example response:** no response body.
- **Errors:** `401`; `404` not found/not owned; `422` malformed UUID; storage failures may produce `503`.

#### `POST /api/v1/projects/{project_id}/files`

- **Purpose / frontend:** upload a sheet-music image or PDF to an owned project.
- **Auth / parameters:** access JWT; `project_id: UUID`.
- **Headers / body:** `multipart/form-data` with required file field **`upload`**. Supported extensions are `.jpg`, `.jpeg`, `.png`, `.pdf`; file signatures and contents are validated. Default project size limit is 20 MiB and PDF limit is 100 pages. The browser must set the multipart boundary; do not hardcode a bare multipart `Content-Type`.
- **Example request body:** multipart field `upload`: `score.pdf` (file bytes).
- **Success:** `201`, `UploadedFileOut`.
- **Example response:** `{"id":"25cab133-2588-4423-9e80-fd9c73668791","project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","original_filename":"score.pdf","storage_filename":"a9c8f73a22cc4d98aaf01f826416b987.pdf","mime_type":"application/pdf","file_extension":".pdf","file_size":184220,"page_count":3,"uploaded_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401`; `404` project missing/not owned; `400` empty/corrupt image or invalid/empty-page PDF; `413` too large or excessive PDF pages; `415` unsupported extension or mismatched file signature; `422` invalid project UUID; `503` object-storage failure.

#### `POST /api/v1/files`

- **Purpose / frontend:** upload an account-owned sheet-music file without creating a project.
- **Auth / body:** access JWT or access cookie; multipart file field `upload`. The same formats and validation limits as the project upload apply.
- **Success:** `201`, `UploadedFileOut` with `project_id: null`.
- **Errors:** `401`, `400`, `413`, `415`, or `503` as for project uploads.

#### `GET /api/v1/projects/{project_id}/files`

- **Purpose / frontend:** list uploaded files belonging to a project.
- **Auth / parameters:** access JWT; `project_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, array of `UploadedFileOut`.
- **Example response:** `[{"id":"25cab133-2588-4423-9e80-fd9c73668791","project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","original_filename":"score.pdf","storage_filename":"a9c8f73a22cc4d98aaf01f826416b987.pdf","mime_type":"application/pdf","file_extension":".pdf","file_size":184220,"page_count":3,"uploaded_at":"2026-01-02T03:04:05Z"}]`.
- **Errors:** `401`; `404` project missing/not owned; `422` malformed UUID.

#### `GET /api/v1/files/{file_id}`

- **Purpose / frontend:** fetch metadata for an owned upload.
- **Auth / parameters:** access JWT; `file_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `UploadedFileOut`.
- **Example response:** same `UploadedFileOut` shape as the upload response.
- **Errors:** `401`; `404` file missing/not owned; `422` malformed UUID.

#### `GET /api/v1/files/{file_id}/download`

- **Purpose / frontend:** download the original upload for preview or user retrieval.
- **Auth / parameters:** access JWT; `file_id: UUID`.
- **Example request body:** none.
- **Success:** `200` binary body; `Content-Type` is the stored MIME type and `Content-Disposition` is an attachment using the original filename.
- **Example response:** raw PDF or image bytes, not JSON.
- **Errors:** `401`; `404` file missing/not owned; `422` malformed UUID; `503` object storage unavailable.

#### `DELETE /api/v1/files/{file_id}`

- **Purpose / frontend:** delete an owned upload and its stored object.
- **Auth / parameters:** access JWT; `file_id: UUID`.
- **Example request body:** none.
- **Success:** `204 No Content`.
- **Example response:** no response body.
- **Errors:** `401`; `404` file missing/not owned; `422` malformed UUID; `503` object storage unavailable.

#### `GET /api/v1/internal/files/{file_id}`

- **Purpose / frontend:** internal metadata lookup used by Recognition; not a browser endpoint.
- **Auth / parameters:** `X-Internal-Api-Key`; required `user_id: integer`; `project_id: UUID` must be supplied for project files and omitted for standalone files; `file_id: UUID` path parameter.
- **Example request body:** none.
- **Success:** `200` JSON with `id`, `project_id`, `original_filename`, `storage_filename`, `storage_path`, `mime_type`, `file_extension`, `file_size`, and `page_count`.
- **Example response:** `{"id":"25cab133-2588-4423-9e80-fd9c73668791","project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","original_filename":"score.pdf","storage_filename":"a9c8f73a22cc4d98aaf01f826416b987.pdf","storage_path":"projects/39cfbaf1421144ce9d22ea58c0424a0f/a9c8f73a22cc4d98aaf01f826416b987.pdf","mime_type":"application/pdf","file_extension":".pdf","file_size":184220,"page_count":3}`.
- **Errors:** `401` invalid/missing key; `404` file/project/user ownership combination not found; `503` internal API not configured; `422` invalid path/query UUID or integer.

#### `GET /api/v1/internal/files/{file_id}/download`

- **Purpose / frontend:** internal original-file download used by Recognition worker; never call from browser.
- **Auth / parameters:** `X-Internal-Api-Key`; required `user_id: integer`; `project_id: UUID` must be supplied for project files and omitted for standalone files; `file_id: UUID`.
- **Example request body:** none.
- **Success:** `200` binary file; stored MIME type and original filename in `Content-Disposition`.
- **Example response:** raw uploaded PDF/image bytes.
- **Errors:** `401`; `404`; `503` storage unavailable; `422` invalid query/path values.

#### `POST /api/v1/files/{file_id}/recognition`

- **Purpose / frontend:** create a project-side recognition request for a project file and dispatch an internal Recognition task. Standalone files use the Recognition Service endpoint directly.
- **Auth / parameters:** access JWT; `file_id: UUID`.
- **Example request body:** none.
- **Success:** `201`, project `RecognitionRequestOut`.
- **Example response:** `{"id":"49f3ce00-a35e-45c5-918e-d68d9f072557","file_id":"25cab133-2588-4423-9e80-fd9c73668791","status":"pending","recognition_service_task_id":"0e4b7991-4787-48f0-ac78-6be55e820071","error_message":null,"created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401`; `404` file missing/not owned; `409` active request already exists; `422` malformed UUID; `503` Recognition dispatch is unavailable or not configured. A successful response includes the downstream Recognition task ID.

#### `GET /api/v1/recognition/{request_id}`

- **Purpose / frontend:** read the project-side request and synchronize its status with the linked Recognition task.
- **Auth / parameters:** access JWT; `request_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, project `RecognitionRequestOut`.
- **Example response:** same shape as the create response.
- **Errors:** `401`; `404` request missing/not owned; `422` malformed UUID; `502`/`503` if downstream status retrieval fails. Use `recognition_service_task_id` (not the project request ID) for result retrieval and score import.

### 5.3 Music Recognition Service

Recognition task schema:
`{id: UUID, project_id: UUID|null, file_id: UUID, status:
"pending"|"processing"|"completed"|"failed", error_message: string|null,
processing_started_at: datetime|null, processing_completed_at: datetime|null,
processing_duration: number|null, created_at: datetime, updated_at: datetime}`.
Result metadata schema:
`{id: UUID, recognition_task_id: UUID, original_filename: string,
result_filename: string, file_size: integer, page_count: integer,
engine_name: string, engine_version: string, diagnostics: {part_count: integer,
measure_count: integer, note_count: integer, chord_count: integer,
rest_count: integer, voice_count: integer, staff_count: integer,
empty_measure_count: integer, invalid_pitch_count: integer,
invalid_duration_count: integer, page_count: integer}, created_at: datetime}`.

#### `POST /api/v1/recognition`

- **Purpose / frontend:** create and enqueue a task directly. Use the Project Service endpoint in a full project workflow if you also need its project-side request record.
- **Auth / parameters:** access JWT; no path/query parameters.
- **Headers / body:** JSON `{"file_id":"<UUID>"}` for standalone uploads; include `project_id` for project files.
- **Example request body:** `{"project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","file_id":"25cab133-2588-4423-9e80-fd9c73668791"}`.
- **Success:** `201`, `RecognitionTaskOut`; Celery task is enqueued.
- **Example response:** `{"id":"0e4b7991-4787-48f0-ac78-6be55e820071","project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","file_id":"25cab133-2588-4423-9e80-fd9c73668791","status":"pending","error_message":null,"processing_started_at":null,"processing_completed_at":null,"processing_duration":null,"created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401`; `403` project/file ownership lookup failed; `409` active task already exists; `422` invalid request; downstream Project Service or broker problems may also prevent task creation/enqueue.

#### `POST /api/v1/recognition/internal`

- **Purpose / frontend:** internal Project-to-Recognition task creation; do not call from a browser.
- **Auth / parameters:** `X-Internal-Api-Key`; no path/query parameters.
- **Headers / body:** JSON `{"project_id":"<UUID>","file_id":"<UUID>","user_id":7}`.
- **Example request body:** `{"project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","file_id":"25cab133-2588-4423-9e80-fd9c73668791","user_id":7}`.
- **Success:** `201`, `RecognitionTaskOut`; enqueues recognition.
- **Example response:** same task shape as `POST /api/v1/recognition`.
- **Errors:** `401` invalid/missing key; `503` internal key not configured; `403` file/project ownership rejected; `409` active task exists; `422` invalid body.

#### `GET /api/v1/recognition/{recognition_id}`

- **Purpose / frontend:** poll task state and show progress or failure.
- **Auth / parameters:** access JWT; `recognition_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `RecognitionTaskOut`.
- **Example response:** same task response shape; `status` changes from `pending` to `processing`, then `completed` or `failed`.
- **Errors:** `401`; `404` task missing/not owned; `422` malformed UUID.

#### `GET /api/v1/recognition/{recognition_id}/result`

- **Purpose / frontend:** retrieve metadata after recognition is complete; it does not contain MusicXML itself.
- **Auth / parameters:** access JWT; `recognition_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `{"task_status":"completed","result":RecognitionResultOut}`.
- **Example response:** `{"task_status":"completed","result":{"id":"b4cb33bc-bdd1-4f4a-a9da-d30f9d1c918a","recognition_task_id":"0e4b7991-4787-48f0-ac78-6be55e820071","original_filename":"score.pdf","result_filename":"score-a9c8.musicxml","file_size":9210,"page_count":3,"engine_name":"Audiveris","engine_version":"<installed-version>","diagnostics":{"part_count":1,"measure_count":12,"note_count":48,"chord_count":0,"rest_count":12,"voice_count":1,"staff_count":1,"empty_measure_count":0,"invalid_pitch_count":0,"invalid_duration_count":0,"page_count":3},"created_at":"2026-01-02T03:04:05Z"}}`.
- **Errors:** `202 {"detail":"Recognition is not complete"}` for pending/processing; `422` failed task; `404` task or completed result missing; `401`; `422` malformed UUID.

#### `GET /api/v1/recognition/{recognition_id}/download`

- **Purpose / frontend:** download completed generated MusicXML.
- **Auth / parameters:** access JWT; `recognition_id: UUID`.
- **Example request body:** none.
- **Success:** `200` MusicXML bytes, MIME type `application/vnd.recordare.musicxml+xml`, attachment filename supplied by the service.
- **Example response:** raw XML, e.g. `<?xml version="1.0" encoding="UTF-8"?><score-partwise ...>...</score-partwise>`.
- **Errors:** `401`; `409` result not ready; `404` task/result/file missing; `422` malformed UUID.

#### `POST /api/v1/recognition/{recognition_id}/retry`

- **Purpose / frontend:** retry a failed recognition task and enqueue it again.
- **Auth / parameters:** access JWT; `recognition_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, updated `RecognitionTaskOut` with status reset to `pending`.
- **Example response:** task shape with `"status":"pending"`, cleared `error_message`, and timing fields as returned by the model.
- **Errors:** `401`; `404` task/original file missing; `403` original file ownership check rejected; `409` only failed tasks can be retried; `422` malformed UUID.

#### `DELETE /api/v1/recognition/{recognition_id}`

- **Purpose / frontend:** delete an owned task and associated result record/file.
- **Auth / parameters:** access JWT; `recognition_id: UUID`.
- **Example request body:** none.
- **Success:** `204 No Content`.
- **Example response:** no response body.
- **Errors:** `401`; `404` task missing/not owned; `422` malformed UUID.

### 5.4 Music Editor & Export Service

Score response schema:
`{id: UUID, user_id: integer, project_id: UUID|null,
recognition_result_id: UUID, title: string, current_version_id: UUID|null,
draft_revision: integer, created_at: datetime, updated_at: datetime}`.
Score content response is `{score_id: UUID, revision: integer, musicxml:
string, element_id?: string|null}`; note/rest creation also returns the new
element ID. Version response is `{id: UUID, score_id: UUID, version_number:
integer, description: string|null, created_at: datetime}`. Export response is
`{id: UUID, score_id: UUID, version_id: UUID, format: string, status:
"pending"|"processing"|"completed"|"failed", error_message: string|null,
created_at: datetime, completed_at: datetime|null}`.

Score, version, and export routes accept an authenticated user access JWT or a
guest-session JWT/cookie and enforce ownership against that principal.
Account/project routes remain access-token-only. Score mutations use
optimistic concurrency: send the current `expected_revision`; successful
draft mutations increment it. A mismatch returns `409`.

#### `POST /api/v1/scores/import`

- **Purpose / frontend:** import a completed Recognition task into the Editor; the Editor itself fetches its task, metadata and MusicXML from Recognition.
- **Auth / parameters:** user access JWT or guest session; the `Authorization` header is also explicitly read and forwarded; no path/query parameters.
- **Headers / body:** `Authorization: Bearer <session_token>` and JSON `{"recognition_id":"<Recognition task UUID>"}`. This is the task ID, not the result ID or project-side request ID.
- **Example request body:** `{"recognition_id":"0e4b7991-4787-48f0-ac78-6be55e820071"}`.
- **Success:** `201`, `ScoreResponse`; creates initial version 1 and draft revision 1.
- **Example response:** `{"id":"a12650b3-2cd1-4836-b8b5-1a2209580440","user_id":7,"project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","recognition_result_id":"b4cb33bc-bdd1-4f4a-a9da-d30f9d1c918a","title":"Recognized score 0e4b7991-4787-48f0-ac78-6be55e820071","current_version_id":"675b32f3-fc68-4f1d-9e55-b5e82ecf51d3","draft_revision":1,"created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401` invalid/missing auth; `404` recognition task/result missing; `409` recognition is not completed; `422` malformed/invalid MusicXML; `502` Recognition request failed/unavailable; `422` invalid request body.

#### `GET /api/v1/scores`

- **Purpose / frontend:** list scores owned by the current user or guest session.
- **Auth / parameters:** user access JWT or guest session; no path/query parameters.
- **Example request body:** none.
- **Success:** `200`, array of `ScoreResponse`.
- **Example response:** `[{"id":"a12650b3-2cd1-4836-b8b5-1a2209580440","user_id":7,"project_id":"7e49ef48-963a-4a53-b51a-5391e18e792d","recognition_result_id":"b4cb33bc-bdd1-4f4a-a9da-d30f9d1c918a","title":"Recognized score ...","current_version_id":"675b32f3-fc68-4f1d-9e55-b5e82ecf51d3","draft_revision":1,"created_at":"2026-01-02T03:04:05Z","updated_at":"2026-01-02T03:04:05Z"}]`.
- **Errors:** `401` invalid/missing JWT.

#### `GET /api/v1/scores/{score_id}`

- **Purpose / frontend:** read an owned score's metadata.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `ScoreResponse`.
- **Example response:** same `ScoreResponse` shape as the import response.
- **Errors:** `401`; `403` score belongs to another user; `404` missing; `422` malformed UUID.

#### `GET /api/v1/scores/{score_id}/content`

- **Purpose / frontend:** retrieve the current MusicXML draft and revision for source-preserving workflows and consistency checks.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `ScoreContentResponse`.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":1,"musicxml":"<?xml version=\"1.0\"?><score-partwise>...</score-partwise>"}`.
- **Errors:** `401`; `403`; `404`; `422` malformed UUID.

#### `GET /api/v1/scores/{score_id}/notation`

- **Purpose / frontend:** retrieve the current score as structured editable notation JSON.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `NotationResponse` containing score metadata, parts, instruments, measures, key/time signatures, clefs, stable note/rest/chord element IDs, per-pitch accidentals, and measure-relative rhythmic offsets.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","title":"My composition","composer":"Composer","tempo":120.0,"key_signature":"G","time_signature":"4/4","revision":1,"parts":[{"id":"P1","name":"Piano","instrument":"Piano","staves":[],"measures":[{"number":1,"clef":"G","key_signature":"G","time_signature":"4/4","elements":[{"id":"P1-m1-note-1","kind":"note","pitch":"C","octave":4,"accidental":null,"pitch_accidentals":[null],"duration":1.0,"type":"quarter","dotted":false,"offset":0.0,"measure_number":1,"part_id":"P1","voice_id":null}]}]}]}`.
- **Errors:** `401`; `403`; `404`; `422` malformed UUID or invalid draft MusicXML.

#### `DELETE /api/v1/scores/{score_id}`

- **Purpose / frontend:** delete a score owned by the current user or guest session and its versions.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Example request body:** none.
- **Success:** `204 No Content`.
- **Example response:** no response body.
- **Errors:** `401`; `403`; `404`; `422` malformed UUID.

#### `PATCH /api/v1/scores/{score_id}/notes/{note_id}`

- **Purpose / frontend:** update an existing note's pitch, octave, accidental, and/or duration.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`; `note_id: string` stable MusicXML element ID.
- **Headers / body:** JSON requires `expected_revision: integer >= 1`; optional nullable `pitch: string`, `octave: integer 0–9`, `accidental: "sharp"|"flat"|"natural"|"double-sharp"|"double-flat"`, `quarter_length: number > 0`.
- **Example request body:** `{"expected_revision":1,"pitch":"F#4","octave":4,"accidental":"sharp","quarter_length":1}`.
- **Success:** `200`, updated `ScoreContentResponse` with incremented revision and MusicXML.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":2,"musicxml":"<?xml ...?><score-partwise>...</score-partwise>"}`.
- **Errors:** `401`; `403`; `404` score or element not found; `409` revision conflict; `422` target is not a note, invalid pitch/fields, or malformed score ID.

#### `POST /api/v1/scores/{score_id}/notes`

- **Purpose / frontend:** insert a note at a measure-relative position in a selected part and voice.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Headers / body:** JSON `expected_revision: integer >= 1`, `measure_number: integer >= 1`, optional `part_id: string|null`, `voice_id: string|null`, `position: number >= 0`, `pitch: string` (1–16 characters), `octave: integer 0–9|null`, `accidental: "sharp"|"flat"|"natural"|"double-sharp"|"double-flat"|null`, and `quarter_length: number > 0`.
- **Example request body:** `{"expected_revision":1,"measure_number":1,"part_id":"P1","voice_id":"1","position":1,"pitch":"F","octave":4,"accidental":"sharp","quarter_length":1}`.
- **Success:** `201`, `ScoreContentResponse` with incremented revision, updated MusicXML and the new `element_id`.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":2,"musicxml":"<?xml ...?><score-partwise>...</score-partwise>","element_id":"P1-m1-note-2"}`.
- **Errors:** `401`; `403`; `404` score/part/measure missing; `409` revision conflict; `422` invalid body or pitch.

#### `DELETE /api/v1/scores/{score_id}/notes/{note_id}`

- **Purpose / frontend:** remove a note or rest addressed by its stable element ID.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`; `note_id: string`; required query `expected_revision: integer`.
- **Example request body:** none.
- **Success:** `200`, updated `ScoreContentResponse`.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":3,"musicxml":"<?xml ...?><score-partwise>...</score-partwise>"}`.
- **Errors:** `401`; `403`; `404` score/element missing; `409` revision conflict; `422` non-note/rest element, element without measure, invalid UUID or missing query.

#### `POST /api/v1/scores/{score_id}/rests`

- **Purpose / frontend:** append a rest to a measure and part.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Headers / body:** JSON `expected_revision: integer >= 1`, `measure_number: integer >= 1`, optional `part_id: string|null`, `quarter_length: number > 0`.
- **Example request body:** `{"expected_revision":2,"measure_number":1,"part_id":"P1","quarter_length":1}`.
- **Success:** `201`, `ScoreContentResponse`.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":3,"musicxml":"<?xml ...?><score-partwise>...</score-partwise>"}`.
- **Errors:** `401`; `403`; `404` score/part/measure missing; `409` revision conflict; `422` invalid body.

#### `PATCH /api/v1/scores/{score_id}/rests/{rest_id}`

- **Purpose / frontend:** change a rest's duration.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`; `rest_id: string` stable element ID.
- **Headers / body:** JSON `{"expected_revision":integer>=1,"quarter_length":number>0}`.
- **Example request body:** `{"expected_revision":3,"quarter_length":2}`.
- **Success:** `200`, updated `ScoreContentResponse`.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":4,"musicxml":"<?xml ...?><score-partwise>...</score-partwise>"}`.
- **Errors:** `401`; `403`; `404`; `409` revision conflict; `422` target is not a rest or invalid body.

#### `DELETE /api/v1/scores/{score_id}/rests/{rest_id}`

- **Purpose / frontend:** remove a rest by stable element ID.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`; `rest_id: string`; required query `expected_revision: integer`.
- **Example request body:** none.
- **Success:** `200`, updated `ScoreContentResponse`.
- **Example response:** `{"score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","revision":5,"musicxml":"<?xml ...?><score-partwise>...</score-partwise>"}`.
- **Errors:** `401`; `403`; `404`; `409` revision conflict; `422` invalid element or no measure.

#### `POST /api/v1/scores/{score_id}/versions`

- **Purpose / frontend:** save a snapshot of the current draft.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Headers / body:** JSON `expected_revision: integer >= 1`, optional `description: string|null` (maximum 1024 characters).
- **Example request body:** `{"expected_revision":5,"description":"Corrected measure 1"}`.
- **Success:** `200`, `ScoreVersionResponse`.
- **Example response:** `{"id":"b81f0a3b-5792-4c1b-b544-c007d3b39f89","score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","version_number":2,"description":"Corrected measure 1","created_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401`; `403`; `404`; `409` revision conflict; `422` invalid body/UUID.

#### `GET /api/v1/scores/{score_id}/versions`

- **Purpose / frontend:** list saved versions in ascending version-number order.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, array of `ScoreVersionResponse`.
- **Example response:** `[{"id":"675b32f3-fc68-4f1d-9e55-b5e82ecf51d3","score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","version_number":1,"description":"Original recognized score","created_at":"2026-01-02T03:04:05Z"}]`.
- **Errors:** `401`; `403`; `404` score missing/not owned; `422` malformed UUID.

#### `GET /api/v1/scores/{score_id}/versions/{version_id}`

- **Purpose / frontend:** retrieve a saved version, including its immutable MusicXML content.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`, `version_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `ScoreVersionResponse`.
- **Example response:** `{"id":"675b32f3-fc68-4f1d-9e55-b5e82ecf51d3","score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","version_number":1,"description":"Original recognized score","created_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401`; `403`; `404` score/version missing; `422` malformed UUID.

#### `POST /api/v1/scores/{score_id}/versions/{version_id}/restore`

- **Purpose / frontend:** restore a saved version into the editable draft.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`, `version_id: UUID`.
- **Headers / body:** JSON `{"expected_revision":integer>=1}`.
- **Example request body:** `{"expected_revision":5}`.
- **Success:** `200`, `ScoreVersionResponse` for the restored saved version. The returned schema does **not** contain the updated draft/revision; follow with `GET /scores/{score_id}/content`.
- **Example response:** `{"id":"675b32f3-fc68-4f1d-9e55-b5e82ecf51d3","score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","version_number":1,"description":"Original recognized score","created_at":"2026-01-02T03:04:05Z"}`.
- **Errors:** `401`; `403`; `404`; `409` revision conflict; `422` invalid UUID/body.

#### `POST /api/v1/scores/{score_id}/exports`

- **Purpose / frontend:** synchronously export the selected score version as MusicXML, MIDI, or PDF.
- **Auth / parameters:** user access JWT or guest session; `score_id: UUID`.
- **Headers / body:** JSON `format: "musicxml"|"midi"|"pdf"`; optional `version_id: UUID|null`. Omit version ID to export the latest draft. Supply a version ID to export that saved version.
- **Example request body:** `{"format":"musicxml"}`.
- **Success:** `200`, `ExportResponse`; generation is performed before the response, normally returning `status:"completed"`.
- **Example response:** `{"id":"1448cafd-f21f-45be-9c2a-a28652ad4bb8","score_id":"a12650b3-2cd1-4836-b8b5-1a2209580440","version_id":null,"format":"musicxml","status":"completed","error_message":null,"created_at":"2026-01-02T03:04:05Z","completed_at":"2026-01-02T03:04:06Z"}` when no version ID is supplied.
- **Errors:** `401`; `403`; `404` score/version missing; `422` unsupported format, invalid MusicXML, conversion/storage failure, invalid body or UUID.

#### `GET /api/v1/exports/{export_id}`

- **Purpose / frontend:** retrieve export job metadata/status.
- **Auth / parameters:** user access JWT or guest session; `export_id: UUID`.
- **Example request body:** none.
- **Success:** `200`, `ExportResponse`.
- **Example response:** same shape as successful export creation.
- **Errors:** `401`; `404` export missing/not owned; `422` malformed UUID.

#### `GET /api/v1/exports/{export_id}/download`

- **Purpose / frontend:** download a completed export.
- **Auth / parameters:** user access JWT or guest session; `export_id: UUID`.
- **Example request body:** none.
- **Success:** `200` binary response; MIME type is MusicXML, MIDI, or PDF; filename is `score-<score UUID>.<musicxml|mid|pdf>`.
- **Example response:** raw bytes, not JSON.
- **Errors:** `401`; `404` export/file missing or not owned; `409` export not completed/available; `422` malformed UUID.

## 6. End-to-end application workflows

### 6.1 Register and log in

1. `POST Auth /api/v1/auth/register` with username, email, password; or
   `POST Auth /api/v1/auth/login` with email and password.
2. Save `access_token` for protected calls and `refresh_token` only if needed
   for future implementation; no refresh endpoint currently consumes it.
3. Send `Authorization: Bearer <access_token>` to the three protected product
   services. On `401`, the current supported behavior is to request login
   again.

### 6.2 Create project and upload a scan

1. `POST Project /api/v1/projects` with title and optional description; retain
   returned `project.id`.
2. `POST Project /api/v1/projects/{project_id}/files` with multipart field
   `upload` containing a JPG, JPEG, PNG, or PDF; retain returned `file.id`.
3. Optionally show metadata through
   `GET Project /api/v1/projects/{project_id}/files`. To retrieve original
   bytes, call `GET Project /api/v1/files/{file_id}/download`.
4. Project Service validates the file and places original bytes in SeaweedFS; it
   keeps metadata and references in its PostgreSQL database.

### 6.3 Start recognition, track it, and obtain MusicXML

1. Prefer `POST Project /api/v1/files/{file_id}/recognition` with the access
   JWT. This creates a project recognition record and internally asks
   Recognition to create/enqueue its task.
2. If the returned `recognition_service_task_id` is non-null, poll
   `GET Recognition /api/v1/recognition/{recognition_service_task_id}` with
   the access JWT. The task status is `pending`, `processing`, `completed`, or
   `failed`. Back off between requests; no streaming/webhook endpoint exists.
3. If the task fails, show `error_message`; `POST
   /api/v1/recognition/{recognition_id}/retry` retries a failed task.
4. After `completed`, use `GET Recognition
   /api/v1/recognition/{recognition_id}/result` for result metadata and `GET
   Recognition /api/v1/recognition/{recognition_id}/download` for MusicXML.
   The Editor import flow fetches these internally, so a separate browser
   download is optional.
5. If the project-side create response has no service task ID, its record is
   stuck as a local pending request; current Project API has no dispatch retry
   endpoint. This needs operator/backend remediation.

Alternative: call `POST Recognition /api/v1/recognition` directly with
`project_id` and `file_id`. It creates a Recognition task but bypasses the
Project Service's `RecognitionRequest` record.

### 6.4 Import and display score

1. When Recognition task status is `completed`, call `POST Editor
   /api/v1/scores/import` with `{"recognition_id":"<recognition task UUID>"}`.
2. Editor sends the user's Bearer token and internal API key to Recognition,
   verifies task completion, retrieves result metadata, downloads MusicXML,
   validates it, and persists a score plus its first saved version.
3. Call `GET Editor /api/v1/scores/{score_id}/content` for
   `{score_id, revision, musicxml}`.
4. Pass the MusicXML string to OSMD for visual rendering. OSMD runs in the
   browser; there is no separate backend render endpoint.

### 6.5 Edit, save, restore, export and download

1. Apply note/rest changes through Editor mutation endpoints, always passing
   the most recently returned `revision` as `expected_revision` (or query
   parameter for the two DELETE operations). Replace client MusicXML and
   revision with each returned `ScoreContentResponse`.
2. Save a snapshot with `POST /api/v1/scores/{score_id}/versions`; list with
   `GET .../versions`. The version list/metadata response does not return
   MusicXML content.
3. Restore using `POST
   /api/v1/scores/{score_id}/versions/{version_id}/restore`, then reload
   `GET /api/v1/scores/{score_id}/content` for the new current draft and
   revision.
4. Export with `POST /api/v1/scores/{score_id}/exports` and
   `{"format":"musicxml"|"midi"|"pdf","version_id":"<optional UUID>"}`.
   Generation is synchronous. Omitting `version_id` exports the latest draft;
   supply a version ID to export that saved version.
5. Download through `GET /api/v1/exports/{export_id}/download` and save the
   response bytes in the browser.

### 6.6 Support status by requested user action

| Action | Implementation status |
|---|---|
| Register/login | Implemented; no token refresh route |
| Create project, upload image/PDF | Implemented |
| Start OMR, poll task and retrieve MusicXML | Implemented across Project and Recognition services; Project status follows its linked Recognition task |
| Import MusicXML into Editor | Implemented by Recognition task ID |
| Display recognized score with VexFlow | Implemented using the Editor's structured notation endpoint |
| Edit note pitch/octave/accidental/duration | Implemented through note patch |
| Add/remove notes and rests; change rest duration | Implemented |
| Save/list/restore snapshots | Implemented; restoring requires content reload |
| Export and download MusicXML/MIDI/PDF | Implemented; export creation is synchronous |
| Direct user profile management, refresh/logout, live task events | Not implemented |
| Structured score-element listing API for editor UI | Implemented at `GET /api/v1/scores/{score_id}/notation` |

## 7. Frontend integration guide

### 7.1 Recommended API client organization

Use one Axios instance per service or a shared factory with a service-specific
base URL. Keep auth state and refresh behavior centralized. Do not expose
internal keys or SeaweedFS credentials in `VITE_*` variables.

Suggested modules:

```text
src/api/http.ts
src/api/auth.ts
src/api/projects.ts
src/api/recognition.ts
src/api/editor.ts
src/types/api.ts
```

The local API base URLs are:

```text
VITE_AUTH_API_URL=http://localhost:8001
VITE_PROJECT_API_URL=http://localhost:8002
VITE_RECOGNITION_API_URL=http://localhost:8003
VITE_EDITOR_API_URL=http://localhost:8004
```

The Recognition Service currently does not configure browser CORS middleware,
while Auth, Project, and Editor allow selected local Vite origins. Direct
browser calls to port 8003 may therefore be blocked by CORS. Use a same-origin
development proxy or route browser recognition calls through a service with
appropriate CORS rather than weakening auth or exposing internal credentials.
The Project and Editor CORS allowlist is `http://localhost:5173` and
`http://127.0.0.1:5173`. Auth allows those same two origins, localhost and
127.0.0.1 on ports 4173 and 4174, and `http://127.0.0.1:64062`; align these
allowlists with the actual frontend development origin when configuring a
proxy.

## 8. Axios and TypeScript examples

### 8.1 TypeScript types from current response schemas

```ts
export type UUID = string;
export type ISODateTime = string;

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

export interface Project {
  id: UUID;
  title: string;
  description: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface UploadedFile {
  id: UUID;
  project_id: UUID;
  original_filename: string;
  storage_filename: string;
  mime_type: string;
  file_extension: string;
  file_size: number;
  page_count: number | null;
  uploaded_at: ISODateTime;
}

export type ProjectRecognitionStatus =
  | "uploaded"
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export interface ProjectRecognitionRequest {
  id: UUID;
  file_id: UUID;
  status: ProjectRecognitionStatus;
  recognition_service_task_id: string | null;
  error_message: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type RecognitionStatus = "pending" | "processing" | "completed" | "failed";

export interface RecognitionTask {
  id: UUID;
  project_id: UUID;
  file_id: UUID;
  status: RecognitionStatus;
  error_message: string | null;
  processing_started_at: ISODateTime | null;
  processing_completed_at: ISODateTime | null;
  processing_duration: number | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface RecognitionResult {
  id: UUID;
  recognition_task_id: UUID;
  original_filename: string;
  result_filename: string;
  file_size: number;
  page_count: number;
  engine_name: string;
  engine_version: string;
  created_at: ISODateTime;
}

export interface RecognitionResultResponse {
  task_status: RecognitionStatus;
  result: RecognitionResult | null;
}

export interface Score {
  id: UUID;
  user_id: number;
  project_id: UUID | null;
  recognition_result_id: UUID;
  title: string;
  current_version_id: UUID | null;
  draft_revision: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface ScoreContent {
  score_id: UUID;
  revision: number;
  musicxml: string;
}

export interface ScoreVersion {
  id: UUID;
  score_id: UUID;
  version_number: number;
  description: string | null;
  created_at: ISODateTime;
}

export interface ExportJob {
  id: UUID;
  score_id: UUID;
  version_id: UUID;
  format: string;
  status: "pending" | "processing" | "completed" | "failed";
  error_message: string | null;
  created_at: ISODateTime;
  completed_at: ISODateTime | null;
}
```

`datetime` values are represented as strings at the JSON boundary. `ElementResponse`
and `ScoreContentStructure` exist as Pydantic schemas but are not returned by a
route; do not assume there is a structured-notes endpoint.

### 8.2 Axios instances, JWT, errors, uploads and downloads

```ts
import axios, { AxiosError } from "axios";

const accessToken = () => sessionStorage.getItem("noteflow.accessToken");

export function createApi(baseURL: string) {
  const api = axios.create({ baseURL, timeout: 30_000 });
  api.interceptors.request.use((config) => {
    const token = accessToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });
  api.interceptors.response.use(
    (response) => response,
    (error: AxiosError<{ detail?: string }>) => {
      if (error.response?.status === 401) {
        // No refresh endpoint exists: clear stale credentials and send the user
        // to the sign-in flow in the application.
        sessionStorage.removeItem("noteflow.accessToken");
        sessionStorage.removeItem("noteflow.refreshToken");
      }
      return Promise.reject(error);
    },
  );
  return api;
}

export const authApi = createApi(import.meta.env.VITE_AUTH_API_URL);
export const projectApi = createApi(import.meta.env.VITE_PROJECT_API_URL);
export const recognitionApi = createApi(import.meta.env.VITE_RECOGNITION_API_URL);
export const editorApi = createApi(import.meta.env.VITE_EDITOR_API_URL);

export function apiErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    if (data && typeof data === "object" && "detail" in data) {
      const detail = (data as { detail?: unknown }).detail;
      if (typeof detail === "string") return detail;
    }
    return error.message || "The request failed";
  }
  return error instanceof Error ? error.message : "Unexpected error";
}
```

The request interceptor is appropriate for the three product APIs too. Login
and registration are public; they work with the same instance because no token
is attached until one exists.

```ts
const tokens = await authApi.post<TokenResponse>("/api/v1/auth/login", {
  email,
  password,
});
sessionStorage.setItem("noteflow.accessToken", tokens.data.access_token);
sessionStorage.setItem("noteflow.refreshToken", tokens.data.refresh_token);

const project = await projectApi.post<Project>("/api/v1/projects", {
  title: "Sonata study",
  description: null,
});

const form = new FormData();
form.append("upload", file);
const uploaded = await projectApi.post<UploadedFile>(
  `/api/v1/projects/${project.data.id}/files`,
  form,
);
// Axios/browser supplies the multipart boundary.
```

For file downloads use `responseType: "blob"` and the authenticated API
instance; do not try to parse a binary response as JSON:

```ts
const response = await editorApi.get(
  `/api/v1/exports/${exportId}/download`,
  { responseType: "blob" },
);
const url = URL.createObjectURL(response.data as Blob);
const link = document.createElement("a");
link.href = url;
link.download = `score.${format === "midi" ? "mid" : format}`;
link.click();
URL.revokeObjectURL(url);
```

### 8.3 Recognition polling and revision safety

Poll Recognition task IDs, not the Project Service's request ID. Use a bounded
interval and stop after `completed` or `failed`; the API has no push events.
Avoid overlapping calls if one poll takes longer than the interval.

```ts
async function pollRecognition(taskId: string, signal?: AbortSignal) {
  for (;;) {
    const { data } = await recognitionApi.get<RecognitionTask>(
      `/api/v1/recognition/${taskId}`,
      { signal },
    );
    if (data.status === "completed" || data.status === "failed") return data;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}
```

For score edits, treat `revision` as an optimistic concurrency token. After
each mutation replace the local MusicXML and revision from the response. On
`409`, reload `/content` and resolve the user's conflicting edit instead of
blindly retrying a stale revision.

### 8.4 Error handling

- Handle `401` centrally; this implementation issues refresh tokens but has no
  refresh endpoint.
- Surface `403`/`404` as access or missing-resource outcomes; don't assume all
  services reveal whether an object belongs to another user.
- Parse `422` validation details and present actionable user-facing
  field/file errors. The file upload endpoint uses `400`, `413`, and `415` for
  content problems.
- Recognition is asynchronous: a `202` from the result route means still
  running, not a completed result. The task GET route is the progress source.
- Export creation currently runs synchronously. A failed conversion is
  returned as `422`; only download after a completed export response.
- Always show meaningful errors from failed requests; do not interpret an
  empty/binary body as success.

## 9. OSMD integration

The Editor returns MusicXML as a string through
`GET /api/v1/scores/{score_id}/content`. OSMD can render that MusicXML in a
browser-owned element. The existing API is the source of truth for mutations;
OSMD rendering alone does not persist edits and is not an editing API.

```tsx
import { useEffect, useRef } from "react";
import { OpenSheetMusicDisplay } from "opensheetmusicdisplay";

export function ScoreView({ musicxml }: { musicxml: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    const osmd = new OpenSheetMusicDisplay(host.current, {
      autoResize: true,
      backend: "svg",
    });
    let active = true;
    void osmd.load(musicxml).then(() => {
      if (active) osmd.render();
    });
    return () => {
      active = false;
      host.current?.replaceChildren();
    };
  }, [musicxml]);

  return <div ref={host} aria-label="Rendered sheet music" />;
}
```

Keep the concerns separate:

1. Fetch draft MusicXML and revision from Editor.
2. Render MusicXML using OSMD.
3. Convert a user interaction into a backend mutation (`PATCH`/`POST`/`DELETE`
   for notes and rests) with the latest revision.
4. Replace local MusicXML with the returned value and rerender.
5. Save snapshots explicitly through the versions API.

No endpoint exposes OSMD cursor selection, a structured measure/part tree, or
rendered images. The frontend must derive visual interactions from its
rendering and use the supported MusicXML element identifiers and mutation
payloads; note/rest IDs are strings, not UUIDs. Verify actual IDs in the
MusicXML and backend before wiring element selection.

## 10. Inter-service communication

### Data ownership and ID handoff

- Auth owns `users.id` (integer), email and password hash. Other services trust
  the signed JWT `sub` for `user_id`; they do not share the users table.
- Project owns project UUIDs, uploaded-file UUIDs, metadata, its own recognition
  request UUIDs and the relationship between project and user. Original bytes
  are stored in SeaweedFS.
- Recognition owns recognition task UUIDs, attempt rows, result UUIDs and
  MusicXML result files on its mounted volume. Tasks contain copies of
  `project_id`, `file_id`, and `user_id`; those references are not cross-DB
  foreign keys.
- Editor owns score UUIDs, score version UUIDs, export UUIDs, MusicXML draft
  content and export files. Score rows retain project and Recognition result
  UUID references but do not use cross-service foreign keys.
- The project recognition request ID is different from the Recognition task
  ID. Use the `recognition_service_task_id` field for status/result/download
  and Editor import.

### Internal authentication and file transfer

Project dispatches the internal Recognition route with JSON
`project_id/file_id/user_id` and `X-Internal-Api-Key`. Recognition verifies
that key and then calls Project internal metadata/download routes with
`project_id` and `user_id` query parameters. This ownership check prevents an
internal request from pairing an arbitrary file with another user's project.
Editor calls Recognition task, result and download routes with the user's
forwarded Bearer JWT plus its configured internal API key header. The
Recognition task/result/download routes currently authorize by JWT; they do
not require the internal key.

The frontend never receives a SeaweedFS URL, object-storage key, Recognition result
filesystem path, or Editor export filesystem path.

## 11. Mermaid diagrams

### Architecture

```mermaid
flowchart LR
  Browser[React + TypeScript frontend]
  Auth[Auth Service :8001]
  Projects[Music Project Service :8002]
  Recognition[Music Recognition Service :8003]
  Worker[Celery recognition worker]
  Editor[Music Editor & Export Service :8004]
  AuthDB[(Auth PostgreSQL)]
  ProjectDB[(Project PostgreSQL)]
  RecognitionDB[(Recognition PostgreSQL)]
  EditorDB[(Editor PostgreSQL)]
  SeaweedFS[(SeaweedFS S3 object storage)]
  Results[(Recognition result volume)]
  Exports[(Editor/export volume)]
  Redis[(Redis/Celery broker)]

  Browser --> Auth
  Browser --> Projects
  Browser --> Recognition
  Browser --> Editor
  Auth --> AuthDB
  Projects --> ProjectDB
  Projects --> SeaweedFS
  Recognition --> RecognitionDB
  Recognition --> Projects
  Recognition --> Redis
  Redis --> Worker
  Worker --> Projects
  Worker --> RecognitionDB
  Worker --> Results
  Editor --> EditorDB
  Editor --> Recognition
  Editor --> Exports
```

### Recognition and score-import sequence

```mermaid
sequenceDiagram
  participant UI as Frontend
  participant P as Project Service
  participant M as SeaweedFS
  participant R as Recognition Service
  participant Q as Redis/Celery
  participant W as Recognition Worker
  participant E as Editor Service

  UI->>P: POST project (Bearer JWT)
  UI->>P: POST project file (multipart upload)
  P->>M: Store original image/PDF
  UI->>P: POST file recognition (Bearer JWT)
  P->>R: POST /recognition/internal (X-Internal-Api-Key, project/file/user IDs)
  R->>P: GET internal file metadata (X-Internal-Api-Key)
  R->>Q: Enqueue recognition task
  P-->>UI: Project request + recognition_service_task_id
  UI->>R: GET recognition task (Bearer JWT)
  W->>P: GET internal file metadata and download (X-Internal-Api-Key)
  W->>M: Read original file via Project Service
  W->>R: Save MusicXML result and update task
  UI->>R: GET result metadata / download MusicXML
  UI->>E: POST /scores/import (Bearer JWT)
  E->>R: GET task, result metadata, download MusicXML (Bearer JWT + internal key)
  E->>E: Validate and persist score and initial version
  E-->>UI: Score metadata
  UI->>E: GET score content; mutate/version/export via Editor API
```

## 12. API gaps and recommendations

### Confirmed implementation gaps / integration issues

1. **Token refresh is absent.** Auth issues refresh JWTs but exposes no exchange
   endpoint, and the protected APIs require access token type.
2. **No recognition task status event stream exists.** Frontend must poll the
   project-side request, which synchronizes its status from Recognition.
3. **Editor versions expose metadata only.** `GET .../versions/{version_id}`
   does not expose the version MusicXML. Restoring is supported, but previewing
   a previous version before restore is not.
4. **`ScoreContentStructure` is not used by a route.** The supported structured
   notation response is `NotationResponse`; raw MusicXML remains available from
   the content endpoint.
5. **Export is synchronous, not a true background job.** The route creates
   and completes an export before responding under normal operation. UI should
   not assume an asynchronous job lifecycle.
9. **Default export selects a saved version.** It does not automatically export
   the current unsaved draft. The client must save a version or select an
   explicit version before expecting those edits in an export.
10. **Recognition CORS differs from other services.** Recognition has no
    configured CORS middleware while browser clients are likely to call it
    directly; use a same-origin proxy or configure CORS deliberately.
11. **Health checks are shallow and inconsistent.** Auth and Project have
    `/health/ready`, Recognition and Editor do not; all health handlers return
    fixed values rather than checking dependencies.
12. **No user profile, logout, or token revocation route exists.**
13. **Score import accepts Recognition task ID.** It is easy to confuse it with
    Project recognition request ID or Recognition result ID; only the task ID
    works as `recognition_id`.
14. **Internal key configuration is operationally critical.** Project
    dispatch requires the key; Recognition file access requires the same key;
    Editor's recognition fetch also sends its key. A mismatch or unset value
    breaks these backend flows.
15. **Compose requires per-service `.env` files.** Safe `.env.example` templates
    are available for the services; create/configure the local `.env` files
    without committing secrets. The Editor container also depends on its
    configured `.env` file.

### Recommendations (not currently implemented)

- Add a refresh-token exchange with rotation/revocation and documented token
  expiry metadata; do not add a frontend refresh interceptor until that route
  exists.
- Provide a project recognition dispatch retry and reconcile the
  project-side request status from Recognition state.
- Add recognition webhooks/server-sent events or document a supported polling
  interval and retry policy.
- Add version-content retrieval and a structured score-elements endpoint, or
  define a tested client contract for stable MusicXML element IDs.
- Decide and document whether exports must include the current draft; expose
  that behavior explicitly instead of implicitly selecting a saved version.
- Configure and verify CORS for local development consistently, preferably
  with a same-origin frontend proxy.
- Make readiness endpoints verify actual databases, storage and queue
  dependencies, and align health routes across services.
- Supply safe `.env.example` templates for all services, with placeholders
  only; keep secrets out of the frontend.
- Add API contract tests/OpenAPI checks for the cross-service task ID and
  schema handoffs.

## 13. Frontend integration checklist

- [ ] Configure the four local base URLs and use a same-origin proxy for
  Recognition if direct CORS is not enabled.
- [ ] Register/login and keep access credentials in the chosen app storage
  strategy; never store internal API keys in the frontend.
- [ ] Attach the access JWT to protected requests; handle `401` as
  re-authentication because refresh is unsupported.
- [ ] Create a project and retain its UUID.
- [ ] Upload using multipart field name `upload`; allow the browser to set the
  multipart boundary.
- [ ] Retain both the Project recognition request ID and the distinct
  `recognition_service_task_id`; poll the latter.
- [ ] Treat absent task ID as a dispatch failure/pending integration gap rather
  than polling the Project request as if it were the worker task.
- [ ] Wait for task `completed` before importing or downloading MusicXML; show
  task `error_message` for failed tasks.
- [ ] Import by Recognition task UUID and retain returned `score.id` and
  `draft_revision`.
- [ ] Fetch `score content` and render its MusicXML through OSMD; keep rendering
  separate from server-side edits.
- [ ] Send `expected_revision` on every score mutation and replace local
  revision/MusicXML with the response.
- [ ] Reload content after version restore; the restore response is version
  metadata only.
- [ ] Decide whether to save a version before exporting; omitted `version_id`
  exports the current saved version.
- [ ] Download exports and original uploads as blobs; never assume a JSON
  response for file routes.
- [ ] Display validation, ownership, storage, recognition and conversion errors
  using the actual HTTP status and `detail` response.
- [ ] Test ownership boundaries with multiple accounts and verify that
  credentials are not leaked in logs, URLs, or browser-visible configuration.
