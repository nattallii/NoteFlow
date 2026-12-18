from fastapi import APIRouter, Depends, Response, Cookie
from datetime import datetime, timezone, timedelta
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.auth import RefreshRequest, Token, UserLogin, UserCreate
from app.core.jwt import create_guest_token
from app.core.config import settings
import jwt
from jwt import PyJWTError
from app.db.session import get_db
from app.services.auth_service import login_user, register_user
from app.services.auth_service import refresh_user_tokens

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me")
async def get_current_account(
    response: Response,
    access_cookie: str | None = Cookie(default=None, alias="noteflow_access"),
    guest_cookie: str | None = Cookie(default=None, alias="noteflow_guest"),
):
    for token, cookie_name in (
        (access_cookie, "noteflow_access"),
        (guest_cookie, "noteflow_guest"),
    ):
        if not token:
            continue
        try:
            payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALG])
        except (PyJWTError, KeyError, TypeError, ValueError):
            response.delete_cookie(cookie_name, path="/")
            continue

        if payload.get("type") == "guest" and payload.get("sub"):
            return {
                "guest_session_id": str(payload["sub"]),
                "authenticated": False,
                "kind": "guest",
            }
        if payload.get("type") == "access":
            try:
                return {"user_id": int(payload["sub"]), "authenticated": True}
            except (KeyError, TypeError, ValueError):
                pass
        response.delete_cookie(cookie_name, path="/")
    return {"authenticated": False}


@router.post("/guest/session")
async def create_guest_session(response: Response):
    guest_token, session_id = create_guest_token()
    response.set_cookie(
        "noteflow_guest",
        guest_token,
        httponly=True,
        samesite="lax",
        secure=False,
        max_age=settings.GUEST_SESSION_EXPIRE_MINUTES * 60,
    )
    return {
        "guest_session_id": session_id,
        "token_type": "guest",
        "expires_at": (
            datetime.now(timezone.utc)
            + timedelta(minutes=settings.GUEST_SESSION_EXPIRE_MINUTES)
        ).isoformat(),
    }

@router.post("/login", response_model=Token)
async def login(payload: UserLogin, response: Response, db: AsyncSession = Depends(get_db)):
    tokens = await login_user(db, payload.email, payload.password)
    response.set_cookie(
        "noteflow_access",
        tokens["access_token"],
        httponly=True,
        samesite="lax",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return tokens

@router.post("/register", response_model=Token)
async def register(payload: UserCreate, response: Response, db: AsyncSession = Depends(get_db)):
    tokens = await register_user(db, payload.username, payload.email, payload.password)
    response.set_cookie(
        "noteflow_access",
        tokens["access_token"],
        httponly=True,
        samesite="lax",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return tokens


@router.post("/refresh", response_model=Token)
async def refresh(payload: RefreshRequest, response: Response):
    tokens = refresh_user_tokens(payload.refresh_token)
    response.set_cookie(
        "noteflow_access",
        tokens["access_token"],
        httponly=True,
        samesite="lax",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return tokens


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie("noteflow_access", path="/")
    response.delete_cookie("noteflow_guest", path="/")
    return {"logged_out": True}


