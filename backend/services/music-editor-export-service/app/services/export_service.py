import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path

from app.core.config import settings
from app.services.musicxml_service import MusicXMLService


class ExportError(RuntimeError):
    pass


class ExportService:
    @staticmethod
    def export_musicxml(musicxml: str, job_id: uuid.UUID) -> Path:
        ExportService._ensure_storage()
        path = Path(settings.EXPORT_STORAGE_DIR) / f"{job_id}.musicxml"
        path.write_text(
            MusicXMLService.validate(musicxml, require_notes=False),
            encoding="utf-8",
        )
        if path.stat().st_size == 0:
            raise ExportError("Generated MusicXML file is empty")
        return path

    @staticmethod
    def export_midi(musicxml: str, job_id: uuid.UUID) -> Path:
        ExportService._ensure_storage()
        score = MusicXMLService.parse(musicxml, require_notes=False)
        path = Path(settings.EXPORT_STORAGE_DIR) / f"{job_id}.mid"
        score.write("midi", fp=str(path))
        if path.stat().st_size == 0:
            raise ExportError("Generated MIDI file is empty")
        return path

    @staticmethod
    def export_pdf(musicxml: str, job_id: uuid.UUID) -> Path:
        ExportService._ensure_storage()
        binary = shutil.which(settings.MUSESCORE_BIN)
        if not binary:
            raise ExportError(
                f"MuseScore executable '{settings.MUSESCORE_BIN}' is not installed"
            )
        with tempfile.TemporaryDirectory() as tmp:
            xml_path = Path(tmp) / "score.musicxml"
            xml_path.write_text(
                MusicXMLService.validate(musicxml, require_notes=False),
                encoding="utf-8",
            )
            pdf_path = Path(settings.EXPORT_STORAGE_DIR) / f"{job_id}.pdf"
            try:
                result = subprocess.run(
                    [binary, "-o", str(pdf_path), str(xml_path)],
                    capture_output=True,
                    text=True,
                    timeout=180,
                    check=False,
                    env={**os.environ, "QT_QPA_PLATFORM": "offscreen"},
                )
            except subprocess.TimeoutExpired as exc:
                raise ExportError("MuseScore PDF conversion timed out") from exc
            if result.returncode != 0:
                detail = result.stderr.strip() or result.stdout.strip() or "unknown MuseScore error"
                raise ExportError(f"MuseScore PDF conversion failed: {detail}")
        if not pdf_path.is_file() or pdf_path.stat().st_size == 0:
            raise ExportError("MuseScore did not generate a PDF file")
        if pdf_path.read_bytes()[:5] != b"%PDF-":
            raise ExportError("Generated PDF is invalid")
        return pdf_path

    @staticmethod
    def _ensure_storage() -> None:
        Path(settings.STORAGE_DIR).mkdir(parents=True, exist_ok=True)
        Path(settings.EXPORT_STORAGE_DIR).mkdir(parents=True, exist_ok=True)
