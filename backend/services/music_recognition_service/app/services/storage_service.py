
import uuid
from pathlib import Path

import boto3
from botocore.config import Config

from app.core.config import settings


class StorageService:
    def __init__(self, root: str | None = None):
        self.backend = settings.STORAGE_BACKEND.lower()

        if self.backend == "local":
            self.root = Path(root or settings.RESULT_STORAGE_DIR)
            self.root.mkdir(parents=True, exist_ok=True)
            self.client = None

        elif self.backend == "neon":
            required = {
                "AWS_ENDPOINT_URL_S3": settings.AWS_ENDPOINT_URL_S3,
                "AWS_ACCESS_KEY_ID": settings.AWS_ACCESS_KEY_ID,
                "AWS_SECRET_ACCESS_KEY": settings.AWS_SECRET_ACCESS_KEY,
                "S3_BUCKET_NAME": settings.S3_BUCKET_NAME,
            }

            missing = [name for name, value in required.items() if not value]
            if missing:
                raise ValueError(
                    f"Missing Object Storage settings: {', '.join(missing)}"
                )

            self.bucket = settings.S3_BUCKET_NAME

            self.client = boto3.client(
                "s3",
                endpoint_url=settings.AWS_ENDPOINT_URL_S3,
                aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
                aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
                region_name=settings.AWS_REGION,
                config=Config(
                    signature_version="s3v4",
                    s3={"addressing_style": "path"},
                ),
            )
        else:
            raise ValueError(f"Unsupported storage backend: {self.backend}")

    def store(self, data: bytes, original_filename: str) -> tuple[str, str, int]:
        stem = Path(original_filename).stem or "score"
        result_filename = f"{stem}-{uuid.uuid4().hex}.musicxml"

        if self.backend == "local":
            path = self.root / result_filename
            path.write_bytes(data)
            storage_path = str(path)

        else:
            storage_path = f"results/{result_filename}"
            self.client.put_object(
                Bucket=self.bucket,
                Key=storage_path,
                Body=data,
                ContentType="application/vnd.recordare.musicxml+xml",
            )

        return storage_path, result_filename, len(data)

    def read(self, storage_path: str) -> bytes:
        if self.backend == "local":
            path = Path(storage_path)
            if path.parent.resolve() != self.root.resolve():
                raise ValueError("Invalid local storage path")
            return path.read_bytes()

        response = self.client.get_object(
            Bucket=self.bucket,
            Key=storage_path,
        )
        return response["Body"].read()

    def get_size(self, storage_path: str) -> int:
        if self.backend == "local":
            path = Path(storage_path)
            if path.parent.resolve() != self.root.resolve():
                raise ValueError("Invalid local storage path")
            return path.stat().st_size

        response = self.client.head_object(
            Bucket=self.bucket,
            Key=storage_path,
        )
        return response["ContentLength"]

    def delete_by_path(self, storage_path: str) -> None:
        if self.backend == "local":
            path = Path(storage_path)
            if path.parent.resolve() == self.root.resolve():
                path.unlink(missing_ok=True)
        else:
            self.client.delete_object(
                Bucket=self.bucket,
                Key=storage_path,
            )
