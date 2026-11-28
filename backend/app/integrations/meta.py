"""Shared Meta (Facebook + Instagram) OAuth and Graph helpers."""

from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from app.core.config import get_settings
from app.integrations.base import AdapterError, TokenSet, check, http


def graph(path: str) -> str:
    return f"https://graph.facebook.com/{get_settings().meta_graph_version}/{path.lstrip('/')}"


def dialog_url(scopes: list[str], state: str, redirect_uri: str) -> str:
    q = {
        "client_id": get_settings().meta_app_id,
        "redirect_uri": redirect_uri,
        "state": state,
        "scope": ",".join(scopes),
        "response_type": "code",
    }
    return (
        f"https://www.facebook.com/{get_settings().meta_graph_version}/dialog/oauth?{urlencode(q)}"
    )


def exchange(code: str, redirect_uri: str, scopes: list[str]) -> TokenSet:
    """Code -> short-lived user token -> long-lived user token (about 60 days)."""
    s = get_settings()
    with http() as c:
        short = check(
            c.get(
                graph("oauth/access_token"),
                params={
                    "client_id": s.meta_app_id,
                    "client_secret": s.meta_app_secret,
                    "redirect_uri": redirect_uri,
                    "code": code,
                },
            ),
            "Meta token exchange",
        )
        if "access_token" not in short:
            raise AdapterError("Meta token response had no access_token", permanent=True)
        long = check(
            c.get(
                graph("oauth/access_token"),
                params={
                    "grant_type": "fb_exchange_token",
                    "client_id": s.meta_app_id,
                    "client_secret": s.meta_app_secret,
                    "fb_exchange_token": short["access_token"],
                },
            ),
            "Meta long-lived token exchange",
        )
    exp = long.get("expires_in")
    return TokenSet(
        access_token=long.get("access_token", short["access_token"]),
        expires_at=datetime.now(UTC) + timedelta(seconds=int(exp)) if exp else None,
        scopes=scopes,
    )


def refresh(token: TokenSet) -> TokenSet:
    # Meta has no refresh token; long-lived tokens are renewed by the user reconnecting.
    raise AdapterError("Meta tokens cannot be refreshed silently; reconnect required", True)


def pages(token: TokenSet) -> list[dict]:
    with http() as c:
        data = check(
            c.get(
                graph("me/accounts"),
                params={
                    "fields": "id,name,access_token,instagram_business_account{id,username}",
                    "access_token": token.access_token,
                },
            ),
            "Meta Pages lookup",
        )
    found = data.get("data", [])
    if found:
        return found
    return _pages_from_granted_targets(token)


def _pages_from_granted_targets(token: TokenSet) -> list[dict]:
    """Pages owned by a Business Portfolio can be missing from me/accounts even when the user
    granted them. The token's granular scopes still list the granted Page ids, so look those up
    directly. Uses an app token only for debug_token; nothing here is logged."""
    s = get_settings()
    if not (s.meta_app_id and s.meta_app_secret):
        return []
    try:
        with http() as c:
            dbg = check(
                c.get(
                    graph("debug_token"),
                    params={
                        "input_token": token.access_token,
                        "access_token": f"{s.meta_app_id}|{s.meta_app_secret}",
                    },
                ),
                "Meta token inspection",
            )
            ids: list[str] = []
            for g in (dbg.get("data") or {}).get("granular_scopes") or []:
                if g.get("scope") in ("pages_show_list", "pages_manage_posts"):
                    ids += [str(i) for i in g.get("target_ids") or []]
            out: list[dict] = []
            for pid in dict.fromkeys(ids):
                node = c.get(
                    graph(pid),
                    params={
                        "fields": "id,name,access_token,instagram_business_account{id,username}",
                        "access_token": token.access_token,
                    },
                )
                if node.status_code == 200 and node.json().get("access_token"):
                    out.append(node.json())
    except AdapterError:
        return []
    return out


def verify_node(node_id: str, token: TokenSet) -> None:
    with http() as c:
        check(
            c.get(graph(node_id), params={"fields": "id", "access_token": token.access_token}),
            "Meta account check",
        )


def graph_error_code(resp) -> int | None:
    """Meta reports many failures as HTTP 400 with an error code in the body."""
    try:
        code = resp.json().get("error", {}).get("code")
    except ValueError:
        return None
    return int(code) if isinstance(code, int) else None


def is_permission_denied(resp) -> bool:
    """403, or Meta's 400 with code 10 / 200 (missing permission or feature access)."""
    return resp.status_code == 403 or (
        resp.status_code == 400 and graph_error_code(resp) in (10, 200)
    )


def raise_if_expired(resp) -> None:
    """Meta signals an expired or revoked token as 401, or as 400 with code 190."""
    if resp.status_code == 401 or (resp.status_code == 400 and graph_error_code(resp) == 190):
        raise AdapterError("The Meta token is no longer valid", permanent=True, status_code=401)


def _insight(c, node_id: str, metric: str, token: str) -> tuple[float | None, str | None]:
    """One insight metric. Returns (value, None) or (None, reason). Requested one at a time
    so a single deprecated or restricted metric cannot hide the others."""
    r = c.get(graph(f"{node_id}/insights"), params={"metric": metric, "access_token": token})
    raise_if_expired(r)
    if is_permission_denied(r):
        return None, "permission"
    if r.status_code in (400, 404):
        return None, "unsupported"  # metric retired or not offered for this post type
    data = check(r, "Meta insights").get("data") or []
    try:
        return float(data[0]["values"][0]["value"]), None
    except (IndexError, KeyError, TypeError, ValueError):
        return None, "not_yet_available"


def parse_time(value: str | None) -> datetime | None:
    """Graph timestamps look like 2026-11-28T10:00:00+0000."""
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("+0000", "+00:00").replace("Z", "+00:00"))
    except ValueError:
        return None
