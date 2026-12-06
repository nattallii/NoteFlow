from fastapi import APIRouter

from app.api.v1.endpoints.projects import router as projects_router
from app.api.v1.endpoints.files import router as files_router
from app.api.v1.endpoints.recognition import router as recognition_router

router = APIRouter()
router.include_router(projects_router)
router.include_router(files_router)
router.include_router(recognition_router)
