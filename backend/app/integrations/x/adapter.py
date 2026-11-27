import base64
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from app.core.config import get_settings
from app.integrations.base import (
    AccountInfo,
    AdapterError,
    MetricsResult,
    PublishRequest,
    PublishResult,
    TokenSet,
    check,
    http,
)

AUTH = "https://x.com/i/oauth2/authorize"
TOKEN = "https://api.x.com/2/oauth2/token"
ME = "https://api.x.com/2/users/me"
TWEETS = "https://api.x.com/2/tweets"
SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access"]
X_METRICS = {
    "impression_count": "impressions",
    "like_count": "likes",
    "reply_count": "replies",
    "retweet_count": "reposts",
    "quote_count": "quotes",
    "bookmark_count": "bookmarks",
}


class XAdapter:
    platform = "x"
    label = "X"
    uses_pkce = True
    env_vars = ("X_CLIENT_ID", "X_CLIENT_SECRET")

    def is_configured(self) -> bool:
        return bool(get_settings().x_client_id)

    def _basic(self) -> dict[str, str]:
        s = get_settings()
        if not s.x_client_secret:  # public client
            return {}
        raw = base64.b64encode(f"{s.x_client_id}:{s.x_client_secret}".encode()).decode()
        return {"Authorization": f"Basic {raw}"}

    def auth_url(self, state: str, redirect_uri: str, code_challenge: str | None) -> str:
        q = {
            "response_type": "code",
            "client_id": get_settings().x_client_id,
            "redirect_uri": redirect_uri,
            "scope": " ".join(SCOPES),
            "state": state,
            "code_challenge": code_challenge or "",
            "code_challenge_method": "S256",
        }
        return f"{AUTH}?{urlencode(q)}"

    def _tokens(self, data: dict) -> TokenSet:
        if "access_token" not in data:
            raise AdapterError("X token response had no access_token", permanent=True)
        exp = data.get("expires_in")
        return TokenSet(
            access_token=data["access_token"],
            refresh_token=data.get("refresh_token"),
            expires_at=datetime.now(UTC) + timedelta(seconds=int(exp)) if exp else None,
            scopes=(data.get("scope") or " ".join(SCOPES)).split(),
        )

    def exchange_code(self, code: str, redirect_uri: str, code_verifier: str | None) -> TokenSet:
        body = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "code_verifier": code_verifier or "",
            "client_id": get_settings().x_client_id,
        }
        with http() as c:
            r = c.post(TOKEN, data=body, headers=self._basic())
        return self._tokens(check(r, "X token exchange"))

    def refresh(self, token: TokenSet) -> TokenSet:
        if not token.refresh_token:
            raise AdapterError("X issued no refresh token; reconnect required", True)
        body = {
            "grant_type": "refresh_token",
            "refresh_token": token.refresh_token,
            "client_id": get_settings().x_client_id,
        }
        with http() as c:
            r = c.post(TOKEN, data=body, headers=self._basic())
        return self._tokens(check(r, "X token refresh"))

    def _me(self, token: TokenSet) -> dict:
        with http() as c:
            r = c.get(
                ME,
                params={"user.fields": "public_metrics,verified"},
                headers={"Authorization": f"Bearer {token.access_token}"},
            )
        return check(r, "X profile lookup").get("data", {})

    def list_accounts(self, token: TokenSet) -> list[AccountInfo]:
        me = self._me(token)
        if "id" not in me:
            raise AdapterError("X profile response had no user id", permanent=True)
        return [
            AccountInfo(
                external_id=str(me["id"]),
                handle=f"@{me.get('username', '')}",
                display_name=me.get("name", ""),
                capabilities={
                    "can_publish": "tweet.write" in token.scopes,
                    # Posting volume and metrics depend on the API tier the app is on.
                    "api_tier": "unknown",
                },
            )
        ]

    def verify(self, account: AccountInfo, token: TokenSet) -> None:
        self._me(token)

    def publish(self, account: AccountInfo, token: TokenSet, req: PublishRequest) -> PublishResult:
        """Single post or thread. Posts already published (resume_ids) are never re-posted."""
        if req.media:
            raise AdapterError("Image upload to X is not supported yet.", permanent=True)
        parts = [p.strip() for p in req.text.split("\n---\n") if p.strip()]
        ids = list(req.resume_ids)
        headers = {"Authorization": f"Bearer {token.access_token}"}
        with http() as c:
            for part in parts[len(ids) :]:
                payload: dict = {"text": part}
                if ids:
                    payload["reply"] = {"in_reply_to_tweet_id": ids[-1]}
                try:
                    data = check(c.post(TWEETS, headers=headers, json=payload), "X publish")
                    new_id = str(data["data"]["id"])
                except AdapterError as exc:
                    exc.progress = list(ids)
                    raise
                except (KeyError, TypeError) as exc:
                    raise AdapterError(
                        "X publish returned an unexpected response",
                        permanent=True,
                        progress=list(ids),
                    ) from exc
                ids.append(new_id)
        if not ids:
            raise AdapterError("Nothing to publish", permanent=True)
        return PublishResult(
            ids=ids,
            url=f"https://x.com/{account.handle.lstrip('@')}/status/{ids[0]}",
            raw=f"{len(ids)} post(s)",
        )

    def fetch_account_stats(self, account: AccountInfo, token: TokenSet) -> MetricsResult:
        me = self._me(token)
        pm = me.get("public_metrics") or {}
        if "followers_count" not in pm:
            return MetricsResult(unavailable={"followers": "unsupported"})
        return MetricsResult(available={"followers": float(pm["followers_count"])})

    def fetch_post_metrics(
        self, account: AccountInfo, token: TokenSet, post_id: str
    ) -> MetricsResult:
        """Metrics of the first post (for a thread, the opening post). Reach and link clicks
        are not in the public metrics, so they are reported as unsupported."""
        out = MetricsResult(unavailable={"reach": "unsupported", "link_clicks": "unsupported"})
        with http() as c:
            r = c.get(
                f"{TWEETS}/{post_id}",
                params={"tweet.fields": "public_metrics"},
                headers={"Authorization": f"Bearer {token.access_token}"},
            )
        if r.status_code == 403:  # the API tier does not allow reading post metrics
            out.unavailable.update({m: "tier" for m in X_METRICS.values()})
            return out
        pm = (check(r, "X metrics").get("data") or {}).get("public_metrics") or {}
        for api_name, name in X_METRICS.items():
            if api_name in pm:
                out.available[name] = float(pm[api_name])
            else:
                out.unavailable[name] = "unsupported"
        return out
