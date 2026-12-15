from uuid import UUID

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user_id
from app.db.session import get_db
from app.schemas.recognition import RecognitionRequestOut
from app.services.recognition_service import RecognitionService

router = APIRouter(tags=["recognition"])


@router.post("/files/{file_id}/recognition", response_model=RecognitionRequestOut, status_code=status.HTTP_201_CREATED)
async def create_recognition_request(
    file_id: UUID,
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await RecognitionService(db).create(file_id, user_id)


@router.get("/recognition/{request_id}", response_model=RecognitionRequestOut)
async def get_recognition_request(
    request_id: UUID,
    authorization: str = Header(..., alias="Authorization"),
    db: AsyncSession = Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    return await RecognitionService(db).get(request_id, user_id, authorization)
