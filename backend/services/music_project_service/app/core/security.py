from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from jwt import PyJWTError

from app.core.config import settings
from fastapi import Cookie

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_principal(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    guest_cookie: str | None = Cookie(default=None, alias="noteflow_guest"),
    access_cookie: str | None = Cookie(default=None, alias="noteflow_access"),
):
    token = credentials.credentials if credentials else access_cookie or guest_cookie
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authorization or guest session required")
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALG])
        token_type = payload.get("type")
        subject = str(payload.get("sub") or "")
        if token_type == "guest":
            return {"kind": "guest", "guest_session_id": subject}
        if token_type == "access":
            return {"kind": "user", "user_id": int(subject)}
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token type")
    except HTTPException:
        raise
    except (PyJWTError, KeyError, TypeError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")


async def get_current_user_id(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    access_cookie: str | None = Cookie(default=None, alias="noteflow_access"),
) -> int:
    token = credentials.credentials if credentials else access_cookie
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authorization token required",
        )
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALG],
        )
        if payload.get("type") != "access":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="An access token is required",
            )
        return int(payload["sub"])
    except (PyJWTError, KeyError, TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )
