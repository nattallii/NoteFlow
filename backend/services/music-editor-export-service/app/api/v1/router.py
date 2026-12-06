from fastapi import APIRouter

from app.api.v1.endpoints import exports, scores, versions

router = APIRouter()
router.include_router(scores.router)
router.include_router(versions.router)
router.include_router(exports.router)
