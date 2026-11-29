"""Analytics: sync, raw storage, gaps, KPIs, rankings and best times (platform APIs simulated)."""

import base64
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.integrations.base import set_transport
from app.models import (
    AccountStatRaw,
    ContentItem,
    KpiSnapshot,
    MetricGap,
    PostMetricRaw,
    PostVariant,
    SocialAccount,
    Workspace,
)
from app.services import analytics as an
from app.workers.scheduler import analytics_tick, start_scheduler
from tests.conftest import signup
from tests.test_publishing import mk_account, mk_variant, world

NET: dict = {}


def handler(req: httpx.Request) -> httpx.Response:
    host, path, q = req.url.host, req.url.path, req.url.params
    NET.setdefault("calls", []).append(str(req.url))
    if host == "api.x.com" and path == "/2/users/me":
        return httpx.Response(
            200,
            json={
                "data": {
                    "id": "x-1",
                    "username": "dev",
                    "public_metrics": {"followers_count": NET.get("x_followers", 1200)},
                }
            },
        )
    if host == "api.x.com" and path.startswith("/2/tweets/"):
        mode = NET.get("x_mode", "ok")
        if mode != "ok":
            return httpx.Response(
                int(mode), headers={"retry-after": "600"} if mode == "429" else {}, json={}
            )
        return httpx.Response(
            200,
            json={
                "data": {
                    "public_metrics": {
                        "impression_count": 1000,
                        "like_count": 30,
                        "reply_count": 5,
                        "retweet_count": 10,
                        "quote_count": 1,
                        "bookmark_count": 4,
                    }
                }
            },
        )
    if host == "graph.facebook.com":
        parts = path.strip("/").split("/")
        if parts[-1] == "insights":
            node, metric = parts[-2], q.get("metric")
            if node.startswith("fbpost"):
                table = {"post_media_view": 2000, "post_total_media_view_unique": 1500}
                if metric in table:
                    return httpx.Response(
                        200, json={"data": [{"values": [{"value": table[metric]}]}]}
                    )
                return httpx.Response(400, json={"error": {"message": "retired metric"}})
            table = {"reach": 700, "saved": 9, "shares": 3}
            if metric in table:
                return httpx.Response(200, json={"data": [{"values": [{"value": table[metric]}]}]})
            return httpx.Response(403, json={"error": {"message": "no permission"}})
        node = parts[-1]
        if node.startswith("fbpost") and NET.get("fb_perm"):
            # Meta answers 400 code 10 for reactions/comments without pages_read_user_content,
            # but still serves `shares` (verified live).
            if q.get("fields") == "shares":
                return httpx.Response(200, json={"id": node})
            return httpx.Response(400, json={"error": {"code": 10, "message": "(#10) no"}})
        if node.startswith("fbpost"):
            return httpx.Response(
                200,
                json={
                    "reactions": {"summary": {"total_count": 40}},
                    "comments": {"summary": {"total_count": 6}},
                },
            )
        if node.startswith("igmedia"):
            return httpx.Response(200, json={"like_count": 50, "comments_count": 4})
        if node.startswith("ext-facebook"):
            return httpx.Response(200, json={"followers_count": 500, "fan_count": 510})
        if node.startswith("ext-instagram"):
            return httpx.Response(200, json={"followers_count": 800, "media_count": 12})
    return httpx.Response(404, json={})


@pytest.fixture(autouse=True)
def net(monkeypatch):
    monkeypatch.setattr(
        get_settings(), "token_encryption_key", base64.urlsafe_b64encode(b"k" * 32).decode()
    )
    NET.clear()
    set_transport(httpx.MockTransport(handler))
    yield
    set_transport(None)


def published(ws_id, platform, acct_id, post_id, hours_ago, title="Post"):
    return mk_variant(
        ws_id,
        platform,
        title=title,
        status="published",
        social_account_id=acct_id,
        platform_post_id=post_id,
        published_at=datetime.now(UTC) - timedelta(hours=hours_ago),
        scheduled_for=datetime.now(UTC) - timedelta(hours=hours_ago),
    )


def ws_obj(db, wid):
    return db.get(Workspace, wid)


