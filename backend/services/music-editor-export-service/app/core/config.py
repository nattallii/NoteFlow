from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    EDITOR_DATABASE_URL: str = "postgresql+asyncpg://editoruser:editorpass@music_editor_db:5432/editordb"
    JWT_SECRET: str
    JWT_ALG: str = "HS256"

    MUSIC_RECOGNITION_SERVICE_URL: str = "http://music_recognition_service:8000"
    INTERNAL_API_KEY: str = ""
    VERCEL_AUTOMATION_BYPASS_SECRET: str = ""

    RECOGNITION_REQUEST_TIMEOUT_SECONDS: float = 60.0
    STORAGE_DIR: str = "/data/editor"
    EXPORT_STORAGE_DIR: str = "/data/editor/exports"
    MUSESCORE_BIN: str = "musescore3"
    MAX_MUSICXML_BYTES: int = 5 * 1024 * 1024
    GUEST_SESSION_EXPIRE_MINUTES: int = 1440

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=True)


settings = Settings()