import re
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from app.core.config import get_settings
from app.integrations.base import (
    AccountInfo,
    AdapterError,
    InboxFetch,
    MetricsResult,
    PublishRequest,
    PublishResult,
    ReplyResult,
    ReplyTarget,
    TokenSet,
    check,
    http,
)

AUTH = "https://www.linkedin.com/oauth/v2/authorization"
TOKEN = "https://www.linkedin.com/oauth/v2/accessToken"
USERINFO = "https://api.linkedin.com/v2/userinfo"
SCOPES = ["openid", "profile", "w_member_social"]
API = "https://api.linkedin.com/rest"
API_VERSION = "202411"  # YYYYMM; LinkedIn retires old versions, so keep this current


def escape_little_text(text: str) -> str:
    """The Posts API commentary field treats these characters as markup."""
    return re.sub(r"([\\|{}@\[\]()<>*_~])", r"\\\1", text)


class LinkedInAdapter:
    platform = "linkedin"
    label = "LinkedIn"
    uses_pkce = False
    env_vars = ("LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET")

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.linkedin_client_id and s.linkedin_client_secret)

    def auth_url(self, state: str, redirect_uri: str, code_challenge: str | None) -> str:
        q = {
            "response_type": "code",
            "client_id": get_settings().linkedin_client_id,
            "redirect_uri": redirect_uri,
            "state": state,
            "scope": " ".join(SCOPES),
        }
        return f"{AUTH}?{urlencode(q)}"

    def _tokens(self, data: dict, fallback_refresh: str | None = None) -> TokenSet:
        if "access_token" not in data:
            raise AdapterError("LinkedIn token response had no access_token", permanent=True)
        exp = data.get("expires_in")
        return TokenSet(
            access_token=data["access_token"],
            # Refresh tokens are only issued to approved partner programmes.
            refresh_token=data.get("refresh_token", fallback_refresh),
            expires_at=datetime.now(UTC) + timedelta(seconds=int(exp)) if exp else None,
            scopes=(data.get("scope") or " ".join(SCOPES)).replace(",", " ").split(),
        )

    def exchange_code(self, code: str, redirect_uri: str, code_verifier: str | None) -> TokenSet:
        s = get_settings()
        with http() as c:
            r = c.post(
                TOKEN,
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "client_id": s.linkedin_client_id,
                    "client_secret": s.linkedin_client_secret,
                },
            )
        return self._tokens(check(r, "LinkedIn token exchange"))

    def refresh(self, token: TokenSet) -> TokenSet:
        if not token.refresh_token:
            raise AdapterError("LinkedIn issued no refresh token; reconnect required", True)
        s = get_settings()
        with http() as c:
            r = c.post(
                TOKEN,
                data={
                    "grant_type": "refresh_token",
                    "refresh_token": token.refresh_token,
                    "client_id": s.linkedin_client_id,
                    "client_secret": s.linkedin_client_secret,
                },
            )
        return self._tokens(check(r, "LinkedIn token refresh"), token.refresh_token)

    def _me(self, token: TokenSet) -> dict:
        with http() as c:
            r = c.get(USERINFO, headers={"Authorization": f"Bearer {token.access_token}"})
        return check(r, "LinkedIn profile lookup")

    def list_accounts(self, token: TokenSet) -> list[AccountInfo]:
        me = self._me(token)
        return [
            AccountInfo(
                external_id=str(me["sub"]),
                handle=me.get("name", ""),
                display_name=me.get("name", ""),
                capabilities={
                    "can_publish": "w_member_social" in token.scopes,
                    "analytics": "unknown",  # analytics scopes need separate LinkedIn approval
                    "profile_type": "member",
                },
            )
        ]

    def verify(self, account: AccountInfo, token: TokenSet) -> None:
        self._me(token)

    def _headers(self, token: TokenSet) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {token.access_token}",
            "LinkedIn-Version": API_VERSION,
            "X-Restli-Protocol-Version": "2.0.0",
        }

    def publish(self, account: AccountInfo, token: TokenSet, req: PublishRequest) -> PublishResult:
        author = f"urn:li:person:{account.external_id}"
        body: dict = {
            "author": author,
            "commentary": escape_little_text(req.text),
            "visibility": "PUBLIC",
            "distribution": {
                "feedDistribution": "MAIN_FEED",
                "targetEntities": [],
                "thirdPartyDistributionChannels": [],
            },
            "lifecycleState": "PUBLISHED",
            "isReshareDisabledByAuthor": False,
        }
        h = self._headers(token)
        with http(60) as c:
            if req.media:
                m = req.media[0]
                init = check(
                    c.post(
                        f"{API}/images?action=initializeUpload",
                        headers=h,
                        json={"initializeUploadRequest": {"owner": author}},
                    ),
                    "LinkedIn image upload init",
                ).get("value", {})
                if "uploadUrl" not in init or "image" not in init:
                    raise AdapterError("LinkedIn upload init returned no upload URL", True)
                up = c.put(init["uploadUrl"], headers=h, content=m.data)
                if up.status_code >= 400:
                    raise AdapterError(
                        f"LinkedIn image upload failed (HTTP {up.status_code})",
                        permanent=up.status_code < 500,
                        status_code=up.status_code,
                    )
                body["content"] = {"media": {"id": init["image"], "altText": m.alt}}
            r = c.post(f"{API}/posts", headers=h, json=body)
        if r.status_code >= 400:
            check(r, "LinkedIn publish")
        post_id = r.headers.get("x-restli-id", "")
        if not post_id:
            raise AdapterError("LinkedIn accepted the post but returned no id", permanent=True)
        return PublishResult(
            ids=[post_id],
            url=f"https://www.linkedin.com/feed/update/{post_id}/",
            raw=f"HTTP {r.status_code}",
        )

    def fetch_account_stats(self, account: AccountInfo, token: TokenSet) -> MetricsResult:
        # Follower and post analytics need LinkedIn's Community Management / member analytics
        # products, which require separate approval. We do not call restricted endpoints.
        return MetricsResult(unavailable={"followers": "permission"})

    def fetch_post_metrics(
        self, account: AccountInfo, token: TokenSet, post_id: str
    ) -> MetricsResult:
        return MetricsResult(
            unavailable={
                m: "permission"
                for m in ("impressions", "reach", "likes", "comments", "shares", "link_clicks")
            }
        )

    read_scopes: tuple[str, ...] = ()
    reply_scopes: tuple[str, ...] = ()

    def fetch_inbox(
        self, account: AccountInfo, token: TokenSet, post_ids: list[str], cursor: str
    ) -> InboxFetch:
        # Reading comments needs LinkedIn's Community Management API, which requires separate
        # approval. We do not call restricted endpoints.
        return InboxFetch(
            unavailable="permission",
            detail="LinkedIn comments need Community Management API approval.",
        )

    def reply(
        self, account: AccountInfo, token: TokenSet, target: ReplyTarget, text: str
    ) -> ReplyResult:
        raise AdapterError(
            "Replying on LinkedIn needs Community Management API approval. Reply on LinkedIn "
            "yourself, then mark it as sent here.",
            permanent=True,
        )
