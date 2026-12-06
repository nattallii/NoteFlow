import jwt
from jwt import PyJWTError
from fastapi import Depends, HTTPException, Header, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings

bearer = HTTPBearer(auto_error=False)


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
    if x_internal_api_key != settings.INTERNAL_API_KEY:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid internal API key")
