import uuid
from pathlib import Path

from app.core.config import settings


class StorageService:
    def __init__(self, root: str | None = None):
        self.root = Path(root or settings.RESULT_STORAGE_DIR)
        self.root.mkdir(parents=True, exist_ok=True)

    def store(self, data: bytes, original_filename: str) -> tuple[str, str, int]:
        stem = Path(original_filename).stem or "score"
        result_filename = f"{stem}-{uuid.uuid4().hex}.musicxml"
        path = self.root / result_filename
        path.write_bytes(data)
        return str(path), result_filename, len(data)

    def delete_by_path(self, storage_path: str) -> None:
        path = Path(storage_path)
        if path.parent.resolve() == self.root.resolve():
            path.unlink(missing_ok=True)
