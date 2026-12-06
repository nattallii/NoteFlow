from io import BytesIO

import numpy as np
from PIL import Image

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
