from io import BytesIO

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from fastapi import HTTPException, status
from minio import Minio
from minio.error import S3Error

from app.core.config import settings


class StorageService:
    def __init__(self):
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

        elif self.backend == "seaweedfs":
            self.client = Minio(
                settings.SEAWEEDFS_ENDPOINT,
                access_key=settings.SEAWEEDFS_ACCESS_KEY,
                secret_key=settings.SEAWEEDFS_SECRET_KEY,
                secure=settings.SEAWEEDFS_SECURE,
            )
            self.bucket = settings.SEAWEEDFS_BUCKET

        else:
            raise ValueError(
                f"Unsupported storage backend: {self.backend}"
            )

    def ensure_bucket(self) -> None:
        try:
            if self.backend == "neon":
                # Bucket is created in Neon Console.
                self.client.head_bucket(Bucket=self.bucket)
            else:
                if not self.client.bucket_exists(self.bucket):
                    self.client.make_bucket(self.bucket)

        except (ClientError, BotoCoreError, S3Error) as exc:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Object storage is unavailable",
            ) from exc

    def upload(
        self,
        object_name: str,
        data: bytes,
        mime_type: str,
    ) -> str:
        self.ensure_bucket()

        try:
            if self.backend == "neon":
                self.client.put_object(
                    Bucket=self.bucket,
                    Key=object_name,
                    Body=data,
                    ContentType=mime_type,
                )
            else:
                self.client.put_object(
                    self.bucket,
                    object_name,
                    BytesIO(data),
                    length=len(data),
                    content_type=mime_type,
                )

            return f"{self.bucket}/{object_name}"

        except Exception as exc:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Could not store uploaded file",
            ) from exc

    def download(self, object_name: str) -> tuple[bytes, str]:
        try:
            if self.backend == "neon":
                response = self.client.get_object(
                    Bucket=self.bucket,
                    Key=object_name,
                )
                try:
                    data = response["Body"].read()
                    content_type = response.get(
                        "ContentType",
                        "application/octet-stream",
                    )
                finally:
                    response["Body"].close()

            else:
                response = self.client.get_object(
                    self.bucket,
                    object_name,
                )
                try:
                    data = response.read()
                    content_type = response.headers.get(
                        "Content-Type",
                        "application/octet-stream",
                    )
                finally:
                    response.close()

            return data, content_type

        except Exception as exc:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Could not download uploaded file",
            ) from exc

    def delete(self, object_name: str) -> None:
        try:
            if self.backend == "neon":
                self.client.delete_object(
                    Bucket=self.bucket,
                    Key=object_name,
                )
            else:
                self.client.remove_object(
                    self.bucket,
                    object_name,
                )

        except Exception as exc:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Could not delete uploaded file",
            ) from exc