import jwt
import hmac
from jwt import PyJWTError
from fastapi import Depends, HTTPException, Header, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from fastapi import Cookie

bearer = HTTPBearer(auto_error=False)


async def get_current_principal(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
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
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> int:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authorization token required")
    try:
        payload = jwt.decode(credentials.credentials, settings.JWT_SECRET, algorithms=[settings.JWT_ALG])
        if payload.get("type") != "access":
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "An access token is required")
        return int(payload["sub"])
    except (PyJWTError, KeyError, TypeError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")


def verify_internal_api_key(x_internal_api_key: str | None = Header(default=None)) -> None:
    if not settings.INTERNAL_API_KEY:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Internal API is not configured")
    if not x_internal_api_key or not hmac.compare_digest(x_internal_api_key, settings.INTERNAL_API_KEY):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid internal API key")
