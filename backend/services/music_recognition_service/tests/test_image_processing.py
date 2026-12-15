from io import BytesIO

import numpy as np
from PIL import Image

import app.services.image_processing_service as image_processing
from app.services.image_processing_service import ImageProcessingError, ImageProcessingService


def test_load_and_preprocess_png():
    buffer = BytesIO()
    Image.fromarray(np.full((200, 300), 255, dtype=np.uint8)).save(buffer, format="PNG")

    pages, temp = ImageProcessingService().load_and_preprocess(buffer.getvalue(), "score.png")
    try:
        assert len(pages) == 1
        assert pages[0].exists()
        with Image.open(pages[0]) as processed:
            assert processed.size == (900, 600)
    finally:
        temp.cleanup()


def test_reject_empty_file():
    try:
        ImageProcessingService().load_and_preprocess(b"", "score.jpg")
        assert False, "Empty input should be rejected"
    except ImageProcessingError:
        pass


def test_reject_unsupported_format():
    try:
        ImageProcessingService().load_and_preprocess(b"not-a-score", "score.txt")
        assert False, "Unsupported input should be rejected"
    except ImageProcessingError:
        pass


def test_processes_every_page_of_pdf(monkeypatch):
    source_pages = [Image.new("RGB", (200, 300), "white") for _ in range(3)]
    monkeypatch.setattr(
        image_processing,
        "pdfinfo_from_bytes",
        lambda data: {"Pages": len(source_pages)},
    )

    def convert(data, **kwargs):
        assert kwargs["dpi"] == 300
        assert "first_page" not in kwargs
        assert "last_page" not in kwargs
        return source_pages

    monkeypatch.setattr(image_processing, "convert_from_bytes", convert)
    pages, temp = ImageProcessingService().load_and_preprocess(b"%PDF-test", "score.pdf")
    try:
        assert len(pages) == 3
        assert [page.name for page in pages] == [
            "processed-0001.png",
            "processed-0002.png",
            "processed-0003.png",
        ]
    finally:
        temp.cleanup()


def test_rejects_pdf_over_page_limit_before_conversion(monkeypatch):
    monkeypatch.setattr(image_processing.settings, "MAX_PDF_PAGE_COUNT", 2)
    monkeypatch.setattr(
        image_processing,
        "pdfinfo_from_bytes",
        lambda data: {"Pages": 3},
    )

    def convert(*args, **kwargs):
        raise AssertionError("PDF conversion should not start for an over-limit file")

    monkeypatch.setattr(image_processing, "convert_from_bytes", convert)
    try:
        ImageProcessingService().load_and_preprocess(b"%PDF-test", "score.pdf")
        assert False, "An over-limit PDF should be rejected"
    except ImageProcessingError as exc:
        assert "limit is 2" in str(exc)
