from fastapi import APIRouter

from app.api.v1.endpoints.recognition import router

v1_router = APIRouter()
v1_router.include_router(router)
