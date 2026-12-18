# NoteFlow

**NoteFlow** is a web-based platform for bringing printed sheet music into an editable digital workspace. Users can upload sheet-music images, convert the visual notation into digital score data, edit the resulting music, and save or export it for later use.

The repository includes authentication, project and file management, Audiveris
recognition, MusicXML score import, interactive VexFlow rendering, backend
editing, versioning, and MusicXML/MIDI/PDF export. External OMR quality depends
on Audiveris and the scan; failed recognition is reported instead of replaced
with demo notation.

## Project Overview

NoteFlow uses a microservices-oriented architecture:

- A React frontend provides the user interface.
- A FastAPI authentication service manages registration, login, JWT tokens,
  password security, and account data.
- A FastAPI Music Project Service manages projects and sheet-music files.
- A FastAPI Music Recognition Service runs Audiveris through Celery workers.
- Separate PostgreSQL databases store authentication, project, and recognition metadata.
- SeaweedFS provides an S3-compatible local object-storage endpoint for files.
- Docker Compose runs the services consistently across development
  environments.

Implemented core capabilities include:

- Uploading sheet-music images.
- Automatic optical music recognition (OMR).
- Conversion of recognized notation into editable digital scores.
- Score editing and playback tools.
- Saving project revisions and exporting completed scores as MusicXML, MIDI,
  or PDF.

## Guest and Authenticated Modes

Unauthenticated visitors can upload PNG/JPG/PDF files, start Audiveris
recognition, edit the actual result, create temporary versions, and export
without creating a project or account. Guest resources are isolated by a signed
guest JWT and HttpOnly cookie and expire after
`GUEST_SESSION_EXPIRE_MINUTES` (default 24 hours).

Permanent projects, project files, saved scores, and versions remain JWT
protected. A guest can claim the active recognized score after login or
registration, after which the current temporary score becomes an account score
and can be saved as a permanent version.

## Technology Stack

### Backend

- Python 3.13
- FastAPI
- SQLAlchemy
- PostgreSQL
- Alembic
- Pydantic
- JWT Authentication
- uv

### Frontend

- React 19
- Vite
- JavaScript
- CSS

### Infrastructure

- Docker
- Docker Compose

## Getting Started

### Prerequisites

- Git
- Python 3.13
- Docker Desktop
- Docker Compose
- uv
- Node.js and npm

### 1. Clone the Repository

```bash
git clone <repository-url>
cd noteflow
```

### 2. Run with Docker

Configure these environment files before starting the containers:

- `backend/services/auth_service/.env` from its `.env.example`
- `backend/services/music_project_service/.env` from its `.env.example`
- `backend/services/music_recognition_service/.env` from its `.env.example`
- `backend/services/music-editor-export-service/.env` from its `.env.example`
- `backend/services/music_project_service/seaweedfs/.env` from its `.env.example`

Set the Music Project Service `JWT_SECRET` to the same value as the Auth
Service. Keep the two SeaweedFS S3 credentials in sync with the corresponding
`SEAWEEDFS_ACCESS_KEY` and `SEAWEEDFS_SECRET_KEY` in the Music Project Service `.env`.

Create the Editor & Export environment file on Windows with:

```powershell
Copy-Item backend/services/music-editor-export-service/.env.example backend/services/music-editor-export-service/.env
```

From the project root, run:

```bash
docker compose up --build -d
```

This builds the backend services, starts their separate PostgreSQL databases,
Redis, local object storage, and persistent recognition-result storage,
applies migrations, and starts the APIs.

Check the containers:

```bash
docker compose ps
```

View Auth Service logs:

```bash
docker compose logs -f auth_service
```

Stop the containers:

```bash
docker compose down
```

### 3. Run the Backend Locally

Navigate to the Auth Service directory:

```bash
cd backend/services/auth_service
```

Install dependencies:

```bash
uv sync --all-groups
```

Create a `.env` file using `.env.example`, ensure PostgreSQL is running, and
apply migrations:

```bash
uv run alembic upgrade head
```

Start the development server:

```bash
uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Run the Frontend Locally

Navigate to the frontend directory:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Vite prints the local address in the terminal, normally
`http://localhost:5173`.

## API Documentation

When the services are running, interactive API documentation is available at:

- Swagger UI:
  - Auth Service: http://localhost:8001/docs
  - Music Project Service: http://localhost:8002/docs
  - Local: http://localhost:8000/docs
- ReDoc:
  - Docker: http://localhost:8001/redoc
  - Local: http://localhost:8000/redoc

## Service Documentation

- [Authentication Service](backend/services/auth_service/README.md)
- [Music Project Service](backend/services/music_project_service/README.md)
- [Music Recognition Service](backend/services/music_recognition_service/README.md)
- [Frontend](frontend/README.md)

## Useful Links

### Backend

- [FastAPI Documentation](https://fastapi.tiangolo.com/)
- [SQLAlchemy Documentation](https://docs.sqlalchemy.org/)
- [Alembic Documentation](https://alembic.sqlalchemy.org/)
- [Pydantic Documentation](https://docs.pydantic.dev/)
- [Python Documentation](https://docs.python.org/3/)

### Frontend

- [React Documentation](https://react.dev/)
- [Vite Documentation](https://vite.dev/)

### DevOps

- [Docker Documentation](https://docs.docker.com/)
- [Docker Compose Documentation](https://docs.docker.com/compose/)

## Contributing

Follow the
[Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/)
specification:

```text
feat: add sheet-music upload
fix: resolve authentication error
docs: update README
refactor: improve score editor state
test: add score parsing tests
```
