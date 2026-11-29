"""Single interface every platform adapter implements (official APIs only).

Phase 2 covers connection and health. publish / fetch_metrics / fetch_comments are added to
this protocol in the phases that need them (publishing, analytics, engagement)."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

import httpx


class AdapterError(Exception):
    """Platform call failed. `permanent=True` means retrying will not help (bad scope, revoked)."""

    def __init__(
        self,
        message: str,
        permanent: bool = False,
        status_code: int | None = None,
        retry_after: int | None = None,
        progress: list[str] | None = None,
    ) -> None:
        super().__init__(message)
        self.permanent = permanent
        self.status_code = status_code
        self.retry_after = retry_after  # seconds, from Retry-After when the platform sends it
        self.progress = progress or []  # ids already posted before the failure (threads)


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


@dataclass
class MediaPayload:
    data: bytes
    mime: str
    name: str
    alt: str = ""
    public_url: str | None = None  # Instagram only: URL the platform fetches the media from


@dataclass
class PublishRequest:
    text: str  # final text; X threads are posts separated by a "---" line
    media: list[MediaPayload] = field(default_factory=list)
    resume_ids: list[str] = field(default_factory=list)  # thread posts already published
    idempotency_key: str = ""


@dataclass
class PublishResult:
    ids: list[str]  # first id is the post (threads: all parts)
    url: str = ""
    raw: str = ""  # short, non-secret excerpt for the attempt log


@dataclass
class MetricsResult:
    """`available` holds only values the platform returned (a real 0 is kept as 0).
    `unavailable` maps a metric to why: permission | tier | unsupported | not_yet_available."""

    available: dict[str, float] = field(default_factory=dict)
    unavailable: dict[str, str] = field(default_factory=dict)


@dataclass
class InboundMessage:
    """One comment, mention or message addressed to the account."""

    kind: str  # comment | mention | message
    external_id: str
    parent_external_id: str  # the post (or comment) it is attached to; empty if none
    author_id: str
    author_handle: str
    author_name: str
    body: str
    created_at: datetime | None = None


@dataclass
class PageContent:
    """A Page's own description and recent posts, as the platform returns them. `unavailable`
    is set (permission | error) when the platform refuses; nothing is then guessed."""

    about: str = ""
    description: str = ""
    category: str = ""
    posts: list[dict] = field(default_factory=list)  # {id, message, created_time, link, type}
    unavailable: str = ""
    detail: str = ""


@dataclass
class InboxFetch:
    """`unavailable` is set (with a reason such as permission or tier) when the platform will
    not let us read engagement; items is then empty and nothing is guessed."""

    items: list[InboundMessage] = field(default_factory=list)
    cursor: str = ""
    unavailable: str = ""
    detail: str = ""


@dataclass
class ReplyTarget:
    kind: str
    external_id: str  # what we reply to (a comment id or tweet id)
    parent_external_id: str = ""


@dataclass
class ReplyResult:
    id: str


class PlatformAdapter(Protocol):
    platform: str
    label: str
    uses_pkce: bool
    env_vars: tuple[str, ...]  # shown to the user when the platform is not configured
    read_scopes: tuple[str, ...]  # OAuth scopes needed to read comments / mentions
    reply_scopes: tuple[str, ...]  # OAuth scopes needed to answer them

    def is_configured(self) -> bool: ...
    def auth_url(self, state: str, redirect_uri: str, code_challenge: str | None) -> str: ...
    def exchange_code(
        self, code: str, redirect_uri: str, code_verifier: str | None
    ) -> TokenSet: ...
    def refresh(self, token: TokenSet) -> TokenSet: ...
    def list_accounts(self, token: TokenSet) -> list[AccountInfo]: ...
    def verify(self, account: AccountInfo, token: TokenSet) -> None: ...
    def publish(
        self, account: AccountInfo, token: TokenSet, req: PublishRequest
    ) -> PublishResult: ...
    def fetch_account_stats(self, account: AccountInfo, token: TokenSet) -> MetricsResult: ...
    def fetch_post_metrics(
        self, account: AccountInfo, token: TokenSet, post_id: str
    ) -> MetricsResult: ...
    def fetch_inbox(
        self, account: AccountInfo, token: TokenSet, post_ids: list[str], cursor: str
    ) -> InboxFetch: ...
    def reply(
        self, account: AccountInfo, token: TokenSet, target: ReplyTarget, text: str
    ) -> ReplyResult: ...


# Tests replace this to serve recorded fixtures through httpx.MockTransport.
_transport: httpx.BaseTransport | None = None


def set_transport(t: httpx.BaseTransport | None) -> None:
    global _transport
    _transport = t


def http(timeout: float = 15) -> httpx.Client:
    return httpx.Client(timeout=timeout, transport=_transport)


def check(resp: httpx.Response, what: str) -> dict:
    """Turn HTTP errors into AdapterError without ever including tokens in the message."""
    if resp.status_code >= 400:
        permanent = resp.status_code in (400, 401, 403, 404, 422)
        ra = resp.headers.get("retry-after", "")
        raise AdapterError(
            f"{what} failed (HTTP {resp.status_code})",
            permanent=permanent,
            status_code=resp.status_code,
            retry_after=int(ra) if ra.isdigit() else None,
        )
    try:
        return resp.json()
    except ValueError as exc:
        raise AdapterError(f"{what} returned a non-JSON response") from exc