def full_world(client):
    hh, wid = world(client)
    ids = {p: mk_account(wid, p) for p in ("linkedin", "x", "facebook", "instagram")}
    posts = {
        "linkedin": published(wid, "linkedin", ids["linkedin"], "urn:li:share:1", 30),
        "x": published(wid, "x", ids["x"], "tw1", 30),
        "facebook": published(wid, "facebook", ids["facebook"], "fbpost_1", 30),
        "instagram": published(wid, "instagram", ids["instagram"], "igmedia_1", 30),
    }
    return hh, wid, ids, posts


def sync(wid, **kw):
    with SessionLocal() as db:
        return an.sync_workspace(db, ws_obj(db, wid), **kw)


def raw(vid):
    with SessionLocal() as db:
        return {
            r.metric_name: r.value
            for r in db.scalars(select(PostMetricRaw).where(PostMetricRaw.post_variant_id == vid))
        }


def gaps(vid):
    with SessionLocal() as db:
        return {
            g.metric_name: g.reason
            for g in db.scalars(select(MetricGap).where(MetricGap.post_variant_id == vid))
        }


def kpis(client, hh, days=30):
    r = client.get(f"/api/analytics/overview?days={days}", headers=hh).json()
    return {k["name"]: k for k in r["kpis"]}, r


# ================================================================== storage and gaps
def test_sync_stores_only_returned_metrics_and_records_reasons(client):
    hh, wid, ids, posts = full_world(client)
    s = sync(wid, force=True)
    assert s["accounts_synced"] == 4 and s["posts_synced"] == 4 and s["errors"] == []

    x = raw(posts["x"])
    assert x["impressions"] == 1000 and x["likes"] == 30 and x["bookmarks"] == 4
    assert "reach" not in x and gaps(posts["x"])["reach"] == "unsupported"

    fb = raw(posts["facebook"])
    assert fb["views"] == 2000 and fb["reach"] == 1500 and fb["reactions"] == 40
    # Meta retired impressions; views are a different measurement and are never relabelled
    assert "impressions" not in fb and gaps(posts["facebook"])["impressions"] == "unsupported"
    assert fb["shares"] == 0  # Facebook omits shares when none: a documented real zero
    assert "link_clicks" not in fb and gaps(posts["facebook"])["link_clicks"] == "unsupported"

    ig = raw(posts["instagram"])
    assert ig["reach"] == 700 and ig["saves"] == 9 and ig["likes"] == 50
    assert "views" not in ig and gaps(posts["instagram"])["views"] == "permission"
    assert gaps(posts["instagram"])["impressions"] == "unsupported"  # IG impressions are not faked

    assert raw(posts["linkedin"]) == {}  # nothing invented for LinkedIn
    assert set(gaps(posts["linkedin"]).values()) == {"permission"}
    assert not any(
        "api.linkedin.com" in c for c in NET["calls"]
    )  # restricted endpoints never called


def test_unavailable_metric_is_never_stored_as_zero(client):
    hh, wid, ids, posts = full_world(client)
    sync(wid, force=True)
    with SessionLocal() as db:
        zeros = db.scalars(select(PostMetricRaw).where(PostMetricRaw.value == 0)).all()
        assert [z.metric_name for z in zeros] == ["shares"]  # only Facebook's documented zero


def test_x_tier_403_marks_everything_unavailable_by_tier_without_error(client):
    hh, wid, ids, posts = full_world(client)
    NET["x_mode"] = "403"
    s = sync(wid, force=True)
    assert s["errors"] == []
    assert raw(posts["x"]) == {} and set(gaps(posts["x"]).values()) == {"tier", "unsupported"}
    assert gaps(posts["x"])["impressions"] == "tier"


def test_rate_limit_stops_that_account_only_and_is_respected_next_time(client):
    hh, wid, ids, posts = full_world(client)
    NET["x_mode"] = "429"
    s = sync(wid, force=True)
    assert any("x" in e and "429" in e for e in s["errors"])
    assert raw(posts["facebook"])  # other accounts still synced
    with SessionLocal() as db:
        nxt = db.get(SocialAccount, ids["x"]).next_allowed_at
        assert nxt is not None
    NET["x_mode"] = "ok"
    again = sync(wid, force=True, now=datetime.now(UTC) + timedelta(minutes=11))
    assert any("rate limit" in e for e in again["skipped"]) is False  # window (10 min) elapsed
    blocked = sync(wid, force=True, now=datetime.now(UTC) + timedelta(minutes=2))
    assert any("rate limit" in e for e in blocked["skipped"])


