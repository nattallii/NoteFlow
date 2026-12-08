from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.auth import RefreshRequest, Token, UserLogin, UserCreate
from app.db.session import get_db
from app.services.auth_service import login_user, register_user
from app.services.auth_service import refresh_user_tokens

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/login", response_model=Token)
async def login(payload: UserLogin, db: AsyncSession = Depends(get_db)):
    return await login_user(db, payload.email, payload.password)

@router.post("/register", response_model=Token)
async def register(payload: UserCreate, db: AsyncSession = Depends(get_db)):
    return await register_user(db,payload.username, payload.email, payload.password)


@router.post("/refresh", response_model=Token)
async def refresh(payload: RefreshRequest):
    return refresh_user_tokens(payload.refresh_token)


