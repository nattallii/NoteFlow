from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import asyncio
from datetime import datetime, timezone
from sqlalchemy import select

from app.api.v1.router import router as v1_router

app = FastAPI(
    title="Music Project Service",
    description="Manages music projects, original sheet music files, and recognition request status.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


app.include_router(v1_router, prefix="/api/v1")


async def _cleanup_expired_guest_files():
    from app.db.session import AsyncSessionLocal
    from app.models.guest_uploaded_file import GuestUploadedFile
    from app.services.storage_service import StorageService

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(GuestUploadedFile).where(
                GuestUploadedFile.expires_at <= datetime.now(timezone.utc)
            )
        )
        records = list(result.scalars().all())
        storage = StorageService()
        for record in records:
            try:
                storage.delete(record.storage_path)
            except Exception:
                pass
            await db.delete(record)
        await db.commit()


async def _guest_cleanup_loop():
    while True:
        try:
            await _cleanup_expired_guest_files()
        except Exception:
            pass
        await asyncio.sleep(900)


@app.on_event("startup")
async def start_guest_cleanup():
    asyncio.create_task(_guest_cleanup_loop())


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/health/live")
def live():
    return {"status": "ok"}


@app.get("/health/ready")
def ready():
    return {"status": "ready"}
