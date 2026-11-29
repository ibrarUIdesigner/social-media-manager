from urllib.parse import quote

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.config import get_settings
from app.core.crypto import CryptoNotConfigured, _key
from app.core.db import get_db
from app.core.security import decode_access_token
from app.integrations.registry import PLATFORMS, get_adapter
from app.models import AccountToken, SocialAccount, User, Workspace
from app.schemas import (
    ConnectOut,
    FallbackIn,
    PageProfileIn,
    PlatformOut,
    PlatformsOut,
    SocialAccountOut,
)
from app.services import accounts as svc
from app.services.workspaces import audit

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_protect)], tags=["accounts"])
callback_router = APIRouter(prefix="/api/oauth", tags=["accounts"])


def _crypto_ready() -> bool:
    try:
        _key()
        return True
    except (CryptoNotConfigured, ValueError):
        return False


@router.get("/platforms", response_model=PlatformsOut)
def platforms(_: User = Depends(current_user)):
    out = []
    for p in PLATFORMS:
        a = get_adapter(p)
        out.append(
            PlatformOut(
                platform=p, label=a.label, configured=a.is_configured(), env_vars=list(a.env_vars)
            )
        )
    return PlatformsOut(platforms=out, encryption_ready=_crypto_ready())


@router.get("/accounts", response_model=list[SocialAccountOut])
def list_accounts(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    return list(
        db.scalars(
            select(SocialAccount)
            .where(SocialAccount.workspace_id == ws.id)
            .order_by(SocialAccount.created_at)
        )
    )


@router.post("/accounts/{platform}/connect", response_model=ConnectOut)
def connect(
    platform: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if platform not in PLATFORMS:
        raise HTTPException(404, "Unknown platform")
    try:
        return ConnectOut(auth_url=svc.start_connect(db, user, ws, platform))
    except (svc.ConnectError, CryptoNotConfigured) as exc:
        raise HTTPException(409, str(exc)) from exc


@router.post("/accounts-fallback", response_model=SocialAccountOut, status_code=201)
def fallback(
    body: FallbackIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        return svc.add_fallback(db, user, ws, body.platform, body.handle)
    except svc.ConnectError as exc:
        raise HTTPException(409, str(exc)) from exc


def _owned(db: Session, ws: Workspace, account_id: str) -> SocialAccount:
    a = db.scalar(
        select(SocialAccount).where(
            SocialAccount.id == account_id, SocialAccount.workspace_id == ws.id
        )
    )
    if not a:
        raise HTTPException(404, "Account not found")
    return a


@router.post("/accounts/{account_id}/check", response_model=SocialAccountOut)
def check(
    account_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        return svc.check_account(db, user, _owned(db, ws, account_id))
    except CryptoNotConfigured as exc:
        raise HTTPException(409, str(exc)) from exc


@router.post("/accounts/{account_id}/disconnect", response_model=SocialAccountOut)
def disconnect(
    account_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return svc.disconnect(db, user, _owned(db, ws, account_id))


@router.put("/accounts/{account_id}/profile", response_model=SocialAccountOut)
def save_profile(
    account_id: str,
    body: PageProfileIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """What this page is about, written by the owner. Used to tailor Studio ideas and drafts."""
    a = _owned(db, ws, account_id)
    a.audience = body.audience.strip()
    a.focus = body.focus.strip()
    a.visual_style = body.visual_style.strip()
    a.brand_colors = list(body.brand_colors)
    seen: list[str] = []
    for p in body.pillars:
        p = p.strip()[:120]
        if p and p.lower() not in {x.lower() for x in seen}:
            seen.append(p)
    a.pillars = seen
    audit(db, user, ws.id, "account.profile", "social_account", a.id)
    db.commit()
    return a


@router.delete("/accounts/{account_id}", status_code=204)
def remove(
    account_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    a = _owned(db, ws, account_id)
    if a.status not in ("disconnected", "fallback"):
        raise HTTPException(409, "Disconnect the account before removing it.")
    tok = db.scalar(select(AccountToken).where(AccountToken.social_account_id == a.id))
    if tok:
        db.delete(tok)
    audit(db, user, ws.id, "account.remove", "social_account", a.id)
    db.delete(a)
    db.commit()


@callback_router.get("/{platform}/callback")
def oauth_callback(
    platform: str,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    error_message: str | None = Query(default=None),
    error_description: str | None = Query(default=None),
    db: Session = Depends(get_db),
    bp_access: str | None = Cookie(default=None),
):
    """Browser lands here from the platform. The single-use state record, tied to the
    logged-in user and workspace, is what authorises the exchange."""
    base = get_settings().frontend_origin.rstrip("/")

    def back(**q: str) -> RedirectResponse:
        qs = "&".join(f"{k}={quote(v)}" for k, v in q.items())
        return RedirectResponse(f"{base}/accounts?{qs}", status_code=302)

    uid = decode_access_token(bp_access) if bp_access else None
    user = db.get(User, uid) if uid else None
    if user is None:
        return RedirectResponse(f"{base}/login", status_code=302)
    if platform not in PLATFORMS:
        return back(error="Unknown platform")
    reason = error_message or error_description
    if error or reason or not code or not state:
        # The platform's own explanation (not a secret) makes setup problems diagnosable.
        detail = f" Platform said: {reason[:200]}" if reason else ""
        return back(error=f"The platform did not grant access. Nothing was connected.{detail}")
    try:
        saved = svc.complete_callback(db, platform, code, state, user)
    except (svc.ConnectError, CryptoNotConfigured) as exc:
        return back(error=str(exc))
    return back(connected=str(len(saved)), platform=platform)
