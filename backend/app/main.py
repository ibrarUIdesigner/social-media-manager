from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import accounts, auth, studio, workspaces
from app.core.config import get_settings

app = FastAPI(title="BrandPilot API", version="0.1.0")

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
app.include_router(studio.router)


@app.get("/api/health", tags=["health"])
def health() -> dict:
    return {"status": "ok"}
