from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    accounts,
    ai_config,
    analytics,
    auth,
    automation,
    inbox,
    leads,
    planner,
    platform_config,
    publishing,
    studio,
    workspaces,
)
from app.core.config import get_settings


@asynccontextmanager
async def lifespan(_: FastAPI):
    from app.core.db import SessionLocal
    from app.services.platform_config import reload_overrides
    from app.workers.scheduler import start_scheduler

    with SessionLocal() as db:  # credentials entered in the UI override .env
        try:
            reload_overrides(db)
        except Exception:  # table missing before migration: keep .env values
            pass
    sched = start_scheduler()  # None when SCHEDULER_ENABLED=false (tests)
    yield
    if sched:
        sched.shutdown(wait=False)


app = FastAPI(title="BrandPilot API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[get_settings().frontend_origin],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-CSRF-Token", "X-Workspace-Id"],
)

app.include_router(auth.router)
app.include_router(workspaces.router)
app.include_router(accounts.router)
app.include_router(accounts.callback_router)
app.include_router(platform_config.router)
app.include_router(planner.router)
app.include_router(ai_config.router)
app.include_router(studio.router)
app.include_router(publishing.router)
app.include_router(analytics.router)
app.include_router(inbox.router)
app.include_router(inbox.replies)
app.include_router(leads.router)
app.include_router(automation.router)
app.include_router(publishing.public_router)


@app.get("/api/health", tags=["health"])
def health() -> dict:
    return {"status": "ok"}
