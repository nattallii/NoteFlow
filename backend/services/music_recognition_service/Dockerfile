FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y gcc libpq-dev postgresql-client default-jre-headless poppler-utils curl unzip \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

COPY pyproject.toml .
RUN uv pip install --system .

RUN curl -fL -o /tmp/audiveris.deb \
    https://github.com/Audiveris/audiveris/releases/download/5.6.2/Audiveris-5.6.2-ubuntu24.04-x86_64.deb \
    && dpkg -i /tmp/audiveris.deb || (apt-get update && apt-get install -f -y) \
    ; AUDIVERIS_BIN="$(find /opt /usr -type f -name Audiveris 2>/dev/null | head -n 1)" \
    && test -n "$AUDIVERIS_BIN" \
    && ln -s "$AUDIVERIS_BIN" /usr/local/bin/audiveris

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .env.example ./

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
