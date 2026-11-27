from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from app.core.config import get_settings
from app.integrations.base import AccountInfo, AdapterError, TokenSet, check, http

AUTH = "https://www.linkedin.com/oauth/v2/authorization"
TOKEN = "https://www.linkedin.com/oauth/v2/accessToken"
USERINFO = "https://api.linkedin.com/v2/userinfo"
SCOPES = ["openid", "profile", "w_member_social"]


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
