from app.core.config import get_settings
from app.integrations import meta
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

SCOPES = [
    "instagram_basic",
    "instagram_content_publish",
    "pages_show_list",
    "pages_read_engagement",
]
IG_INSIGHTS = {"reach": "reach", "saved": "saves", "shares": "shares", "views": "views"}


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

    def publish(self, account: AccountInfo, token: TokenSet, req: PublishRequest) -> PublishResult:
        """Two-step container flow: create a media container from a public image URL, then
        publish it. An unpublished container is harmless, so a retry cannot double-post."""
        if not req.media or not req.media[0].public_url:
            raise AdapterError(
                "Instagram needs an image with a public URL (set PUBLIC_MEDIA_BASE_URL).", True
            )
        auth = {"access_token": token.access_token}
        with http(60) as c:
            container = check(
                c.post(
                    meta.graph(f"{account.external_id}/media"),
                    data={"image_url": req.media[0].public_url, "caption": req.text, **auth},
                ),
                "Instagram container creation",
            )
            cid = container.get("id")
            if not cid:
                raise AdapterError("Instagram returned no container id", permanent=True)
            pub = check(
                c.post(
                    meta.graph(f"{account.external_id}/media_publish"),
                    data={"creation_id": cid, **auth},
                ),
                "Instagram publish",
            )
        if not pub.get("id"):
            raise AdapterError("Instagram published but returned no media id", permanent=True)
        return PublishResult(ids=[str(pub["id"])], url="", raw="HTTP 200")

    def fetch_account_stats(self, account: AccountInfo, token: TokenSet) -> MetricsResult:
        with http() as c:
            data = check(
                c.get(
                    meta.graph(account.external_id),
                    params={
                        "fields": "followers_count,media_count",
                        "access_token": token.access_token,
                    },
                ),
                "Instagram account stats",
            )
        if "followers_count" in data:
            return MetricsResult(available={"followers": float(data["followers_count"])})
        return MetricsResult(unavailable={"followers": "unsupported"})

    def fetch_post_metrics(
        self, account: AccountInfo, token: TokenSet, post_id: str
    ) -> MetricsResult:
        """Instagram reports `views` and `reach`; it has no `impressions` for new media, and
        views are not the same measurement as impressions, so they are kept separate."""
        out = MetricsResult(
            unavailable={"impressions": "unsupported", "link_clicks": "unsupported"}
        )
        tok = token.access_token
        with http() as c:
            r = c.get(
                meta.graph(post_id),
                params={"fields": "like_count,comments_count", "access_token": tok},
            )
            if r.status_code in (401, 403):
                out.unavailable.update({"likes": "permission", "comments": "permission"})
            else:
                d = check(r, "Instagram media")
                for key, name in (("like_count", "likes"), ("comments_count", "comments")):
                    if key in d:
                        out.available[name] = float(d[key])
                    else:
                        out.unavailable[name] = "unsupported"  # e.g. likes hidden by the owner
            for api_metric, name in IG_INSIGHTS.items():
                val, why = meta._insight(c, post_id, api_metric, tok)
                if val is None:
                    out.unavailable[name] = why or "unsupported"
                else:
                    out.available[name] = val
        return out
