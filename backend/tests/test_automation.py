"""Phase 7: routine auto-publish, notifications, daily plan, strategist and email reports.
Platform APIs, the AI model and SMTP are all simulated (nothing live)."""

import base64
import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select

from app.ai.base import AIResult, AIUnavailable
from app.core.config import get_settings
from app.core.db import SessionLocal
from app.integrations.base import set_transport
from app.models import (
    Approval,
    AuditLog,
    BrandProfile,
    ContentItem,
    InboxItem,
    Lead,
    PostMetricRaw,
    PostVariant,
    SocialAccount,
    StrategyReport,
    Workspace,
)
from app.services import automation as au
from app.services import notifications as nt
from app.services import publishing, reports
from app.workers.scheduler import automation_job
from tests.conftest import signup
from tests.test_analytics import published
from tests.test_publishing import mk_account, mk_variant, world

NOON = datetime.now(UTC).replace(hour=12, minute=0, second=0, microsecond=0)


def handler(req: httpx.Request) -> httpx.Response:
    if req.url.host == "graph.facebook.com" and req.url.path.endswith("/feed"):
        return httpx.Response(200, json={"id": "p1", "post_id": "page_p1"})
    return httpx.Response(404, json={})


class FakeAI:
    name = "fake"

    def __init__(self):
        self.reply: str | Exception = ""
        self.calls: list[tuple[str, str]] = []

    def generate(self, system, prompt, max_tokens=800):
        self.calls.append((system, prompt))
        if isinstance(self.reply, Exception):
            raise self.reply
        return AIResult(text=self.reply, model="fake-1", input_tokens=10, output_tokens=5)


@pytest.fixture(autouse=True)
def net(monkeypatch):
    monkeypatch.setattr(
        get_settings(), "token_encryption_key", base64.urlsafe_b64encode(b"k" * 32).decode()
    )
    set_transport(httpx.MockTransport(handler))
    yield
    set_transport(None)


@pytest.fixture()
def ai(monkeypatch):
    f = FakeAI()
    monkeypatch.setattr("app.api.automation.get_ai_provider", lambda *a, **k: f)
    return f


def ws_of(db, wid):
    return db.get(Workspace, wid)


def run_auto(wid, now=NOON):
    with SessionLocal() as db:
        return au.run_auto_publish(db, ws_of(db, wid), now)


def get_v(vid):
    with SessionLocal() as db:
        v = db.get(PostVariant, vid)
        db.expunge(v)
        return v


def resume(client, hh):
    assert client.patch("/api/automation", headers=hh, json={"is_paused": False}).status_code == 200


def enable(client, hh, platform="facebook", cap=None):
    body = {"enabled": True}
    if cap:
        body["daily_cap"] = cap
    r = client.patch(f"/api/automation/auto/{platform}", headers=hh, json=body)
    assert r.status_code == 200, r.text


def queue(client, hh, vid, queued=True):
    return client.post(f"/api/variants/{vid}/auto-queue", headers=hh, json={"queued": queued})


def mk_unverified(wid):
    vid = mk_variant(wid, "facebook", body="Contains an unverified claim")
    with SessionLocal() as db:
        db.get(PostVariant, vid).claims_verified = False
        db.commit()
    return vid


def fb(client):
    hh, wid = world(client)
    acct = mk_account(wid, "facebook")
    return hh, wid, acct


