from io import BytesIO

from fastapi import HTTPException, status
from minio import Minio
from minio.error import S3Error

from app.core.config import settings


class StorageService:
    def __init__(self):
        self.client = Minio(
            settings.SEAWEEDFS_ENDPOINT,
            access_key=settings.SEAWEEDFS_ACCESS_KEY,
            secret_key=settings.SEAWEEDFS_SECRET_KEY,
            secure=settings.SEAWEEDFS_SECURE,
        )

    def ensure_bucket(self) -> None:
        try:
            if not self.client.bucket_exists(settings.SEAWEEDFS_BUCKET):
                self.client.make_bucket(settings.SEAWEEDFS_BUCKET)
        except S3Error as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Object storage is unavailable") from exc

    def upload(self, object_name: str, data: bytes, mime_type: str) -> str:
        self.ensure_bucket()
        try:
            self.client.put_object(
                settings.SEAWEEDFS_BUCKET,
                object_name,
                BytesIO(data),
                length=len(data),
                content_type=mime_type,
            )
            return f"{settings.SEAWEEDFS_BUCKET}/{object_name}"
        except Exception as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not store uploaded file") from exc

    def download(self, object_name: str) -> tuple[bytes, str]:
        try:
            response = self.client.get_object(settings.SEAWEEDFS_BUCKET, object_name)
            data = response.read()
            response.close()
            return data, response.headers.get("Content-Type", "application/octet-stream")
        except Exception as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not download uploaded file") from exc

    def delete(self, object_name: str) -> None:
        try:
            self.client.remove_object(settings.SEAWEEDFS_BUCKET, object_name)
        except Exception as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not delete uploaded file") from exc
