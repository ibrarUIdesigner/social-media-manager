import hmac
import time
from collections import defaultdict, deque

from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import decode_access_token
from app.models import User, Workspace

ACCESS_COOKIE = "bp_access"
REFRESH_COOKIE = "bp_refresh"
CSRF_COOKIE = "bp_csrf"


def csrf_protect(request: Request) -> None:
    """Double-submit CSRF check for state-changing requests."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    cookie = request.cookies.get(CSRF_COOKIE, "")
    header = request.headers.get("x-csrf-token", "")
    if not cookie or not hmac.compare_digest(cookie, header):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "CSRF token missing or invalid")


def current_user(
    db: Session = Depends(get_db), bp_access: str | None = Cookie(default=None)
) -> User:
    uid = decode_access_token(bp_access) if bp_access else None
    user = db.get(User, uid) if uid else None
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    return user


def current_workspace(
    x_workspace_id: str = Header(),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> Workspace:
    """Data-isolation dependency: every workspace-scoped route goes through this."""
    ws = db.scalar(
        select(Workspace).where(Workspace.id == x_workspace_id, Workspace.owner_id == user.id)
    )
    if not ws:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workspace not found")
    return ws


_hits: dict[str, deque[float]] = defaultdict(deque)


def rate_limit(limit: int = 10, window: int = 60):
    def dep(request: Request) -> None:
        key = f"{request.client.host if request.client else '?'}:{request.url.path}"
        now = time.monotonic()
        q = _hits[key]
        while q and now - q[0] > window:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Wait a minute."
            )
        q.append(now)

    return dep
