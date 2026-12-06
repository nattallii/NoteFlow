import io
import pypdf
import pytest
from PIL import Image

from fastapi import UploadFile

from app.services.file_validation_service import validate_upload


@pytest.mark.asyncio
async def test_rejects_unsupported_extension():
    upload = UploadFile(filename="score.txt", file=io.BytesIO(b"not music"))
    with pytest.raises(Exception) as exc:
        await validate_upload(upload)
    assert exc.value.status_code == 415


@pytest.mark.asyncio
async def test_rejects_corrupted_image():
    upload = UploadFile(filename="score.jpg", file=io.BytesIO(b"\xff\xd8\xffcorrupt"))
    with pytest.raises(Exception) as exc:
        await validate_upload(upload)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_accepts_valid_png():
    image_data = io.BytesIO()
    Image.new("RGB", (10, 10), "white").save(image_data, format="PNG")
    upload = UploadFile(filename="score.png", file=io.BytesIO(image_data.getvalue()))

    data, mime_type, extension, page_count = await validate_upload(upload)

    assert data
    assert mime_type == "image/png"
    assert extension == ".png"
    assert page_count is None


@pytest.mark.asyncio
async def test_accepts_valid_pdf():
    pdf_data = io.BytesIO()
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=612, height=792)
    writer.write(pdf_data)
    upload = UploadFile(filename="score.pdf", file=io.BytesIO(pdf_data.getvalue()))

    data, mime_type, extension, page_count = await validate_upload(upload)

    assert data
    assert mime_type == "application/pdf"
    assert extension == ".pdf"
    assert page_count == 1
