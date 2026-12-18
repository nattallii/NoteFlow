
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    RECOGNITION_DATABASE_URL: str = (
        "postgresql+asyncpg://recognitionuser:recognitionpass@music_recognition_db:5432/recognitiondb"
    )

    JWT_SECRET: str
    JWT_ALG: str = "HS256"
    INTERNAL_API_KEY: str = ""

    MUSIC_PROJECT_SERVICE_URL: str = "http://music_project_service:8000"

    CELERY_BROKER_URL: str = "redis://redis:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://redis:6379/0"

    VERCEL_AUTOMATION_BYPASS_SECRET: str = ""

    # Object Storage
    STORAGE_BACKEND: str = "local"
    AWS_ENDPOINT_URL_S3: str = ""
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_REGION: str = "eu-central-1"
    S3_BUCKET_NAME: str = "uploads"

    RESULT_STORAGE_DIR: str = "/data/results"
    TEMP_STORAGE_DIR: str = "/tmp/noteflow-recognition"

    AUDIVERIS_BIN: str = "audiveris"
    OMR_TIMEOUT_SECONDS: int = 900
    MAX_INPUT_SIZE_BYTES: int = 40 * 1024 * 1024
    MAX_PDF_PAGE_COUNT: int = 100
    GUEST_MAX_CONCURRENT_TASKS: int = 3
    GUEST_SESSION_EXPIRE_MINUTES: int = 1440
    GUEST_RATE_LIMIT_REQUESTS: int = 30
    GUEST_RATE_LIMIT_WINDOW_SECONDS: int = 60

    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
    )


settings = Settings()
