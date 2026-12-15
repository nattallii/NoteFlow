import shutil
import subprocess
from pathlib import Path

from app.core.config import settings
from app.omr.base import OMREngine


class OMREngineError(Exception):
    pass


class AudiverisEngine(OMREngine):
    def is_available(self) -> bool:
        return shutil.which(settings.AUDIVERIS_BIN) is not None

    def get_engine_info(self) -> dict[str, str]:
        version = "unknown"
        if self.is_available():
            try:
                result = subprocess.run(
                    [settings.AUDIVERIS_BIN, "--version"],
                    capture_output=True,
                    text=True,
                    timeout=30,
                    check=False,
                )
                version = (result.stdout or result.stderr).strip().splitlines()[0][:64]
            except (subprocess.SubprocessError, IndexError):
                pass
        return {"engine_name": "Audiveris", "engine_version": version}

    def recognize(self, input_paths: list[Path], output_dir: Path) -> list[Path]:
        if not self.is_available():
            raise OMREngineError("Audiveris executable is not available")
        output_dir.mkdir(parents=True, exist_ok=True)
        results: list[Path] = []

        for index, input_path in enumerate(input_paths, start=1):
            page_dir = output_dir / f"page-{index:04d}"
            page_dir.mkdir(parents=True, exist_ok=True)
            command = [
                settings.AUDIVERIS_BIN,
                "-batch",
                "-export",
                "-output",
                str(page_dir),
                str(input_path),
            ]
            try:
                result = subprocess.run(
                    command,
                    capture_output=True,
                    text=True,
                    timeout=settings.OMR_TIMEOUT_SECONDS,
                    check=False,
                )
            except subprocess.TimeoutExpired as exc:
                raise OMREngineError("Audiveris exceeded the recognition timeout") from exc
            if result.returncode != 0:
                detail = (result.stderr or result.stdout or "unknown error").strip()
                raise OMREngineError(f"Audiveris failed: {detail[:500]}")

            candidates = (
                sorted(page_dir.rglob("*.musicxml"), key=lambda path: path.stat().st_mtime)
                + sorted(page_dir.rglob("*.mxl"), key=lambda path: path.stat().st_mtime)
                + sorted(
                    (
                        path for path in page_dir.rglob("*.xml")
                        if not path.name.lower().startswith("container")
                    ),
                    key=lambda path: path.stat().st_mtime,
                )
            )
            if not candidates:
                raise OMREngineError(
                    "Audiveris found no exportable score; check the scan quality and resolution"
                )
            results.append(candidates[-1])
        return results
