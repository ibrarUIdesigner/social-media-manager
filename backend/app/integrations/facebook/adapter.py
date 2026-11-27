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

SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]
FB_INSIGHTS = {
    "post_impressions": "impressions",
    "post_impressions_unique": "reach",
    "post_clicks": "link_clicks",
}


class FacebookAdapter:
    platform = "facebook"
    label = "Facebook Page"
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
        """One account per Page. Facebook posts go to Pages only, never personal profiles."""
        out = []
        for p in meta.pages(token):
            out.append(
                AccountInfo(
                    external_id=str(p["id"]),
                    handle=p.get("name", ""),
                    display_name=p.get("name", ""),
                    capabilities={
                        "can_publish": "pages_manage_posts" in token.scopes,
                        "page": True,
                    },
                    token=TokenSet(
                        access_token=p["access_token"],
                        expires_at=token.expires_at,
                        scopes=token.scopes,
                    )
                    if p.get("access_token")
                    else token,
                )
            )
        return out

    def verify(self, account: AccountInfo, token: TokenSet) -> None:
        meta.verify_node(account.external_id, token)

    def publish(self, account: AccountInfo, token: TokenSet, req: PublishRequest) -> PublishResult:
        """Posts to the Page feed (text) or the Page photos edge (one image with caption)."""
        auth = {"access_token": token.access_token}
        with http(60) as c:
            if req.media:
                m = req.media[0]
                r = c.post(
                    meta.graph(f"{account.external_id}/photos"),
                    data={"caption": req.text, **auth},
                    files={"source": (m.name, m.data, m.mime)},
                )
            else:
                r = c.post(
                    meta.graph(f"{account.external_id}/feed"),
                    data={"message": req.text, **auth},
                )
        data = check(r, "Facebook publish")
        post_id = data.get("post_id") or data.get("id")
        if not post_id:
            raise AdapterError("Facebook accepted the post but returned no id", permanent=True)
        return PublishResult(
            ids=[str(post_id)], url=f"https://www.facebook.com/{post_id}", raw="HTTP 200"
        )

    def fetch_account_stats(self, account: AccountInfo, token: TokenSet) -> MetricsResult:
        with http() as c:
            data = check(
                c.get(
                    meta.graph(account.external_id),
                    params={
                        "fields": "followers_count,fan_count",
                        "access_token": token.access_token,
                    },
                ),
                "Facebook Page stats",
            )
        out = MetricsResult()
        if "followers_count" in data:
            out.available["followers"] = float(data["followers_count"])
        else:
            out.unavailable["followers"] = "unsupported"
        return out

    def fetch_post_metrics(
        self, account: AccountInfo, token: TokenSet, post_id: str
    ) -> MetricsResult:
        out = MetricsResult()
        tok = token.access_token
        with http() as c:
            r = c.get(
                meta.graph(post_id),
                params={
                    "fields": "reactions.summary(total_count).limit(0),"
                    "comments.summary(total_count).limit(0),shares",
                    "access_token": tok,
                },
            )
            if r.status_code in (401, 403):
                reason = "permission"
                out.unavailable.update({m: reason for m in ("reactions", "comments", "shares")})
            else:
                d = check(r, "Facebook post engagement")
                for key, name in (("reactions", "reactions"), ("comments", "comments")):
                    total = (d.get(key) or {}).get("summary", {}).get("total_count")
                    if total is None:
                        out.unavailable[name] = "unsupported"
                    else:
                        out.available[name] = float(total)
                # Facebook omits `shares` when a post has none, so absence means zero here.
                out.available["shares"] = float((d.get("shares") or {}).get("count", 0))
            for api_metric, name in FB_INSIGHTS.items():
                val, why = meta._insight(c, post_id, api_metric, tok)
                if val is None:
                    out.unavailable[name] = why or "unsupported"
                else:
                    out.available[name] = val
        return out