def test_401_marks_account_for_reconnect(client):
    hh, wid, ids, posts = full_world(client)
    NET["x_mode"] = "401"
    s = sync(wid, force=True)
    assert any("401" in e for e in s["errors"])
    with SessionLocal() as db:
        assert db.get(SocialAccount, ids["x"]).status == "expired"


def test_manual_and_fallback_posts_are_never_synced_or_counted(client):
    hh, wid, ids, posts = full_world(client)
    manual = published(wid, "x", ids["x"], "manual:abc", 30, title="By hand")
    sync(wid, force=True)
    assert raw(manual) == {} and gaps(manual) == {}
    k, _ = kpis(client, hh)
    assert k["posts_published"]["value"] == 4  # the hand-posted one is not a platform post


# ================================================================== checkpoints and history
def test_capture_checkpoints_do_not_duplicate_and_history_is_retained(client):
    hh, wid = world(client)
    acct = mk_account(wid, "x")
    young = published(wid, "x", acct, "tw_young", 0.5)
    older = published(wid, "x", acct, "tw_old", 2)
    now = datetime.now(UTC)
    s1 = sync(wid, now=now)
    assert s1["posts_synced"] == 1 and raw(young) == {} and raw(older)  # 1 h checkpoint only
    assert sync(wid, now=now + timedelta(minutes=5))["posts_synced"] == 0  # no repeat capture
    s3 = sync(wid, now=now + timedelta(hours=23))  # 24 h checkpoint reached by `older`
    assert s3["posts_synced"] == 2  # `young` is now past 1 h, `older` past 24 h
    with SessionLocal() as db:
        n = db.scalar(
            select(func.count()).where(
                PostMetricRaw.post_variant_id == older, PostMetricRaw.metric_name == "impressions"
            )
        )
    assert n == 2  # both snapshots kept: history is retained


def test_forced_sync_is_deduplicated_within_ten_minutes(client):
    hh, wid, ids, posts = full_world(client)
    now = datetime.now(UTC)
    assert sync(wid, force=True, now=now)["posts_synced"] == 4
    assert sync(wid, force=True, now=now + timedelta(minutes=3))["posts_synced"] == 0
    assert sync(wid, force=True, now=now + timedelta(minutes=11))["posts_synced"] == 4


def test_sync_is_not_blocked_by_the_publishing_pause(client):
    hh, wid, ids, posts = full_world(client)
    assert client.get("/api/automation", headers=hh).json()["workspace"]["is_paused"] is True
    r = client.post("/api/analytics/sync", headers=hh)
    assert r.status_code == 200 and r.json()["posts_synced"] == 4 and r.json()["last_synced"]
    assert "analytics.sync" in [a["action"] for a in client.get("/api/audit", headers=hh).json()]


# ================================================================== KPIs
def test_kpis_normalised_without_mixing_definitions(client):
    hh, wid, ids, posts = full_world(client)
    sync(wid, force=True)
    k, overview = kpis(client, hh)
    assert k["followers_total"]["value"] == 2500  # X 1200 + Facebook 500 + Instagram 800
    miss = k["followers_total"]["inputs"]["missing"]
    assert [m["platform"] for m in miss] == ["linkedin"] and miss[0]["reason"] == "permission"
    assert k["impressions_total"]["value"] == 1000  # X only: Facebook no longer reports impressions
    assert k["impressions_total"]["coverage"] == {"with": 1, "total": 4}
    assert (
        k["reach_total"]["value"] == 2200
    )  # Facebook 1500 + Instagram 700, never added to impressions
    assert k["views_total"]["value"] == 2000  # Facebook views; Instagram views are a permission gap
    assert k["engagements_total"]["value"] == 50 + 46 + 66
    assert k["engagement_rate_impressions"]["value"] == pytest.approx(5.0)  # only X has impressions
    assert k["engagement_rate_reach"]["value"] == pytest.approx(
        (46 / 1500 * 100 + 66 / 700 * 100) / 2
    )
    assert k["metric_coverage"]["value"] == pytest.approx(75.0)
    for kpi in k.values():
        assert kpi["formula"] and kpi["formula_version"] == "v1" and "inputs" in kpi
    assert all(
        b["value"] is None and "Nothing recorded yet" in b["reason"] for b in overview["business"]
    )


