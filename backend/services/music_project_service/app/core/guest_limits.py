import time
from collections import defaultdict

from fastapi import HTTPException, status

from app.core.config import settings


_guest_windows: dict[str, list[float]] = defaultdict(list)


def enforce_guest_rate_limit(principal: dict) -> None:
    if principal.get("kind") != "guest":
        return
    now = time.monotonic()
    window = settings.GUEST_RATE_LIMIT_WINDOW_SECONDS
    cutoff = now - window
    session_id = principal["guest_session_id"]
    timestamps = [value for value in _guest_windows[session_id] if value > cutoff]
    if len(timestamps) >= settings.GUEST_RATE_LIMIT_REQUESTS:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Guest request limit exceeded")
    timestamps.append(now)
    _guest_windows[session_id] = timestamps
