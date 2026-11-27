from app.core.config import get_settings
from app.integrations import meta
from app.integrations.base import AccountInfo, TokenSet

SCOPES = [
    "instagram_basic",
    "instagram_content_publish",
    "pages_show_list",
    "pages_read_engagement",
]


class InstagramAdapter:
    platform = "instagram"
    label = "Instagram"
    uses_pkce = False
    env_vars = ("META_APP_ID", "META_APP_SECRET")

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.meta_app_id and s.meta_app_secret)

    def auth_url(self, state: str, redirect_uri: str, code_challenge: str | None) -> str:
        return meta.dialog_url(SCOPES, state, redirect_uri)

    def exchange_code(self, code: str, redirect_uri: str, code_verifier: str | None) -> TokenSet:
        return meta.exchange(code, redirect_uri, SCOPES)

    def refresh(self, token: TokenSet) -> TokenSet:
        return meta.refresh(token)

    def list_accounts(self, token: TokenSet) -> list[AccountInfo]:
        """Instagram Business/Creator accounts linked to a Facebook Page. Pages without a
        linked Instagram account are skipped; the UI explains this requirement."""
        out = []
        for p in meta.pages(token):
            ig = p.get("instagram_business_account")
            if not ig:
                continue
            out.append(
                AccountInfo(
                    external_id=str(ig["id"]),
                    handle=f"@{ig.get('username', '')}",
                    display_name=ig.get("username", ""),
                    capabilities={
                        "can_publish": "instagram_content_publish" in token.scopes,
                        "media_required": True,  # every Instagram post needs an image or video
                        "linked_page_id": str(p["id"]),
                    },
                    token=TokenSet(
                        access_token=p.get("access_token", token.access_token),
                        expires_at=token.expires_at,
                        scopes=token.scopes,
                    ),
                )
            )
        return out

    def verify(self, account: AccountInfo, token: TokenSet) -> None:
        meta.verify_node(account.external_id, token)