def test_kpi_with_no_data_is_null_with_reason_never_zero(client):
    hh, wid = world(client)
    k, _ = kpis(client, hh)
    assert (
        k["followers_total"]["value"] is None
        and "No social account" in k["followers_total"]["reason"]
    )
    assert (
        k["impressions_total"]["value"] is None
        and k["engagement_rate_impressions"]["value"] is None
    )
    assert k["posts_published"]["value"] == 0  # our own history: a real zero


def test_followers_gained_needs_history_then_reports_the_change(client):
    hh, wid, ids, posts = full_world(client)
    now = datetime.now(UTC)
    NET["x_followers"] = 1100
    sync(wid, force=True, now=now - timedelta(days=2))
    NET["x_followers"] = 1200
    k, _ = kpis(client, hh)
    assert k["followers_gained"]["value"] is None and "20 hours" in k["followers_gained"]["reason"]
    sync(wid, force=True, now=now)
    k, _ = kpis(client, hh)
    x = [a for a in k["followers_gained"]["inputs"]["accounts"] if a["platform"] == "x"][0]
    assert x["change"] == 100 and k["followers_gained"]["value"] == 100  # only X has two snapshots


def test_series_and_comparison_keep_platforms_and_metrics_separate(client):
    hh, wid, ids, posts = full_world(client)
    sync(wid, force=True)
    r = client.get("/api/analytics/overview", headers=hh).json()
    assert {s["platform"] for s in r["followers_series"]} == {"x", "facebook", "instagram"}
    day = r["posts_series"][0]
    assert day["impressions"] == 1000 and day["reach"] == 2200 and day["posts"] == 4
    plat = {p["platform"]: p for p in r["platforms"]}
    assert plat["x"]["impressions"]["value"] == 1000 and plat["x"]["reach"]["value"] is None
    assert (
        plat["instagram"]["impressions"]["value"] is None
        and plat["instagram"]["reach"]["value"] == 700
    )
    assert (
        plat["linkedin"]["followers"] is None
        and "permission" in plat["linkedin"]["definitions"]["_note"].lower()
    )
    assert "Not the same as impressions" in plat["facebook"]["definitions"]["reach"]


def test_kpi_snapshots_are_stored_per_day_and_not_duplicated(client):
    hh, wid, ids, posts = full_world(client)
    sync(wid, force=True)
    sync(wid, force=True, now=datetime.now(UTC) + timedelta(minutes=30))
    h = client.get("/api/analytics/kpi-history?name=followers_total", headers=hh).json()
    assert len(h) == 1 and h[0]["value"] == 2500 and h[0]["formula_version"] == "v1"
    with SessionLocal() as db:
        assert (
            db.scalar(select(func.count()).where(KpiSnapshot.kpi_name == "impressions_total")) == 1
        )


# ================================================================== ranking and best times
def test_ranking_orders_by_metric_and_puts_missing_last(client):
    hh, wid, ids, posts = full_world(client)
    sync(wid, force=True)
    r = client.get("/api/analytics/posts?sort=impressions", headers=hh).json()
    order = [(x["platform"], x["rank"]) for x in r["rows"]]
    assert order[0] == ("x", 1)  # only X reports impressions
    assert all(rank is None for _, rank in order[1:])  # facebook, instagram, linkedin have none
    li = next(x for x in r["rows"] if x["platform"] == "linkedin")
    assert (
        li["metrics"] == {}
        and li["unavailable"]["impressions"] == "permission"
        and li["leads"] is None
    )
    by_rate = client.get("/api/analytics/posts?sort=engagement_rate_reach", headers=hh).json()[
        "rows"
    ]
    assert by_rate[0]["platform"] == "instagram" and by_rate[0]["rank"] == 1
    only_x = client.get("/api/analytics/posts?platform=x", headers=hh).json()["rows"]
    assert [x["platform"] for x in only_x] == ["x"]
    assert client.get("/api/analytics/posts?sort=revenue", headers=hh).status_code == 422


