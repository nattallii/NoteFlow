import shutil
from pathlib import Path

import cv2
import pytest
from music21 import converter

from app.core.config import settings
from app.omr.audiveris_engine import AudiverisEngine
from app.services.image_processing_service import ImageProcessingService
from app.services.musicxml_service import merge_musicxml, validate_musicxml

SHEET_IMAGE = Path(__file__).parent / "fixtures" / "recognition_score.png"


def test_preprocessing_preserves_staff_and_note_ink():
    pages, temporary = ImageProcessingService().load_and_preprocess(
        SHEET_IMAGE.read_bytes(),
        SHEET_IMAGE.name,
    )
    try:
        processed = cv2.imread(str(pages[0]), cv2.IMREAD_GRAYSCALE)
        assert processed is not None
        assert (processed < 100).sum() > 10_000
    finally:
        temporary.cleanup()


@pytest.mark.skipif(
    shutil.which(settings.AUDIVERIS_BIN) is None,
    reason="Audiveris is not installed in this test environment",
)
def test_real_audiveris_pipeline_recognizes_sheet_image(tmp_path):
    pages, temporary = ImageProcessingService().load_and_preprocess(
        SHEET_IMAGE.read_bytes(),
        SHEET_IMAGE.name,
    )
    try:
        outputs = AudiverisEngine().recognize(pages, tmp_path / "audiveris-output")
        merged = tmp_path / "result.musicxml"
        merge_musicxml(outputs, merged)
        summary = validate_musicxml(merged)
        score = converter.parse(str(merged), format="musicxml")
        pitches = [
            element.pitch.nameWithOctave
            for element in score.recurse().notes
            if hasattr(element, "pitch")
        ]

        assert summary["part_count"] >= 1
        assert summary["measure_count"] >= 1
        assert pitches == ["F4", "A4", "C5", "E5"]
    finally:
        temporary.cleanup()
