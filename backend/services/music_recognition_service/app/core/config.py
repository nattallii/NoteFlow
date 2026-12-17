from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    RECOGNITION_DATABASE_URL: str = "postgresql+asyncpg://recognitionuser:recognitionpass@music_recognition_db:5432/recognitiondb"
    JWT_SECRET: str
    JWT_ALG: str = "HS256"
    INTERNAL_API_KEY: str = ""

    MUSIC_PROJECT_SERVICE_URL: str = "http://music_project_service:8000"
    CELERY_BROKER_URL: str = "redis://redis:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://redis:6379/0"

    RESULT_STORAGE_DIR: str = "/data/results"
    TEMP_STORAGE_DIR: str = "/tmp/noteflow-recognition"
    AUDIVERIS_BIN: str = "audiveris"
    OMR_TIMEOUT_SECONDS: int = 900
    MAX_INPUT_SIZE_BYTES: int = 40 * 1024 * 1024
    MAX_PDF_PAGE_COUNT: int = 100

    class Config:
        env_file = ".env"
        case_sensitive = True


settings = Settings()
