import base64
import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.crypto import decrypt, encrypt
from app.core.security import hash_token
from app.integrations.base import AccountInfo, AdapterError, TokenSet
from app.integrations.registry import get_adapter
from app.models import AccountToken, OAuthState, SocialAccount, User, Workspace
from app.services.workspaces import audit


class ConnectError(Exception):
    """User-presentable connection failure (never contains secrets)."""


def redirect_uri(platform: str) -> str:
    s = get_settings()
    base = (s.oauth_redirect_base or s.frontend_origin).rstrip("/")
    return f"{base}/api/oauth/{platform}/callback"


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def start_connect(db: Session, user: User, ws: Workspace, platform: str) -> str:
    adapter = get_adapter(platform)
    if not adapter.is_configured():
        raise ConnectError(f"{adapter.label} is not configured. Set {', '.join(adapter.env_vars)}.")
    state = secrets.token_urlsafe(32)
    verifier = challenge = None
    if adapter.uses_pkce:
        verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(verifier.encode()).digest()
        challenge = base64.urlsafe_b64encode(digest).decode().rstrip("=")
    db.add(
        OAuthState(
            state_hash=hash_token(state),
            user_id=user.id,
            workspace_id=ws.id,
            platform=platform,
            code_verifier_enc=encrypt(verifier) if verifier else None,
            expires_at=datetime.now(UTC) + timedelta(minutes=10),
        )
    )
    db.commit()
    return adapter.auth_url(state, redirect_uri(platform), challenge)


def _store_token(db: Session, account: SocialAccount, t: TokenSet) -> None:
    row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == account.id))
    if row is None:
        row = AccountToken(social_account_id=account.id, access_token_enc="")
        db.add(row)
    row.access_token_enc = encrypt(t.access_token)
    row.refresh_token_enc = encrypt(t.refresh_token) if t.refresh_token else None
    row.expires_at = t.expires_at
    row.scopes = t.scopes


def complete_callback(
    db: Session, platform: str, code: str, state: str, user: User
) -> list[SocialAccount]:
    row = db.scalar(select(OAuthState).where(OAuthState.state_hash == hash_token(state)))
    now = datetime.now(UTC)
    if (
        row is None
        or row.platform != platform
        or row.used_at is not None
        or _aware(row.expires_at) < now
        or row.user_id != user.id
    ):
        raise ConnectError("The connection attempt is invalid or expired. Please try again.")
    row.used_at = now  # single use, even if the exchange below fails
    db.commit()

    adapter = get_adapter(platform)
    verifier = decrypt(row.code_verifier_enc) if row.code_verifier_enc else None
    try:
        user_token = adapter.exchange_code(code, redirect_uri(platform), verifier)
        infos = adapter.list_accounts(user_token)
    except AdapterError as exc:
        raise ConnectError(str(exc)) from exc
    if not infos:
        hint = (
            " Instagram needs a Business or Creator account linked to a Facebook Page."
            if platform == "instagram"
            else " No eligible account was found."
        )
        raise ConnectError(f"{adapter.label} returned no accounts.{hint}")

    ws = db.get(Workspace, row.workspace_id)
    saved: list[SocialAccount] = []
    for info in infos:
        acct = db.scalar(
            select(SocialAccount).where(
                SocialAccount.workspace_id == ws.id,
                SocialAccount.platform == platform,
                SocialAccount.external_id == info.external_id,
            )
        )
        if acct is None:
            acct = SocialAccount(
                workspace_id=ws.id, platform=platform, external_id=info.external_id
            )
            db.add(acct)
            db.flush()
        acct.mode = "api"
        acct.handle = info.handle
        acct.display_name = info.display_name
        acct.capabilities = info.capabilities
        acct.status = "connected"
        acct.status_detail = ""
        acct.connected_at = now
        acct.last_checked_at = now
        _store_token(db, acct, info.token or user_token)
        audit(db, user, ws.id, "account.connect", "social_account", acct.id, {"platform": platform})
        saved.append(acct)
    db.commit()
    return saved


def add_fallback(
    db: Session, user: User, ws: Workspace, platform: str, handle: str
) -> SocialAccount:
    ext = f"fallback:{handle.strip().lower()}"
    existing = db.scalar(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id,
            SocialAccount.platform == platform,
            SocialAccount.external_id == ext,
        )
    )
    if existing:
        raise ConnectError("That fallback account already exists.")
    acct = SocialAccount(
        workspace_id=ws.id,
        platform=platform,
        mode="fallback",
        external_id=ext,
        handle=handle.strip(),
        display_name=handle.strip(),
        status="fallback",
        status_detail="Draft and export only. Nothing is published through the API.",
        capabilities={"can_publish": False, "export_only": True},
    )
    db.add(acct)
    db.flush()
    audit(
        db, user, ws.id, "account.fallback_add", "social_account", acct.id, {"platform": platform}
    )
    db.commit()
    return acct


def check_account(db: Session, user: User, acct: SocialAccount) -> SocialAccount:
    """Health check: renew token if due, verify with the platform, record status."""
    if acct.mode != "api" or acct.status == "disconnected":
        return acct
    adapter = get_adapter(acct.platform)
    row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == acct.id))
    now = datetime.now(UTC)
    acct.last_checked_at = now
    if row is None:
        acct.status, acct.status_detail = "expired", "No stored credentials. Reconnect."
        db.commit()
        return acct
    token = TokenSet(
        access_token=decrypt(row.access_token_enc),
        refresh_token=decrypt(row.refresh_token_enc) if row.refresh_token_enc else None,
        expires_at=_aware(row.expires_at),
        scopes=list(row.scopes or []),
    )
    try:
        if token.expires_at and token.expires_at < now + timedelta(minutes=5):
            token = adapter.refresh(token)
            _store_token(db, acct, token)
        adapter.verify(
            AccountInfo(acct.external_id, acct.handle, acct.display_name, acct.capabilities), token
        )
        acct.status, acct.status_detail = "connected", ""
    except AdapterError as exc:
        if exc.permanent:
            acct.status, acct.status_detail = "expired", f"{exc} Reconnect this account."
        else:
            acct.status, acct.status_detail = "error", f"{exc}. Will retry on the next check."
        audit(
            db,
            user,
            acct.workspace_id,
            "account.health_failed",
            "social_account",
            acct.id,
            {"status": acct.status},
        )
    db.commit()
    return acct


def disconnect(db: Session, user: User, acct: SocialAccount) -> SocialAccount:
    row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == acct.id))
    if row:
        db.delete(row)  # revoke our ability to publish: stored credentials are removed
    acct.status = "disconnected"
    acct.status_detail = "Disconnected by you. Credentials were deleted."
    audit(db, user, acct.workspace_id, "account.disconnect", "social_account", acct.id)
    db.commit()
    return acct
