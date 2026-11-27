import base64
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from app.core.config import get_settings
from app.integrations.base import AccountInfo, AdapterError, TokenSet, check, http

AUTH = "https://x.com/i/oauth2/authorize"
TOKEN = "https://api.x.com/2/oauth2/token"
ME = "https://api.x.com/2/users/me"
SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access"]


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
