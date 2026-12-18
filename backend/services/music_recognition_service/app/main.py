from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import asyncio
from datetime import datetime, timezone
from sqlalchemy import select

from app.api.v1.router import v1_router

app = FastAPI(
    title="Music Recognition Service",
    description="Optical music recognition and MusicXML generation",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


app.include_router(v1_router, prefix="/api/v1")


async def _cleanup_expired_guest_tasks():
    from app.db.session import AsyncSessionLocal
    from app.models.recognition_task import RecognitionTask
    from app.services.storage_service import StorageService

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(RecognitionTask).where(
                RecognitionTask.guest_session_id.is_not(None),
                RecognitionTask.expires_at.is_not(None),
                RecognitionTask.expires_at <= datetime.now(timezone.utc),
            )
        )
        storage = StorageService()
        for task in result.scalars().all():
            if task.result:
                try:
                    storage.delete_by_path(task.result.musicxml_storage_path)
                except Exception:
                    pass
            await db.delete(task)
        await db.commit()


async def _guest_cleanup_loop():
    while True:
        try:
            await _cleanup_expired_guest_tasks()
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
