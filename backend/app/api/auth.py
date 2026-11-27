import logging
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import (
    ACCESS_COOKIE,
    CSRF_COOKIE,
    REFRESH_COOKIE,
    csrf_protect,
    current_user,
    rate_limit,
)
from app.core.config import get_settings
from app.core.db import get_db
from app.core.security import (
    create_access_token,
    hash_password,
    hash_token,
    new_opaque_token,
    verify_password,
)
from app.models import PasswordResetToken, RefreshToken, User
from app.schemas import ForgotIn, LoginIn, RegisterIn, ResetIn, UserOut
from app.services.workspaces import audit, create_workspace

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = logging.getLogger("brandpilot.auth")
_limit = Depends(rate_limit(10, 60))


def _issue_session(db: Session, resp: Response, user: User) -> None:
    s = get_settings()
    refresh = new_opaque_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_token(refresh),
            expires_at=datetime.now(UTC) + timedelta(days=s.refresh_token_days),
        )
    )
    common = {"secure": s.cookie_secure, "samesite": "lax"}
    resp.set_cookie(
        ACCESS_COOKIE,
        create_access_token(user.id),
        httponly=True,
        max_age=s.access_token_minutes * 60,
        path="/",
        **common,
    )
    resp.set_cookie(
        REFRESH_COOKIE,
        refresh,
        httponly=True,
        max_age=s.refresh_token_days * 86400,
        path="/api/auth",
        **common,
    )
    resp.set_cookie(
        CSRF_COOKIE,
        secrets.token_urlsafe(24),
        httponly=False,
        max_age=s.refresh_token_days * 86400,
        path="/",
        **common,
    )


def _clear(resp: Response) -> None:
    resp.delete_cookie(ACCESS_COOKIE, path="/")
    resp.delete_cookie(REFRESH_COOKIE, path="/api/auth")
    resp.delete_cookie(CSRF_COOKIE, path="/")


@router.post("/register", response_model=UserOut, status_code=201, dependencies=[_limit])
def register(body: RegisterIn, resp: Response, db: Session = Depends(get_db)) -> User:
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(
        email=email, password_hash=hash_password(body.password), display_name=body.display_name
    )
    db.add(user)
    db.flush()
    create_workspace(db, user, "personal", body.display_name, "UTC")
    audit(db, user, None, "user.register", "user", user.id)
    _issue_session(db, resp, user)
    db.commit()
    return user


@router.post("/login", response_model=UserOut, dependencies=[_limit])
def login(body: LoginIn, resp: Response, db: Session = Depends(get_db)) -> User:
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    _issue_session(db, resp, user)
    db.commit()
    return user


@router.post("/refresh", response_model=UserOut, dependencies=[Depends(csrf_protect)])
def refresh(
    resp: Response,
    db: Session = Depends(get_db),
    bp_refresh: str | None = Cookie(default=None),
) -> User:
    now = datetime.now(UTC)
    row = (
        db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(bp_refresh)))
        if bp_refresh
        else None
    )
    if row is None or row.revoked_at is not None:
        if row is not None:  # reuse of a rotated token: revoke the whole family
            for t in db.scalars(select(RefreshToken).where(RefreshToken.user_id == row.user_id)):
                t.revoked_at = t.revoked_at or now
            db.commit()
        _clear(resp)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    exp = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=UTC)
    user = db.get(User, row.user_id)
    if exp < now or not user or not user.is_active:
        _clear(resp)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    row.revoked_at = now
    _issue_session(db, resp, user)
    db.commit()
    return user


@router.post("/logout", status_code=204, dependencies=[Depends(csrf_protect)])
def logout(
    resp: Response, db: Session = Depends(get_db), bp_refresh: str | None = Cookie(default=None)
) -> None:
    if bp_refresh:
        row = db.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == hash_token(bp_refresh))
        )
        if row and not row.revoked_at:
            row.revoked_at = datetime.now(UTC)
            db.commit()
    _clear(resp)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> User:
    return user


@router.post("/forgot", status_code=202, dependencies=[_limit])
def forgot(body: ForgotIn, db: Session = Depends(get_db)) -> dict:
    # Same response whether or not the account exists (no user enumeration).
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user:
        token = new_opaque_token()
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(token),
                expires_at=datetime.now(UTC) + timedelta(hours=1),
            )
        )
        db.commit()
        s = get_settings()
        if s.dev_print_reset_links:  # dev only; no SMTP wired yet
            print(f"[DEV] Password reset link: {s.frontend_origin}/reset?token={token}")
    return {"detail": "If that email exists, a reset link has been sent."}


@router.post("/reset", status_code=204, dependencies=[_limit])
def reset(body: ResetIn, db: Session = Depends(get_db)) -> None:
    row = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(body.token))
    )
    now = datetime.now(UTC)
    exp = (
        row.expires_at.replace(tzinfo=UTC)
        if row and not row.expires_at.tzinfo
        else (row.expires_at if row else now)
    )
    if not row or row.used_at or exp < now:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Reset link is invalid or expired")
    user = db.get(User, row.user_id)
    user.password_hash = hash_password(body.password)
    row.used_at = now
    for t in db.scalars(select(RefreshToken).where(RefreshToken.user_id == user.id)):
        t.revoked_at = t.revoked_at or now
    audit(db, user, None, "user.password_reset", "user", user.id)
    db.commit()
