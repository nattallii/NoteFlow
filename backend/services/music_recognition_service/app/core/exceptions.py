from fastapi import HTTPException, status


def not_found(resource: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{resource} not found")


def forbidden(resource: str = "Resource") -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, f"{resource} access denied")