# ================================================================== auto-publish
def test_nothing_is_scheduled_unless_enabled_for_that_platform(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    v = mk_variant(wid, "facebook")
    assert queue(client, hh, v).status_code == 200
    assert run_auto(wid)["scheduled"] == 0
    assert get_v(v).status == "draft" and get_v(v).auto_queue is True
    mk_account(wid, "x")
    enable(client, hh, "facebook")  # a different platform being enabled changes nothing for others
    xv = mk_variant(wid, "x", body="Short post")
    queue(client, hh, xv)
    run_auto(wid)
    assert get_v(xv).status == "draft"


def test_enabling_needs_a_connected_account(client):
    hh, wid = world(client)
    r = client.patch("/api/automation/auto/facebook", headers=hh, json={"enabled": True})
    assert r.status_code == 409 and "Connect a facebook account" in r.json()["detail"]
    assert client.patch("/api/automation/auto/tiktok", headers=hh, json={}).status_code == 404


def test_only_clean_routine_drafts_can_be_queued(client):
    hh, wid, acct = fb(client)
    cases = {
        "important": mk_variant(wid, "facebook", importance="important", requires_approval=True),
        "flagged": mk_variant(wid, "facebook", flags=["Unverified claim: x"]),
        "unverified": mk_unverified(wid),
        "approved": mk_variant(wid, "facebook", status="approved"),
        "too_long": mk_variant(wid, "x", body="x" * 400),
    }
    for name, vid in cases.items():
        r = queue(client, hh, vid)
        assert r.status_code == 409, name
        assert get_v(vid).auto_queue is False
    ok = mk_variant(wid, "facebook")
    assert queue(client, hh, ok).status_code == 200 and get_v(ok).auto_queue is True
    assert queue(client, hh, ok, queued=False).status_code == 200 and get_v(ok).auto_queue is False
    assert queue(client, hh, "nope").status_code == 404


def test_queue_requires_a_connected_account(client):
    hh, wid = world(client)
    v = mk_variant(wid, "facebook")
    r = queue(client, hh, v)
    assert r.status_code == 409 and "No connected facebook account" in r.json()["detail"]


def test_auto_publish_schedules_audits_and_then_publishes_through_the_normal_publisher(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    enable(client, hh)
    v = mk_variant(wid, "facebook", body="A useful routine post.")
    queue(client, hh, v)
    assert run_auto(wid)["scheduled"] == 1
    row = get_v(v)
    assert row.status == "scheduled" and row.auto_queue is False and row.social_account_id == acct
    assert row.scheduled_for > NOON
    with SessionLocal() as db:
        ap = db.scalar(select(Approval).where(Approval.post_variant_id == v))
        assert ap.decision == "auto_approved"
        log = db.scalar(select(AuditLog).where(AuditLog.action == "automation.auto_schedule"))
        assert log.details["by"] == "automation"
        assert publishing.publish_variant(db, v, NOON + timedelta(minutes=3)) == "published"
    assert get_v(v).platform_post_id == "page_p1"
    assert run_auto(wid, NOON + timedelta(minutes=4))["scheduled"] == 0  # nothing left


def test_paused_workspace_or_platform_blocks_auto_scheduling(client):
    hh, wid, acct = fb(client)
    enable(client, hh)
    v = mk_variant(wid, "facebook")
    queue(client, hh, v)
    r = run_auto(wid)  # new workspaces start paused
    assert r["scheduled"] == 0 and "paused" in r["held"][0]
    resume(client, hh)
    client.patch("/api/automation/facebook", headers=hh, json={"is_paused": True})
    assert run_auto(wid)["scheduled"] == 0
    client.patch("/api/automation/facebook", headers=hh, json={"is_paused": False})
    assert run_auto(wid)["scheduled"] == 1


def test_quiet_hours_hold_auto_scheduling(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    enable(client, hh)
    client.patch(
        "/api/automation/facebook", headers=hh, json={"quiet_start": "00:00", "quiet_end": "23:59"}
    )
    v = mk_variant(wid, "facebook")
    queue(client, hh, v)
    r = run_auto(wid)
    assert r["scheduled"] == 0 and "quiet hours" in r["held"][0]


def test_daily_cap_counts_everything_posted_or_scheduled_that_day(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    enable(client, hh, cap=1)
    a = mk_variant(wid, "facebook", body="First routine post")
    b = mk_variant(wid, "facebook", body="Second routine post")
    queue(client, hh, a)
    queue(client, hh, b)
    assert run_auto(wid)["scheduled"] == 1
    assert get_v(a).status == "scheduled" and get_v(b).status == "draft"
    r = run_auto(wid, NOON + timedelta(minutes=10))
    assert r["scheduled"] == 0 and "cap reached" in r["held"][0]
    assert get_v(b).auto_queue is True  # still waiting for tomorrow


def test_state_change_after_queueing_removes_it_instead_of_publishing(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    enable(client, hh)
    v = mk_variant(wid, "facebook")
    queue(client, hh, v)
    with SessionLocal() as db:  # something flagged it after it was queued
        db.get(PostVariant, v).flags = ["Unverified claim: 50 clients"]
        db.commit()
    r = run_auto(wid)
    assert r["scheduled"] == 0 and "removed a draft from the queue" in r["held"][0]
    row = get_v(v)
    assert row.status == "draft" and row.auto_queue is False


def test_editing_a_queued_draft_takes_it_out_of_the_queue(client):
    hh, wid, acct = fb(client)
    v = mk_variant(wid, "facebook")
    queue(client, hh, v)
    r = client.patch(
        f"/api/variants/{v}",
        headers=hh,
        json={"body": "Reworded text", "hashtags": [], "cta": "", "media_suggestion": ""},
    )
    assert r.status_code == 200
    assert get_v(v).auto_queue is False


def test_a_claimed_draft_is_not_scheduled_twice(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    enable(client, hh, cap=5)
    v = mk_variant(wid, "facebook")
    queue(client, hh, v)
    assert run_auto(wid)["scheduled"] == 1
    assert run_auto(wid)["scheduled"] == 0
    with SessionLocal() as db:
        n = db.scalar(
            select(func.count()).select_from(Approval).where(Approval.post_variant_id == v)
        )
        assert n == 1


def test_auto_status_lists_queue_candidates_and_blockers(client):
    hh, wid, acct = fb(client)
    queued = mk_variant(wid, "facebook", body="Queued one")
    cand = mk_variant(wid, "facebook", body="Candidate", flags=["Unverified claim: x"])
    queue(client, hh, queued)
    s = client.get("/api/automation/auto", headers=hh).json()
    assert s["workspace_paused"] is True
    fbrow = next(p for p in s["platforms"] if p["platform"] == "facebook")
    assert fbrow == {
        "platform": "facebook",
        "enabled": False,
        "daily_cap": 1,
        "account_connected": True,
        "paused": False,
    }
    assert [q["id"] for q in s["queue"]] == [queued]
    assert [c["id"] for c in s["candidates"]] == [cand] and s["candidates"][0]["blockers"]


def test_auto_endpoints_are_isolated_per_workspace(client):
    hh, wid, acct = fb(client)
    v = mk_variant(wid, "facebook")
    client.cookies.clear()
    h2 = signup(client, "second@example.com")
    w2 = client.get("/api/workspaces").json()[0]["id"]
    other = {**h2, "X-Workspace-Id": w2}
    assert queue(client, other, v).status_code == 404
    assert client.get("/api/automation/auto", headers=other).json()["queue"] == []


# ================================================================== notifications
def mk_inbox(wid, acct, body="How much for a site?", priority="high", intent="lead_signal", **kw):
    with SessionLocal() as db:
        i = InboxItem(
            workspace_id=wid,
            social_account_id=acct,
            platform="facebook",
            kind="comment",
            external_id=f"e-{datetime.now(UTC).timestamp()}-{body[:4]}",
            author_handle="Pat",
            author_name="Pat",
            body=body,
            intent=intent,
            priority=priority,
            **kw,
        )
        db.add(i)
        db.commit()
        return i.id


def gen(wid, now=None):
    with SessionLocal() as db:
        return nt.generate(db, ws_of(db, wid), now)


def test_notifications_are_created_once_per_event_and_link_to_the_work(client):
    hh, wid, acct = fb(client)
    i = mk_inbox(wid, acct)
    mk_inbox(wid, acct, body="Thanks!", priority="normal", intent="praise")
    mk_inbox(wid, acct, body="free followers", intent="spam", priority="high")
    assert gen(wid) == 1  # only the high-priority, non-spam message
    assert gen(wid) == 0  # same state again: nothing new
    n = client.get("/api/notifications", headers=hh).json()
    assert n["unread"] == 1
    item = n["items"][0]
    assert (
        item["kind"] == "inbox"
        and item["link"] == f"/inbox?item={i}"
        and item["severity"] == "warn"
    )
    assert "Possible enquiry from Pat" in item["title"]


def test_old_messages_do_not_flood_notifications(client):
    hh, wid, acct = fb(client)
    with SessionLocal() as db:
        mk_inbox(wid, acct)
        row = db.scalar(select(InboxItem))
        row.created_at = datetime.now(UTC) - timedelta(days=10)
        db.commit()
    assert gen(wid) == 0


def test_followups_failures_and_expired_accounts_notify(client):
    hh, wid, acct = fb(client)
    lid = client.post("/api/leads", headers=hh, json={"name": "Acme"}).json()["id"]
    due = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    client.patch(f"/api/leads/{lid}", headers=hh, json={"next_follow_up_at": due})
    failed = mk_variant(
        wid, "facebook", status="failed", last_error="Platform said no", attempt_count=3
    )
    with SessionLocal() as db:
        db.get(SocialAccount, acct).status = "expired"
        db.commit()
    mk_variant(wid, "facebook", importance="important", requires_approval=True)
    assert gen(wid) == 4
    kinds = {n["kind"]: n for n in client.get("/api/notifications", headers=hh).json()["items"]}
    assert set(kinds) == {"follow_up", "publish_failed", "account", "approvals"}
    assert (
        kinds["publish_failed"]["severity"] == "urgent"
        and "Platform said no" in kinds["publish_failed"]["body"]
    )
    assert kinds["follow_up"]["link"] == f"/leads?lead={lid}"
    assert failed  # created above
    # a second failed attempt on the same post is a new event; the same one is not
    with SessionLocal() as db:
        db.get(PostVariant, failed).attempt_count = 4
        db.commit()
    assert gen(wid) == 1


def test_read_and_read_all_and_refresh(client):
    hh, wid, acct = fb(client)
    mk_inbox(wid, acct)
    mk_inbox(wid, acct, body="What do you charge?")
    assert client.post("/api/notifications/refresh", headers=hh).json() == {
        "created": 2,
        "unread": 2,
    }
    items = client.get("/api/notifications", headers=hh).json()["items"]
    assert (
        client.post(f"/api/notifications/{items[0]['id']}/read", headers=hh).json()["unread"] == 1
    )
    assert len(client.get("/api/notifications?unread_only=true", headers=hh).json()["items"]) == 1
    assert client.post("/api/notifications/read-all", headers=hh).json()["unread"] == 0
    assert client.post("/api/notifications/nope/read", headers=hh).status_code == 404


def test_notifications_are_isolated(client):
    hh, wid, acct = fb(client)
    mk_inbox(wid, acct)
    gen(wid)
    nid = client.get("/api/notifications", headers=hh).json()["items"][0]["id"]
    client.cookies.clear()
    h2 = signup(client, "second@example.com")
    other = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    assert client.get("/api/notifications", headers=other).json() == {"unread": 0, "items": []}
    assert client.post(f"/api/notifications/{nid}/read", headers=other).status_code == 404


# ================================================================== daily plan
def test_plan_orders_urgent_items_first_and_is_stored(client):
    hh, wid, acct = fb(client)
    mk_variant(wid, "facebook", status="failed", last_error="boom")
    mk_inbox(wid, acct)
    mk_variant(wid, "facebook", importance="important", requires_approval=True)
    plan = client.get("/api/plan/today", headers=hh).json()
    kinds = [i["kind"] for i in plan["items"]]
    assert kinds[:2] == ["publish_failed", "inbox"] and "approvals" in kinds and "paused" in kinds
    assert plan["items"][0]["priority"] == "high" and plan["items"][0]["link"] == "/publishing"
    with SessionLocal() as db:
        from app.models import DailyPlan

        assert db.scalar(select(func.count()).select_from(DailyPlan)) == 1
    client.get("/api/plan/today", headers=hh)  # same day: updated, not duplicated
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(DailyPlan)) == 1


def test_plan_reports_a_gap_and_a_clear_day(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    kinds = [i["kind"] for i in client.get("/api/plan/today", headers=hh).json()["items"]]
    assert "gap" in kinds  # connected, nothing posted or scheduled for 3 days
    published(wid, "facebook", acct, "fbpost-1", 5)
    plan = client.get("/api/plan/today", headers=hh).json()
    assert [i["kind"] for i in plan["items"]] == ["clear"]


def test_plan_shows_scheduled_today(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    mk_variant(
        wid,
        "facebook",
        status="scheduled",
        social_account_id=acct,
        scheduled_for=datetime.now(UTC).replace(hour=23, minute=59),
    )
    items = client.get("/api/plan/today", headers=hh).json()["items"]
    assert any(i["kind"] == "scheduled" for i in items)


def test_plan_flags_approved_posts_that_are_not_scheduled(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    mk_variant(wid, "facebook", status="approved", social_account_id=acct)
    scheduled_at = datetime.now(UTC) + timedelta(days=1)
    mk_variant(
        wid, "facebook", status="approved", social_account_id=acct, scheduled_for=scheduled_at
    )
    items = client.get("/api/plan/today", headers=hh).json()["items"]
    ready = [i for i in items if i["kind"] == "ready_to_schedule"]
    assert len(ready) == 1 and ready[0]["title"].startswith("1 approved post")
    assert ready[0]["link"] == "/approvals"


def test_plan_flags_new_leads_left_uncontacted(client):
    hh, wid, acct = fb(client)
    with SessionLocal() as db:
        db.add(
            Lead(
                workspace_id=wid,
                name="Old",
                stage="new",
                created_at=datetime.now(UTC) - timedelta(days=5),
            )
        )
        db.add(Lead(workspace_id=wid, name="Fresh", stage="new"))
        db.add(
            Lead(
                workspace_id=wid,
                name="Moved",
                stage="contacted",
                created_at=datetime.now(UTC) - timedelta(days=9),
            )
        )
        db.commit()
    items = client.get("/api/plan/today", headers=hh).json()["items"]
    stale = [i for i in items if i["kind"] == "new_leads"]
    assert len(stale) == 1 and stale[0]["title"].startswith("1 new lead ")


def test_create_next_reports_weekly_cadence_without_making_the_day_busy(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    published(wid, "facebook", acct, "fbpost-1", 5)
    plan = client.get("/api/plan/today", headers=hh).json()
    assert [i["kind"] for i in plan["items"]] == ["clear"]  # growth nudges are not urgent
    cadence = [i for i in plan["create_next"] if i["kind"] == "cadence"]
    assert len(cadence) == 1
    assert cadence[0]["title"].startswith("Facebook: 1 of 4")
    assert cadence[0]["link"] == "/studio?platform=facebook"
    for n in range(2, 5):
        published(wid, "facebook", acct, f"fbpost-{n}", 5 + n)
    plan = client.get("/api/plan/today", headers=hh).json()
    assert not [i for i in plan["create_next"] if i["kind"] == "cadence"]


def test_create_next_counts_scheduled_posts_in_the_next_week(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    for n in range(4):
        mk_variant(
            wid,
            "facebook",
            status="scheduled",
            social_account_id=acct,
            scheduled_for=datetime.now(UTC) + timedelta(days=n + 1),
        )
    mk_variant(
        wid,
        "facebook",
        status="scheduled",
        social_account_id=acct,
        scheduled_for=datetime.now(UTC) + timedelta(days=20),
    )  # outside the week
    plan = client.get("/api/plan/today", headers=hh).json()
    assert not [i for i in plan["create_next"] if i["kind"] == "cadence"]


def test_create_next_names_a_pillar_with_no_posts_only_with_enough_history(client):
    hh, wid, acct = fb(client)
    resume(client, hh)
    with SessionLocal() as db:
        prof = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == wid))
        prof.pillars = ["AI automation", "Build in public"]
        db.commit()

    def tag(vid, pillar):
        with SessionLocal() as db:
            v = db.get(PostVariant, vid)
            db.get(ContentItem, v.content_item_id).pillar = pillar
            db.commit()

    for n in range(2):
        tag(published(wid, "facebook", acct, f"p{n}", 24 * n + 2), "AI automation")
    plan = client.get("/api/plan/today", headers=hh).json()
    assert not [i for i in plan["create_next"] if i["kind"] == "pillar_gap"]  # only 2 posts
    tag(published(wid, "facebook", acct, "p9", 40), "AI automation")
    gaps = [
        i
        for i in client.get("/api/plan/today", headers=hh).json()["create_next"]
        if i["kind"] == "pillar_gap"
    ]
    assert len(gaps) == 1 and "Build in public" in gaps[0]["title"]
    assert gaps[0]["link"] == "/studio?pillar=Build%20in%20public"


# ================================================================== tick
def test_automation_tick_runs_every_step_and_survives_a_failing_one(client, monkeypatch):
    hh, wid, acct = fb(client)
    resume(client, hh)
    enable(client, hh)
    v = mk_variant(wid, "facebook")
    queue(client, hh, v)
    mk_inbox(wid, acct)
    out = automation_job()
    assert out["auto_scheduled"] == 1 and out["notifications"] >= 1 and out["errors"] == 0
    monkeypatch.setattr(nt, "generate", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("x")))
    assert automation_job()["errors"] == 1  # one step failed, the rest still ran


# ================================================================== strategist
def measured_posts(wid, acct, n=6):
    ids = []
    for k in range(n):
        vid = published(wid, "facebook", acct, f"fbpost-{k}", 5 + k, title=f"Post {k}")
        with SessionLocal() as db:
            for name, val in (("impressions", 1000 + k * 100), ("likes", 40 + k), ("comments", 5)):
                db.add(
                    PostMetricRaw(
                        workspace_id=wid, post_variant_id=vid, metric_name=name, value=val
                    )
                )
            db.commit()
        ids.append(vid)
    return ids


def strat_reply(ids, extra=None):
    recs = [
        {
            "action": "Post more of the formats in your top posts",
            "rationale": "Posts with higher engagement rates also used this format, which led to more comments.",
            "type": "correlation",
            "confidence": "high",
            "evidence": [
                f"post.{ids[0]}.engagement_rate_impressions",
                "kpi.engagements_total",
                "made.up.metric",
            ],
        },
        {"action": "Cites nothing real", "rationale": "x", "evidence": ["nope.1"]},
        {"action": "No evidence at all", "rationale": "y", "evidence": []},
    ]
    return json.dumps({"summary": "Engagement is steady.", "recommendations": recs + (extra or [])})


def test_strategist_refuses_without_enough_measured_posts(client, ai):
    hh, wid, acct = fb(client)
    measured_posts(wid, acct, n=3)
    r = client.post("/api/strategy/generate", headers=hh, json={"days": 30})
    assert r.status_code == 409 and "3 of 5" in r.json()["detail"]
    assert not ai.calls  # no AI call, no cost
    assert client.get("/api/strategy", headers=hh).json() == []


def test_strategist_only_keeps_recommendations_backed_by_real_data(client, ai):
    hh, wid, acct = fb(client)
    ids = measured_posts(wid, acct)
    ai.reply = strat_reply(ids)
    r = client.post("/api/strategy/generate", headers=hh, json={"days": 30})
    assert r.status_code == 201, r.text
    out = r.json()
    assert len(out["recommendations"]) == 1  # the two with no real evidence are dropped
    assert out["sample"]["recommendations_dropped"] == 2 and out["sample"]["measured_posts"] == 6
    rec = out["recommendations"][0]
    cited = {e["id"]: e for e in rec["evidence"]}
    assert set(cited) == {
        f"post.{ids[0]}.engagement_rate_impressions",
        "kpi.engagements_total",
    }  # made-up id gone
    assert cited["kpi.engagements_total"]["value"] is not None  # resolved by the server
    assert rec["causal_language"] is True  # "led to" is flagged
    assert rec["confidence"] == "medium"  # six posts never earns high confidence
    assert all(m["reason"] for m in out["missing_data"])  # missing data is named with reasons
    system, prompt = ai.calls[0]
    assert "Never say a content type caused" in system and "UNAVAILABLE" in prompt
    assert "kpi.engagements_total" in prompt
    assert client.get("/api/strategy", headers=hh).json()[0]["id"] == out["id"]
    usage = client.get("/api/ai/usage", headers=hh).json()["by_feature"]
    assert any(u["feature"] == "strategist" for u in usage)


def test_strategist_saves_nothing_when_nothing_is_backed(client, ai):
    hh, wid, acct = fb(client)
    measured_posts(wid, acct)
    ai.reply = json.dumps(
        {"summary": "s", "recommendations": [{"action": "Do x", "evidence": ["zzz"]}]}
    )
    assert client.post("/api/strategy/generate", headers=hh, json={}).status_code == 502
    ai.reply = "not json"
    assert client.post("/api/strategy/generate", headers=hh, json={}).status_code == 502
    ai.reply = AIUnavailable("No AI provider configured.")
    assert client.post("/api/strategy/generate", headers=hh, json={}).status_code == 503
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(StrategyReport)) == 0


def test_strategist_is_isolated_per_workspace(client, ai):
    hh, wid, acct = fb(client)
    ids = measured_posts(wid, acct)
    ai.reply = strat_reply(ids)
    client.post("/api/strategy/generate", headers=hh, json={})
    client.cookies.clear()
    h2 = signup(client, "second@example.com")
    other = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    assert client.get("/api/strategy", headers=other).json() == []


# ================================================================== reports
class FakeSMTP:
    sent: list = []
    fail = False

    def __init__(self, host, port, timeout=0):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def starttls(self):
        pass

    def login(self, user, password):
        pass

    def send_message(self, msg):
        if FakeSMTP.fail:
            raise OSError("connection refused: secret-host")
        FakeSMTP.sent.append(msg)


@pytest.fixture()
def smtp(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "smtp_host", "smtp.example.test")
    monkeypatch.setattr(s, "smtp_from", "reports@example.test")
    monkeypatch.setattr("app.services.reports.smtplib.SMTP", FakeSMTP)
    FakeSMTP.sent, FakeSMTP.fail = [], False
    return FakeSMTP


def test_report_preview_shows_unavailable_not_zero(client):
    hh, wid, acct = fb(client)
    r = client.get("/api/reports/preview", headers=hh).json()
    text = json.dumps(r)
    assert "Unavailable" in text and "weekly social report" in r["subject"]
    titles = [s["title"] for s in r["sections"]]
    assert "Business outcomes" in titles and "Needs your attention" in titles
    assert not any("Total impressions: 0" in line for s in r["sections"] for line in s["lines"])


def test_email_is_unavailable_without_smtp(client):
    hh, wid, acct = fb(client)
    s = client.get("/api/reports/settings", headers=hh).json()
    assert s["smtp_configured"] is False and s["enabled"] is False
    assert (
        client.put("/api/reports/settings", headers=hh, json={"enabled": True}).status_code == 409
    )
    r = client.post("/api/reports/send-now", headers=hh)
    assert r.status_code == 409 and "SMTP" in r.json()["detail"]


def test_report_goes_only_to_the_owner_and_escapes_content(client, smtp):
    hh, wid, acct = fb(client)
    published(wid, "facebook", acct, "fbpost-1", 5, title="<script>alert(1)</script>")
    with SessionLocal() as db:
        db.add(
            PostMetricRaw(
                workspace_id=wid,
                post_variant_id=db.scalar(select(PostVariant.id)),
                metric_name="impressions",
                value=500,
            )
        )
        db.add(
            PostMetricRaw(
                workspace_id=wid,
                post_variant_id=db.scalar(select(PostVariant.id)),
                metric_name="likes",
                value=20,
            )
        )
        db.commit()
    r = client.post("/api/reports/send-now", headers=hh)
    assert r.status_code == 200 and r.json()["sent_to"] == "a@example.com"
    msg = smtp.sent[0]
    assert msg["To"] == "a@example.com" and msg["From"] == "reports@example.test"
    html = msg.get_body(("html",)).get_content()
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert client.get("/api/reports/settings", headers=hh).json()["last_sent_at"]


def test_report_includes_ai_analysis_labelled_as_ai(client, smtp, ai):
    hh, wid, acct = fb(client)
    ids = measured_posts(wid, acct)
    ai.reply = strat_reply(ids)
    client.post("/api/strategy/generate", headers=hh, json={})
    sections = client.get("/api/reports/preview", headers=hh).json()["sections"]
    ai_sec = next(s for s in sections if s["title"].startswith("AI analysis"))
    assert "written by AI" in ai_sec["title"] and "correlations" in ai_sec["note"]
    client.put("/api/reports/settings", headers=hh, json={"include_strategy": False})
    sections = client.get("/api/reports/preview", headers=hh).json()["sections"]
    assert not any(s["title"].startswith("AI analysis") for s in sections)


def due_now():
    return datetime.now(UTC).replace(hour=10, minute=0, second=0, microsecond=0)


def test_weekly_report_only_sends_on_the_chosen_day_once(client, smtp):
    hh, wid, acct = fb(client)
    now = due_now()
    client.put(
        "/api/reports/settings", headers=hh, json={"enabled": True, "weekday": now.weekday()}
    )
    with SessionLocal() as db:
        assert reports.send_if_due(db, ws_of(db, wid), now.replace(hour=7)) is False  # too early
        assert reports.send_if_due(db, ws_of(db, wid), now) is True
        assert reports.send_if_due(db, ws_of(db, wid), now + timedelta(minutes=10)) is False
        assert (
            reports.send_if_due(db, ws_of(db, wid), now + timedelta(days=1)) is False
        )  # wrong day
    assert len(smtp.sent) == 1
    client.put("/api/reports/settings", headers=hh, json={"enabled": False})
    with SessionLocal() as db:
        assert reports.send_if_due(db, ws_of(db, wid), now + timedelta(days=7)) is False


def test_failed_send_is_recorded_notified_and_not_hammered(client, smtp):
    hh, wid, acct = fb(client)
    now = due_now()
    client.put(
        "/api/reports/settings", headers=hh, json={"enabled": True, "weekday": now.weekday()}
    )
    smtp.fail = True
    with SessionLocal() as db:
        assert reports.send_if_due(db, ws_of(db, wid), now) is False
    s = client.get("/api/reports/settings", headers=hh).json()
    assert "OSError" in s["last_error"] and "secret-host" not in s["last_error"]
    assert s["last_sent_at"] is None
    assert any(
        n["kind"] == "report" for n in client.get("/api/notifications", headers=hh).json()["items"]
    )
    smtp.fail = False
    with SessionLocal() as db:
        assert (
            reports.send_if_due(db, ws_of(db, wid), now + timedelta(minutes=10)) is False
        )  # backoff


def test_report_settings_validation_and_auth(client):
    assert client.get("/api/reports/settings").status_code == 401
    hh, wid = world(client)
    assert client.put("/api/reports/settings", headers=hh, json={"weekday": 9}).status_code == 422
    r = client.put("/api/reports/settings", headers=hh, json={"weekday": 3}).json()
    assert r["weekday_name"] == "Thursday" and r["recipient"] == "a@example.com"
    assert (
        client.put("/api/reports/settings", headers={"X-Workspace-Id": wid}, json={}).status_code
        == 403
    )


def test_lead_data_flows_into_the_report(client):
    hh, wid = world(client)
    client.post("/api/leads", headers=hh, json={"name": "Acme", "attribution_channel": "referral"})
    sec = next(
        s
        for s in client.get("/api/reports/preview", headers=hh).json()["sections"]
        if s["title"] == "Business outcomes"
    )
    assert any(line.startswith("New enquiries: 1") for line in sec["lines"])
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Lead)) == 1
