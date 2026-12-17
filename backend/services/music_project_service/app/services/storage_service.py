
import uuid
from pathlib import Path
from io import BytesIO

import boto3
from botocore.config import Config

from app.core.config import settings


class StorageService:
    def __init__(self, root: str | None = None):
        self.backend = settings.STORAGE_BACKEND.lower()

        if self.backend == "neon":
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
            self.bucket = settings.S3_BUCKET_NAME
            self.root = None

        elif self.backend == "local":
            self.root = Path(root or settings.RESULT_STORAGE_DIR)
            self.root.mkdir(parents=True, exist_ok=True)
            self.client = None
            self.bucket = None

        else:
            raise ValueError(
                f"Unsupported storage backend: {self.backend}"
            )

    def store(
        self,
        data: bytes,
        original_filename: str,
    ) -> tuple[str, str, int]:
        stem = Path(original_filename).stem or "score"
        result_filename = f"{stem}-{uuid.uuid4().hex}.musicxml"

        if self.backend == "neon":
            object_name = f"results/{result_filename}"

            self.client.put_object(
                Bucket=self.bucket,
                Key=object_name,
                Body=data,
                ContentType="application/vnd.recordare.musicxml+xml",
            )

            return object_name, result_filename, len(data)

        path = self.root / result_filename
        path.write_bytes(data)

        return str(path), result_filename, len(data)

    def delete_by_path(self, storage_path: str) -> None:
        if self.backend == "neon":
            if not storage_path.startswith("results/"):
                return

            self.client.delete_object(
                Bucket=self.bucket,
                Key=storage_path,
            )
            return

        path = Path(storage_path)

        if path.parent.resolve() == self.root.resolve():
            path.unlink(missing_ok=True)
