FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends gcc libpq-dev musescore3 curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

COPY pyproject.toml .
RUN uv pip install --system .

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .env.example ./

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
