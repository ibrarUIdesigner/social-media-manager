import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.config import get_settings
from app.core.crypto import CryptoNotConfigured, _key
from app.core.db import get_db
from app.integrations.base import http
from app.integrations.meta import graph
from app.models import User, Workspace
from app.services import platform_config as svc

router = APIRouter(
    prefix="/api/platform-config", dependencies=[Depends(csrf_protect)], tags=["accounts"]
)


class SaveIn(BaseModel):
    # Blank text values mean "keep what is stored"; only bools are always applied.
    values: dict[str, str | bool | None] = Field(default_factory=dict, max_length=10)


def _ready() -> bool:
    try:
        _key()
        return True
    except (CryptoNotConfigured, ValueError):
        return False


def _out(db: Session) -> dict:
    return {"encryption_ready": _ready(), "groups": svc.describe(db)}


@router.get("")
def read(_: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return _out(db)


@router.put("/{group}")
def save(
    group: str,
    body: SaveIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        svc.save(db, user, ws.id, group, body.values)
    except svc.ConfigError as exc:
        raise HTTPException(422, str(exc)) from exc
    return _out(db)


@router.delete("/{group}/{key}")
def clear(
    group: str,
    key: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Forget the value entered here; the .env value, if any, applies again."""
    if svc._GROUP_OF.get(key) != group:
        raise HTTPException(404, "Unknown setting")
    svc.clear(db, user, ws.id, key)
    return _out(db)


@router.post("/meta/verify")
def verify_meta(_: User = Depends(current_user)) -> dict:
    """Ask Meta whether the App ID and secret belong together. Sends only the app's own
    credentials to Meta's token endpoint; nothing about the user or their content."""
    s = get_settings()
    if not (s.meta_app_id and s.meta_app_secret):
        return {"ok": False, "message": "Enter the App ID and App secret first."}
    try:
        with http() as c:
            r = c.get(
                graph("oauth/access_token"),
                params={
                    "client_id": s.meta_app_id,
                    "client_secret": s.meta_app_secret,
                    "grant_type": "client_credentials",
                },
            )
    except httpx.HTTPError:
        return {
            "ok": False,
            "message": "Could not reach Meta. Check your connection and try again.",
        }
    if r.status_code == 200 and "access_token" in (r.json() if r.content else {}):
        return {"ok": True, "message": "Meta accepted this App ID and secret."}
    try:
        reason = r.json().get("error", {}).get("message", "")
    except ValueError:
        reason = ""
    return {"ok": False, "message": f"Meta rejected these credentials. {reason[:200]}".strip()}
