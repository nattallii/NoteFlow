from pathlib import Path
from tempfile import TemporaryDirectory

import cv2
from pdf2image import convert_from_bytes, pdfinfo_from_bytes

from app.core.config import settings


class ImageProcessingError(Exception):
    pass


class ImageProcessingService:
    SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".pdf"}

    def load_and_preprocess(self, data: bytes, filename: str) -> tuple[list[Path], TemporaryDirectory]:
        extension = Path(filename).suffix.lower()
        if extension not in self.SUPPORTED_EXTENSIONS:
            raise ImageProcessingError("Unsupported input format")
        if len(data) > settings.MAX_INPUT_SIZE_BYTES:
            raise ImageProcessingError("Input file exceeds the configured size limit")
        if not data:
            raise ImageProcessingError("Input file is empty")

        temp = TemporaryDirectory(prefix="noteflow-")
        temp_path = Path(temp.name)

        try:
            if extension == ".pdf":
                try:
                    pdf_info = pdfinfo_from_bytes(data)
                    page_count = int(pdf_info.get("Pages", 0))
                except Exception as exc:
                    raise ImageProcessingError("PDF is corrupted or could not be read") from exc
                if page_count < 1:
                    raise ImageProcessingError("PDF contains no readable pages")
                if page_count > settings.MAX_PDF_PAGE_COUNT:
                    raise ImageProcessingError(
                        f"PDF contains {page_count} pages; the limit is "
                        f"{settings.MAX_PDF_PAGE_COUNT}"
                    )
                pages = convert_from_bytes(
                    data,
                    dpi=300,
                    fmt="png",
                    thread_count=1,
                )
                if len(pages) != page_count:
                    raise ImageProcessingError("PDF page conversion returned an incomplete result")
                images = []
                for index, page in enumerate(pages, start=1):
                    path = temp_path / f"page-{index:04d}.png"
                    page.save(path, "PNG")
                    images.append(path)
            else:
                path = temp_path / f"input{extension}"
                path.write_bytes(data)
                images = [path]

            processed = []
            for index, image_path in enumerate(images, start=1):
                image = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
                if image is None or image.size == 0:
                    raise ImageProcessingError("Corrupted or unreadable image")
                height, width = image.shape
                if height < 100 or width < 100:
                    raise ImageProcessingError("Image dimensions are too small")

                denoised = cv2.fastNlMeansDenoising(image, h=10)
                clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
                enhanced = clahe.apply(denoised)

                min_dimension = min(height, width)
                scale = min(3, max(1, (1800 + min_dimension - 1) // min_dimension))
                if scale > 1:
                    enhanced = cv2.resize(
                        enhanced,
                        None,
                        fx=scale,
                        fy=scale,
                        interpolation=cv2.INTER_CUBIC,
                    )

                output = temp_path / f"processed-{index:04d}.png"
                if not cv2.imwrite(str(output), enhanced):
                    raise ImageProcessingError("Could not write preprocessed image")
                processed.append(output)
            return processed, temp
        except Exception:
            temp.cleanup()
            raise
