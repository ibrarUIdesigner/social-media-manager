from app.core.config import get_settings
from app.integrations import meta
from app.integrations.base import (
    AccountInfo,
    AdapterError,
    InboundMessage,
    InboxFetch,
    MetricsResult,
    PageContent,
    PublishRequest,
    PublishResult,
    ReplyResult,
    ReplyTarget,
    TokenSet,
    check,
    http,
)

BASE_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"]
# Reading comments and reactions needs pages_read_user_content (verified live: Meta answers
# error 10 without it); replying needs pages_manage_engagement. Requested when
# META_REQUEST_ENGAGEMENT_SCOPES=true.
ENGAGEMENT_SCOPES = ["pages_read_user_content", "pages_manage_engagement"]


def scopes() -> list[str]:
    extra = ENGAGEMENT_SCOPES if get_settings().meta_request_engagement_scopes else []
    return BASE_SCOPES + extra


SCOPES = BASE_SCOPES
# Verified live: Meta rejects post_impressions / post_impressions_unique as invalid metrics.
# The current names are views (post_media_view) and unique viewers (post_total_media_view_unique).
# Views are not impressions, so impressions are reported as unsupported, never converted.
FB_INSIGHTS = {
    "post_media_view": "views",
    "post_total_media_view_unique": "reach",
    "post_clicks": "link_clicks",
}


class FacebookAdapter:
    platform = "facebook"
    label = "Facebook Page"
    uses_pkce = False
    env_vars = ("META_APP_ID", "META_APP_SECRET")
    read_scopes = ("pages_read_user_content",)
    reply_scopes = ("pages_manage_engagement",)

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.meta_app_id and s.meta_app_secret)

    def auth_url(self, state: str, redirect_uri: str, code_challenge: str | None) -> str:
        return meta.dialog_url(scopes(), state, redirect_uri)

    def exchange_code(self, code: str, redirect_uri: str, code_verifier: str | None) -> TokenSet:
        return meta.exchange(code, redirect_uri, scopes())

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

    def fetch_page_content(
        self, account: AccountInfo, token: TokenSet, limit: int = 30
    ) -> PageContent:
        """The Page's About text and its recent posts (Graph `/{page}` and `/{page}/posts`).
        Reading the feed needs pages_read_engagement, which is requested at connection time.
        Untested live: field names follow Meta's documentation."""
        out = PageContent()
        with http() as c:
            r = c.get(
                meta.graph(account.external_id),
                params={
                    "fields": "about,description,category,name",
                    "access_token": token.access_token,
                },
            )
            meta.raise_if_expired(r)
            if meta.is_permission_denied(r):
                out.unavailable = "permission"
                out.detail = (
                    "Facebook will not share this Page's details. Reconnect and approve page access."
                )
                return out
            info = check(r, "Facebook Page details")
            out.about = str(info.get("about") or "")
            out.description = str(info.get("description") or "")
            out.category = str(info.get("category") or "")
            r = c.get(
                meta.graph(f"{account.external_id}/posts"),
                params={
                    "fields": "id,message,created_time,permalink_url,status_type",
                    "limit": min(limit, 50),
                    "access_token": token.access_token,
                },
            )
            meta.raise_if_expired(r)
            if meta.is_permission_denied(r):
                out.unavailable = "permission"
                out.detail = (
                    "Facebook will not share this Page's posts. The connection needs the "
                    "pages_read_engagement permission."
                )
                return out
            for p in check(r, "Facebook Page posts").get("data", []):
                msg = str(p.get("message") or "").strip()
                if not msg:
                    continue  # photos and shares without text carry nothing to learn from
                out.posts.append(
                    {
                        "id": str(p.get("id", "")),
                        "message": msg[:2000],
                        "created_time": str(p.get("created_time") or ""),
                        "link": str(p.get("permalink_url") or ""),
                        "type": str(p.get("status_type") or ""),
                    }
                )
        return out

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
        out = MetricsResult(unavailable={"impressions": "unsupported"})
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
            meta.raise_if_expired(r)
            if meta.is_permission_denied(r):
                # Reactions and comments need pages_read_user_content. `shares` does not.
                out.unavailable.update({m: "permission" for m in ("reactions", "comments")})
                r2 = c.get(meta.graph(post_id), params={"fields": "shares", "access_token": tok})
                meta.raise_if_expired(r2)
                if meta.is_permission_denied(r2):
                    out.unavailable["shares"] = "permission"
                else:
                    d = check(r2, "Facebook post shares")
                    out.available["shares"] = float((d.get("shares") or {}).get("count", 0))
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

    def fetch_inbox(
        self, account: AccountInfo, token: TokenSet, post_ids: list[str], cursor: str
    ) -> InboxFetch:
        """Comments on the Page's own posts (those published through BrandPilot)."""
        out = InboxFetch(cursor=cursor)
        newest = meta.parse_time(cursor)
        with http() as c:
            for pid in post_ids:
                r = c.get(
                    meta.graph(f"{pid}/comments"),
                    params={
                        "fields": "id,message,from{id,name},created_time,parent{id}",
                        "filter": "stream",
                        "order": "reverse_chronological",
                        "limit": 50,
                        "access_token": token.access_token,
                    },
                )
                meta.raise_if_expired(r)
                if meta.is_permission_denied(r):
                    out.unavailable = "permission"
                    out.detail = (
                        "Facebook will not share comments yet. The connection needs the "
                        "pages_read_user_content permission (or Page Public Content Access)."
                    )
                    out.items = []
                    return out
                if r.status_code in (400, 404):
                    continue  # post deleted or not readable; skip it, keep the rest
                for cm in check(r, "Facebook comments").get("data", []):
                    frm = cm.get("from") or {}
                    if str(frm.get("id", "")) == account.external_id or not cm.get("message"):
                        continue  # our own replies are not inbox items
                    created = meta.parse_time(cm.get("created_time"))
                    out.items.append(
                        InboundMessage(
                            kind="comment",
                            external_id=str(cm["id"]),
                            parent_external_id=str((cm.get("parent") or {}).get("id") or pid),
                            author_id=str(frm.get("id", "")),
                            author_handle=frm.get("name", ""),
                            author_name=frm.get("name", ""),
                            body=cm["message"],
                            created_at=created,
                        )
                    )
                    if created and (newest is None or created > newest):
                        newest = created
        if newest:
            out.cursor = newest.isoformat()
        return out

    def reply(
        self, account: AccountInfo, token: TokenSet, target: ReplyTarget, text: str
    ) -> ReplyResult:
        with http() as c:
            data = check(
                c.post(
                    meta.graph(f"{target.external_id}/comments"),
                    data={"message": text, "access_token": token.access_token},
                ),
                "Facebook comment reply",
            )
        if not data.get("id"):
            raise AdapterError("Facebook accepted the reply but returned no id", permanent=True)
        return ReplyResult(id=str(data["id"]))
