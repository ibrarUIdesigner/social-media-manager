"""Single interface every platform adapter implements (official APIs only).

Phase 2 covers connection and health. publish / fetch_metrics / fetch_comments are added to
this protocol in the phases that need them (publishing, analytics, engagement)."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

import httpx


class AdapterError(Exception):
    """Platform call failed. `permanent=True` means retrying will not help (bad scope, revoked)."""

    def __init__(self, message: str, permanent: bool = False) -> None:
        super().__init__(message)
        self.permanent = permanent


@dataclass
class TokenSet:
    access_token: str
    refresh_token: str | None = None
    expires_at: datetime | None = None
    scopes: list[str] = field(default_factory=list)


@dataclass
class AccountInfo:
    external_id: str
    handle: str
    display_name: str
    capabilities: dict = field(default_factory=dict)
    # Meta returns a separate token per Page; others reuse the user token.
    token: TokenSet | None = None


class PlatformAdapter(Protocol):
    platform: str
    label: str
    uses_pkce: bool
    env_vars: tuple[str, ...]  # shown to the user when the platform is not configured

    def is_configured(self) -> bool: ...
    def auth_url(self, state: str, redirect_uri: str, code_challenge: str | None) -> str: ...
    def exchange_code(
        self, code: str, redirect_uri: str, code_verifier: str | None
    ) -> TokenSet: ...
    def refresh(self, token: TokenSet) -> TokenSet: ...
    def list_accounts(self, token: TokenSet) -> list[AccountInfo]: ...
    def verify(self, account: AccountInfo, token: TokenSet) -> None: ...


# Tests replace this to serve recorded fixtures through httpx.MockTransport.
_transport: httpx.BaseTransport | None = None


def set_transport(t: httpx.BaseTransport | None) -> None:
    global _transport
    _transport = t


def http() -> httpx.Client:
    return httpx.Client(timeout=15, transport=_transport)


def check(resp: httpx.Response, what: str) -> dict:
    """Turn HTTP errors into AdapterError without ever including tokens in the message."""
    if resp.status_code >= 400:
        permanent = resp.status_code in (400, 401, 403)
        raise AdapterError(f"{what} failed (HTTP {resp.status_code})", permanent=permanent)
    try:
        return resp.json()
    except ValueError as exc:
        raise AdapterError(f"{what} returned a non-JSON response") from exc