def _bulk_posts(wid, acct, n, hour, rate_pct):
    with SessionLocal() as db:
        for i in range(n):
            item = ContentItem(workspace_id=wid, title=f"B{hour}-{i}", importance="routine")
            db.add(item)
            db.flush()
            when = (datetime.now(UTC) - timedelta(days=1 + i)).replace(hour=hour, minute=5)
            v = PostVariant(
                content_item_id=item.id,
                workspace_id=wid,
                platform="x",
                body="b",
                hashtags=[],
                claims=[],
                claims_verified=True,
                flags=[],
                ai_metadata={},
                requires_approval=False,
                status="published",
                social_account_id=acct,
                platform_post_id=f"bulk-{hour}-{i}",
                published_at=when,
                scheduled_for=when,
            )
            db.add(v)
            db.flush()
            for name, val in (("impressions", 1000.0), ("likes", 1000.0 * rate_pct / 100)):
                db.add(
                    PostMetricRaw(
                        workspace_id=wid,
                        post_variant_id=v.id,
                        captured_at=datetime.now(UTC),
                        metric_name=name,
                        value=val,
                    )
                )
        db.commit()


def test_best_times_refuses_small_samples_and_explains_what_is_missing(client):
    hh, wid = world(client)
    acct = mk_account(wid, "x")
    _bulk_posts(wid, acct, 6, 9, 5.0)
    b = client.get("/api/analytics/best-times", headers=hh).json()
    assert (
        b["sufficient"] is False
        and b["hours"] == []
        and "at least 15" in b["reason"]
        and b["samples"] == 6
    )
    assert "does not prove" in b["caveat"]


def test_best_times_ranks_slots_with_enough_posts(client):
    hh, wid = world(client)
    acct = mk_account(wid, "x")
    _bulk_posts(wid, acct, 8, 9, 6.0)
    _bulk_posts(wid, acct, 8, 18, 2.0)
    _bulk_posts(wid, acct, 3, 13, 20.0)  # high rate but below the per-slot minimum: must be ignored
    b = client.get("/api/analytics/best-times", headers=hh).json()
    assert b["sufficient"] is True
    labels = [h["label"] for h in b["hours"]]
    assert labels[0] == "09:00-12:00" and "12:00-15:00" not in labels
    assert (
        b["hours"][0]["avg_engagement_rate"] == pytest.approx(6.0) and b["hours"][0]["posts"] == 8
    )


# ================================================================== scheduler and isolation
def test_analytics_tick_runs_for_all_workspaces_and_job_is_registered(client, monkeypatch):
    hh, wid, ids, posts = full_world(client)
    out = analytics_tick(datetime.now(UTC) + timedelta(hours=2))
    assert out["workspaces"] >= 1 and out["posts_synced"] == 4
    assert raw(posts["x"])
    monkeypatch.setattr(get_settings(), "scheduler_enabled", True)
    s = start_scheduler()
    try:
        assert s.get_job("analytics-tick") is not None and s.get_job("publish-tick") is not None
    finally:
        s.shutdown(wait=False)


def test_background_jobs_also_run_soon_after_startup_not_only_after_a_full_interval(monkeypatch):
    """A backend restarted more often than the 3 hour metrics interval used to never sync."""
    monkeypatch.setattr(get_settings(), "scheduler_enabled", True)
    s = start_scheduler()
    try:
        now = datetime.now(UTC)
        for job_id in ("analytics-tick", "inbox-tick", "automation-tick"):
            due = s.get_job(job_id).next_run_time
            assert now <= due <= now + timedelta(minutes=2), job_id
    finally:
        s.shutdown(wait=False)


def test_analytics_is_isolated_and_requires_login(client):
    hh, wid, ids, posts = full_world(client)
    sync(wid, force=True)
    client.cookies.clear()
    assert client.get("/api/analytics/overview").status_code == 401
    h2 = signup(client, "other-an@example.com")
    w2 = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    r = client.get("/api/analytics/overview", headers=w2).json()
    assert r["last_synced"] is None and r["followers_series"] == [] and r["posts_series"] == []
    assert (
        client.get("/api/analytics/overview", headers={**h2, "X-Workspace-Id": wid}).status_code
        == 404
    )
    assert (
        client.post("/api/analytics/sync", headers={**h2, "X-Workspace-Id": wid}).status_code == 404
    )
    rows = client.get("/api/analytics/posts", headers=w2).json()["rows"]
    assert rows == []
    with SessionLocal() as db:
        assert (
            db.scalar(select(func.count()).select_from(AccountStatRaw)) > 0
        )  # data exists, just not theirs


