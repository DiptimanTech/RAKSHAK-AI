
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings

# API router imports
from app.api.v1.health import router as health_router
from app.api.v1.news import router as news_router
from app.api.v1.auth import router as auth_router
from app.api.v1.admin import router as admin_router
from app.api.v1.chatbot import router as chatbot_router
from app.api.v1.family import router as family_router
from app.api.v1.files import router as files_router
from app.api.v1.ip_validation import router as ip_validation_router
from app.api.v1.protection_summary import router as protection_summary_router
from app.api.v1.heatmap import router as heatmap_router
from app.api.v1.organization import router as organization_router
from app.api.v1.org_management import router as org_management_router
from app.api.v1.qr import router as qr_router
from app.api.v1.scan import router as scan_router
from app.api.v1.support import router as support_router
from app.api.v1.support_team import router as support_team_router
from app.api.v1.threats import router as threats_router
from app.api.v1.police import router as police_router
from app.api.v1.sos import router as sos_router


app = FastAPI(
    title=settings.APP_NAME,
    description="AI-Powered Cyber Threat Detection and Awareness Platform",
    version="1.0.0"
)

MEDIA_ROOT = Path(__file__).resolve().parents[1] / "media"
MEDIA_ROOT.mkdir(parents=True, exist_ok=True)


# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL.rstrip("/")],
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Register API routers
API_PREFIX = "/api/v1"

app.include_router(health_router, prefix=API_PREFIX, tags=["System"])
app.include_router(news_router, prefix=API_PREFIX)

app.include_router(auth_router, prefix=API_PREFIX)
app.include_router(admin_router, prefix=API_PREFIX)
app.include_router(chatbot_router, prefix=API_PREFIX)
app.include_router(family_router, prefix=API_PREFIX)
app.include_router(files_router, prefix=API_PREFIX)
app.include_router(ip_validation_router, prefix=API_PREFIX)
app.include_router(protection_summary_router, prefix=API_PREFIX)
app.include_router(heatmap_router, prefix=API_PREFIX)
app.include_router(organization_router, prefix=API_PREFIX)
app.include_router(org_management_router, prefix=API_PREFIX)
app.include_router(qr_router, prefix=API_PREFIX)
app.include_router(scan_router, prefix=API_PREFIX)
app.include_router(support_router, prefix=API_PREFIX)
app.include_router(support_team_router, prefix=API_PREFIX)
app.include_router(threats_router, prefix=API_PREFIX)
app.include_router(police_router, prefix=API_PREFIX)
app.include_router(sos_router, prefix=API_PREFIX)

app.mount("/media", StaticFiles(directory=MEDIA_ROOT), name="media")


@app.get("/")
def root():
    return {
        "message": "Welcome to RAKSHAK AI",
        "status": "running",
        
    }
