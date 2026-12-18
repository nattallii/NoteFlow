from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_DATABASE_URL: str = (
        "postgresql+asyncpg://musicuser:musicpass@music_project_db:5432/musicdb"
    )
    JWT_SECRET: str
    JWT_ALG: str = "HS256"

    # Storage provider
    STORAGE_BACKEND: str = "seaweedfs"

    # Neon Object Storage (S3-compatible)
    AWS_ENDPOINT_URL_S3: str = ""
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_REGION: str = "eu-central-1"
    S3_BUCKET_NAME: str = "uploads"

    # Local SeaweedFS
    SEAWEEDFS_ENDPOINT: str = "seaweedfs:8333"
    SEAWEEDFS_ACCESS_KEY: str = ""
    SEAWEEDFS_SECRET_KEY: str = ""
    SEAWEEDFS_BUCKET: str = "sheet-music"
    SEAWEEDFS_SECURE: bool = False

    MAX_UPLOAD_SIZE_BYTES: int = 20 * 1024 * 1024
    MAX_PDF_PAGE_COUNT: int = 100
    GUEST_SESSION_EXPIRE_MINUTES: int = 1440
    GUEST_RATE_LIMIT_REQUESTS: int = 30
    GUEST_RATE_LIMIT_WINDOW_SECONDS: int = 60

    RECOGNITION_SERVICE_URL: str = "http://music_recognition_service:8000"
    INTERNAL_API_KEY: str = ""

    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
        extra="ignore",
    )


settings = Settings()