def test_definitions_endpoint_exposes_formulas(client):
    hh, wid = world(client)
    d = client.get("/api/analytics/definitions", headers=hh).json()
    assert d["formula_version"] == "v1" and "impressions" in d["platforms"]["x"]
    assert "Mean over posts" in d["kpis"]["engagement_rate_impressions"]["formula"]


def test_facebook_reactions_and_comments_report_permission_when_meta_says_error_10(client):
    hh, wid, ids, posts = full_world(client)
    NET["fb_perm"] = True
    s = sync(wid, force=True)
    assert s["errors"] == []  # a permission gap is data, not a failed sync
    fb = raw(posts["facebook"])
    assert "reactions" not in fb and "comments" not in fb  # never stored as zero
    assert gaps(posts["facebook"])["reactions"] == "permission"
    assert gaps(posts["facebook"])["comments"] == "permission"
    assert fb["shares"] == 0 and fb["views"] == 2000 and fb["reach"] == 1500


# ================================================================== per-Page performance
def _measured_post(wid, acct, n, likes, hours_ago=30):
    vid = published(wid, "facebook", acct, f"{acct[:4]}_{n}", hours_ago, title=f"Post {n}")
    with SessionLocal() as db:
        db.add(
            PostMetricRaw(
                workspace_id=wid,
                post_variant_id=vid,
                captured_at=datetime.now(UTC),
                metric_name="likes",
                value=likes,
            )
        )
        db.commit()
    return vid


def test_posts_can_be_filtered_to_one_page_and_name_their_page_and_link(client):
    hh, wid = world(client)
    page_a, page_b = mk_account(wid, "facebook"), mk_account(wid, "facebook")
    with SessionLocal() as db:
        from app.models import SocialAccount

        db.get(SocialAccount, page_a).display_name = "Page A"
        db.get(SocialAccount, page_b).display_name = "Page B"
        db.commit()
    _measured_post(wid, page_a, 1, 5)
    _measured_post(wid, page_a, 2, 7)
    _measured_post(wid, page_b, 3, 9)
    everything = client.get("/api/analytics/posts?days=30&sort=engagements", headers=hh).json()
    assert len(everything["rows"]) == 3
    only_a = client.get(
        f"/api/analytics/posts?days=30&sort=engagements&account_id={page_a}", headers=hh
    ).json()["rows"]
    assert {r["account_name"] for r in only_a} == {"Page A"} and len(only_a) == 2
    assert all(r["url"].startswith("https://www.facebook.com/") and r["excerpt"] for r in only_a)


def test_a_post_stands_out_only_against_enough_measured_posts_and_never_on_four(client):
    hh, wid = world(client)
    page = mk_account(wid, "facebook")
    for n in range(4):
        _measured_post(wid, page, n, 10)
    rows = client.get("/api/analytics/posts?days=30&sort=engagements", headers=hh).json()
    assert [r["vs_median"] for r in rows["rows"]] == [None] * 4 and not rows["comparison"]["enough"]
    _measured_post(wid, page, 4, 10)
    _measured_post(wid, page, 5, 60)
    data = client.get("/api/analytics/posts?days=30&sort=engagements", headers=hh).json()
    top = data["rows"][0]
    assert data["comparison"]["enough"] and data["comparison"]["measured"] == 6
    assert top["title"] == "Post 5" and top["vs_median"] == 6.0 and top["standout"] is True
    assert all(r["vs_median"] == 1.0 and not r["standout"] for r in data["rows"][1:])


def test_posts_without_the_ranked_metric_are_never_compared(client):
    hh, wid = world(client)
    page = mk_account(wid, "facebook")
    for n in range(6):
        _measured_post(wid, page, n, 10)
    published(wid, "facebook", page, "nometrics", 30, title="No metrics")  # nothing synced
    rows = client.get("/api/analytics/posts?days=30&sort=engagements", headers=hh).json()["rows"]
    blank = next(r for r in rows if r["title"] == "No metrics")
    assert blank["vs_median"] is None and blank["rank"] is None and not blank["standout"]


def test_post_links_only_where_the_id_allows_one():
    assert an.post_url("facebook", "123_456") == "https://www.facebook.com/123_456"
    assert an.post_url("linkedin", "urn:li:share:1").endswith("urn:li:share:1")
    assert an.post_url("x", "99").endswith("/99")
    assert (
        an.post_url("instagram", "igmedia_1") is None
        and an.post_url("facebook", "manual:abc") is None
    )
    assert an.post_url("facebook", "") is None
