# NoteFlow

**NoteFlow** is a web-based platform for bringing printed sheet music into an editable digital workspace. Users can upload sheet-music images, convert the visual notation into digital score data, edit the resulting music, and save or export it for later use.

The project is currently under development. Authentication is implemented, while optical music recognition and the score-editing experience are planned application features.

## Project Overview

NoteFlow uses a microservices-oriented architecture:

- A React frontend provides the user interface.
- A FastAPI authentication service manages registration, login, JWT tokens,
  password security, and account data.
- PostgreSQL stores authentication data.
- Docker Compose runs the services consistently across development
  environments.

Planned core capabilities include:

- Uploading sheet-music images.
- Automatic optical music recognition (OMR).
- Conversion of recognized notation into editable digital scores.
- Score editing and playback tools.
- Saving projects and exporting completed scores.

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

Configure `backend/services/auth_service/.env` before starting the containers.
An example is available at
[`backend/services/auth_service/.env.example`](backend/services/auth_service/.env.example).

From the project root, run:

```bash
docker compose up --build -d
```

This builds the Auth Service image, starts PostgreSQL, applies migrations, and
starts the API.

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

When the Auth Service is running, interactive API documentation is available
at:

- Swagger UI:
  - Docker: http://localhost:8001/docs
  - Local: http://localhost:8000/docs
- ReDoc:
  - Docker: http://localhost:8001/redoc
  - Local: http://localhost:8000/redoc

## Service Documentation

- [Authentication Service](backend/services/auth_service/README.md)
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
