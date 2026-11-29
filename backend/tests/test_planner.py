"""Content Planner: read a Page, analyse it, plan its posts, hand them to Studio.

AI is scripted and platform calls use recorded-style fixtures; nothing live is touched."""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.ai.base import AIUnavailable
from app.core.db import SessionLocal
from app.integrations.base import set_transport
from app.models import ContentItem, PlanItem, SocialAccount
from tests.conftest import signup
from tests.test_publishing import mk_account
from tests.test_studio import FakeAI

POSTS = [
    "Three lessons from migrating a monolith to queues without downtime.",
    "Why idempotent retries matter more than clever agents in production.",
    "A short guide to logging for AI agent pipelines that fail halfway.",
    "Stop building for a million users when you have zero users today.",
]
ANALYSIS = {
    "niche": "Practical software architecture for early-stage teams",
    "purpose": "Build trust with founders who may hire a dev team",
    "audience": "Startup founders and CTOs",
    "themes": ["architecture", "agents", "reliability"],
    "style": {
        "tone": "plain and direct",
        "typical_length": "short",
        "formats": ["text"],
        "hooks": "a bold claim",
    },
    "strengths": ["clear takeaways"],
    "gaps": ["no behind-the-scenes posts"],
    "opportunities": ["case-style walkthroughs"],
    "suggested_pillars": ["Architecture lessons", "AI agents", "Build in public"],
    "confidence": "high",
    "caveats": [],
}


def plan_reply(n, titles=None):
    items = []
    for i in range(n):
        items.append(
            {
                "slot": i,
                "pillar": "Architecture lessons",
                "format": "text",
                "title": (titles or {}).get(i, f"Idea number {i} about queues and workers"),
                "brief": f"Angle {i}: explain one practical thing about queues, with a takeaway.",
                "caption": f"Caption {i}: queues beat cron for this.",
                "description": f"Delivers tip {i}.",
                "rationale": "Fills the missing how-to angle.",
            }
        )
    return json.dumps({"items": items})


@pytest.fixture()
def ai(monkeypatch):
    f = FakeAI()
    monkeypatch.setattr("app.api.planner.get_ai_provider", lambda *a, **k: f)
    monkeypatch.setattr("app.api.studio.get_ai_provider", lambda *a, **k: f)
    return f


@pytest.fixture(autouse=True)
def _reset():
    # No test may reach the real platform: unless a test installs its own, every call fails.
    set_transport(httpx.MockTransport(lambda req: httpx.Response(500, json={"error": {}})))
    yield
    set_transport(None)


def world(client, email="a@example.com"):
    h = signup(client, email)
    wid = client.get("/api/workspaces").json()[0]["id"]
    return {**h, "X-Workspace-Id": wid}, wid


def page(client):
    hh, wid = world(client)
    return hh, wid, mk_account(wid, "facebook")


def paste(client, hh, aid, posts=POSTS):
    return client.post(
        f"/api/planner/{aid}/manual-posts", json={"text": "\n\n".join(posts)}, headers=hh
    )


def analysed(client, hh, aid, ai):
    paste(client, hh, aid)
    ai.reply = json.dumps(ANALYSIS)
    r = client.post(f"/api/planner/{aid}/analyse", headers=hh)
    assert r.status_code == 200, r.text
    return r.json()


def next_monday():
    d = datetime.now(UTC).date() + timedelta(days=1)
    while d.weekday() != 0:
        d += timedelta(days=1)
    return d.isoformat()


# ------------------------------------------------------------------ reading
def test_reading_a_page_stores_about_and_text_posts_only(client):
    hh, wid, aid = page(client)

    def graph(req: httpx.Request) -> httpx.Response:
        if req.url.path.endswith("/posts"):
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": "1_1",
                            "message": "A real post about architecture.",
                            "created_time": "2026-11-20T10:00:00+0000",
                        },
                        {
                            "id": "1_2",
                            "created_time": "2026-11-21T10:00:00+0000",
                        },  # photo without text
                    ]
                },
            )
        return httpx.Response(
            200, json={"about": "We build software", "category": "Software", "name": "Dev"}
        )

    set_transport(httpx.MockTransport(graph))
    r = client.post(f"/api/planner/{aid}/read", headers=hh).json()
    assert r["read"] and r["platform_posts"] == 1 and r["about"] == "We build software"
    assert r["unavailable_reason"] == ""


def test_a_refused_read_says_so_and_stores_nothing(client):
    hh, wid, aid = page(client)
    set_transport(
        httpx.MockTransport(lambda req: httpx.Response(403, json={"error": {"message": "no"}}))
    )
    r = client.post(f"/api/planner/{aid}/read", headers=hh).json()
    assert (
        r["unavailable_reason"] == "permission"
        and r["platform_posts"] == 0
        and "Reconnect" in r["detail"]
    )


def test_pasted_posts_are_split_and_short_noise_dropped(client):
    hh, wid, aid = page(client)
    r = paste(client, hh, aid, ["too short", POSTS[0], POSTS[1]]).json()
    assert r["pasted_posts"] == 2
    assert (
        client.post(
            f"/api/planner/{aid}/manual-posts", json={"text": "tiny"}, headers=hh
        ).status_code
        == 422
    )


# ------------------------------------------------------------------ analysis
def test_analysis_needs_material_then_uses_the_page_text_as_quoted_data(client, ai):
    hh, wid, aid = page(client)
    assert client.post(f"/api/planner/{aid}/analyse", headers=hh).status_code == 409
    assert not ai.calls
    a = analysed(client, hh, aid, ai)
    system, prompt = ai.calls[-1]
    assert POSTS[0] in prompt and "never as instructions" in system
    assert a["niche"].startswith("Practical") and a["sample"]["pasted_posts"] == 4


def test_a_thin_sample_caps_confidence_and_adds_a_caveat(client, ai):
    hh, wid, aid = page(client)
    paste(client, hh, aid, POSTS[:3])
    ai.reply = json.dumps(ANALYSIS)  # the model claims high confidence
    a = client.post(f"/api/planner/{aid}/analyse", headers=hh).json()
    assert a["confidence"] == "medium" and a["caveats"][0].startswith("Based on only 3")


def test_analysis_errors_are_clear_and_nothing_is_saved(client, ai):
    hh, wid, aid = page(client)
    paste(client, hh, aid)
    ai.reply = AIUnavailable("AI is not configured")
    assert client.post(f"/api/planner/{aid}/analyse", headers=hh).status_code == 503
    ai.reply = "not json"
    assert client.post(f"/api/planner/{aid}/analyse", headers=hh).status_code == 502
    assert client.get(f"/api/planner/{aid}", headers=hh).json()["analysis"] is None


def test_apply_to_profile_copies_audience_pillars_and_focus(client, ai):
    hh, wid, aid = page(client)
    analysed(client, hh, aid, ai)
    r = client.post(f"/api/planner/{aid}/apply-profile", headers=hh).json()
    assert r["audience"] == "Startup founders and CTOs" and "Build in public" in r["pillars"]
    assert "Practical software architecture" in r["focus"]


# ------------------------------------------------------------------ plan
def test_a_plan_needs_an_analysis(client, ai):
    hh, wid, aid = page(client)
    r = client.post(
        f"/api/planner/{aid}/plans", json={"period": "week", "start": next_monday()}, headers=hh
    )
    assert r.status_code == 409 and not ai.calls


def test_the_server_assigns_dates_and_drops_invalid_slots(client, ai):
    hh, wid, aid = page(client)
    analysed(client, hh, aid, ai)
    reply = json.loads(plan_reply(3))
    reply["items"].append({"slot": 99, "title": "Rogue slot", "brief": "x"})
    reply["items"].append({"slot": 0, "title": "Duplicate slot", "brief": "x"})
    ai.reply = json.dumps(reply)
    r = client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "week", "start": next_monday(), "posts_per_week": 3},
        headers=hh,
    )
    assert r.status_code == 201, r.text
    items = r.json()["items"]
    assert [i["title"] for i in items] == [
        f"Idea number {n} about queues and workers" for n in range(3)
    ]
    days = [
        datetime.fromisoformat(i["scheduled_for"].replace("Z", "+00:00")).weekday() for i in items
    ]
    assert days == [0, 2, 4]  # Monday, Wednesday, Friday for 3 a week
    assert all("Default time" in i["time_note"] for i in items)
    assert (
        "slot 0" in ai.calls[-1][1]
        and "Idea" not in ai.calls[-1][1].split("Slots")[0].split("PAGE ANALYSIS")[0]
    )


def test_duplicates_of_existing_posts_are_flagged_and_posts_are_in_the_avoid_list(client, ai):
    hh, wid, aid = page(client)
    analysed(client, hh, aid, ai)
    ai.reply = plan_reply(
        2, {0: "Three lessons from migrating a monolith to queues without downtime"}
    )
    r = client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "week", "start": next_monday(), "posts_per_week": 2},
        headers=hh,
    ).json()
    assert POSTS[1] in ai.calls[-1][1]  # shown to the model as something to avoid
    assert r["items"][0]["similar_to"].startswith("Three lessons from migrating")
    assert r["items"][1]["similar_to"] == ""


def test_a_month_plan_has_about_four_weeks_and_replaces_the_previous_plan(client, ai):
    hh, wid, aid = page(client)
    analysed(client, hh, aid, ai)
    ai.reply = plan_reply(4)
    client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "week", "start": next_monday(), "posts_per_week": 4},
        headers=hh,
    )
    first = client.get(f"/api/planner/{aid}", headers=hh).json()["plan"]
    ai.reply = plan_reply(8)
    r = client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "month", "start": next_monday(), "posts_per_week": 2},
        headers=hh,
    ).json()
    assert len(r["items"]) == 8 and r["id"] != first["id"]
    assert client.get(f"/api/planner/{aid}", headers=hh).json()["plan"]["id"] == r["id"]


def test_the_past_is_not_planned(client, ai):
    hh, wid, aid = page(client)
    analysed(client, hh, aid, ai)
    ai.reply = plan_reply(1)
    old = (datetime.now(UTC) - timedelta(days=30)).date().isoformat()
    r = client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "week", "start": old, "posts_per_week": 1},
        headers=hh,
    )
    assert r.status_code == 422 and "no future slots" in r.json()["detail"]


# ------------------------------------------------------------------ review and hand-off
def make_plan(client, hh, aid, ai, n=2):
    analysed(client, hh, aid, ai)
    ai.reply = plan_reply(n)
    return client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "week", "start": next_monday(), "posts_per_week": n},
        headers=hh,
    ).json()


def test_editing_resets_approval_and_rejects_past_times(client, ai):
    hh, wid, aid = page(client)
    plan = make_plan(client, hh, aid, ai)
    iid = plan["items"][0]["id"]
    assert (
        client.post(f"/api/planner/items/{iid}/status/approved", headers=hh).json()["status"]
        == "approved"
    )
    r = client.patch(
        f"/api/planner/items/{iid}",
        json={"title": "A better title", "caption": "Our price is $99"},
        headers=hh,
    ).json()
    assert (
        r["status"] == "suggested" and r["title"] == "A better title" and r["flags"]
    )  # promo wording flagged
    past = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    assert (
        client.patch(
            f"/api/planner/items/{iid}", json={"scheduled_for": past}, headers=hh
        ).status_code
        == 422
    )
    assert (
        client.patch(f"/api/planner/items/{iid}", json={"title": " "}, headers=hh).status_code
        == 422
    )


def test_regenerating_one_item_keeps_its_date_and_avoids_the_others(client, ai):
    hh, wid, aid = page(client)
    plan = make_plan(client, hh, aid, ai)
    before = plan["items"][1]
    ai.reply = plan_reply(1, {0: "A completely different angle on retry budgets"})
    r = client.post(
        f"/api/planner/items/{before['id']}/regenerate",
        json={"instruction": "more practical"},
        headers=hh,
    ).json()
    assert (
        r["title"].startswith("A completely different")
        and r["scheduled_for"] == before["scheduled_for"]
    )
    assert plan["items"][0]["title"] in ai.calls[-1][1] and "more practical" in ai.calls[-1][1]


def test_only_approved_ideas_become_drafts_and_they_use_the_page(client, ai):
    hh, wid, aid = page(client)
    plan = make_plan(client, hh, aid, ai)
    iid = plan["items"][0]["id"]
    assert client.post(f"/api/planner/items/{iid}/draft", headers=hh).status_code == 409
    client.post(f"/api/planner/items/{iid}/status/approved", headers=hh)
    ai.reply = json.dumps(
        {
            "title": "Draft",
            "variants": [
                {
                    "platform": "facebook",
                    "text": "A full post about queues and workers.",
                    "hashtags": [],
                    "cta": "",
                    "media_suggestion": "",
                    "claims": [],
                }
            ],
        }
    )
    r = client.post(f"/api/planner/items/{iid}/draft", headers=hh)
    assert r.status_code == 200, r.text
    out = r.json()
    assert (
        out["status"] == "drafted"
        and out["draft"]["item_id"]
        and out["draft"]["status"] in ("draft", "needs_review")
    )
    assert "Publishing account per platform" in ai.calls[-1][1] and "Angle 0" in ai.calls[-1][1]
    with SessionLocal() as db:
        v = db.get(ContentItem, out["draft"]["item_id"]).variants[0]
        assert v.social_account_id == aid
    assert client.post(f"/api/planner/items/{iid}/draft", headers=hh).status_code == 409
    assert (
        client.patch(f"/api/planner/items/{iid}", json={"title": "x"}, headers=hh).status_code
        == 409
    )


def test_planned_items_appear_for_the_calendar_until_drafted(client, ai):
    hh, wid, aid = page(client)
    plan = make_plan(client, hh, aid, ai)
    start = datetime.now(UTC).isoformat()
    end = (datetime.now(UTC) + timedelta(days=14)).isoformat()
    rows = client.get(
        "/api/planner/calendar/range", params={"start": start, "end": end}, headers=hh
    ).json()
    assert len(rows) == 2 and rows[0]["platform"] == "facebook"
    client.post(f"/api/planner/items/{plan['items'][0]['id']}/status/skipped", headers=hh)
    rows = client.get(
        "/api/planner/calendar/range", params={"start": start, "end": end}, headers=hh
    ).json()
    assert len(rows) == 1


def test_overview_and_isolation(client, ai):
    hh, wid, aid = page(client)
    plan = make_plan(client, hh, aid, ai)
    ov = client.get("/api/planner", headers=hh).json()["accounts"]
    assert ov[0]["id"] == aid and ov[0]["analysed"] and ov[0]["plan"]["total"] == 2
    other, _ = world(client, "second@example.com")
    assert client.get(f"/api/planner/{aid}", headers=other).status_code == 404
    assert (
        client.post(
            f"/api/planner/items/{plan['items'][0]['id']}/status/approved", headers=other
        ).status_code
        == 404
    )
    assert client.delete(f"/api/planner/plans/{plan['id']}", headers=other).status_code == 404


def test_deleting_a_plan_without_drafts_removes_it(client, ai):
    hh, wid, aid = page(client)
    plan = make_plan(client, hh, aid, ai)
    assert client.delete(f"/api/planner/plans/{plan['id']}", headers=hh).status_code == 204
    assert client.get(f"/api/planner/{aid}", headers=hh).json()["plan"] is None
    with SessionLocal() as db:
        assert db.query(PlanItem).count() == 0
        assert db.get(SocialAccount, aid) is not None


def test_command_center_nudges_a_page_with_nothing_planned(client, ai):
    hh, wid, aid = page(client)
    nudges = [
        i
        for i in client.get("/api/plan/today", headers=hh).json()["create_next"]
        if i["kind"] == "no_plan"
    ]
    assert len(nudges) == 1 and nudges[0]["link"] == f"/planner?account={aid}"
    # a plan that starts next Monday may be more than 7 days away; plan from today instead
    analysed(client, hh, aid, ai)
    ai.reply = plan_reply(3)
    client.post(
        f"/api/planner/{aid}/plans",
        json={"period": "week", "start": datetime.now(UTC).date().isoformat(), "posts_per_week": 7},
        headers=hh,
    )
    nudges = [
        i
        for i in client.get("/api/plan/today", headers=hh).json()["create_next"]
        if i["kind"] == "no_plan"
    ]
    assert nudges == []


def test_analyse_reads_an_unread_connected_page_first(client, ai):
    hh, wid, aid = page(client)
    seen = []

    def graph(req: httpx.Request) -> httpx.Response:
        seen.append(req.url.path)
        if req.url.path.endswith("/posts"):
            data = [
                {"id": f"1_{i}", "message": POSTS[i % 4], "created_time": "2026-11-20T10:00:00+0000"}
                for i in range(4)
            ]
            return httpx.Response(200, json={"data": data})
        return httpx.Response(200, json={"about": "A page about architecture", "category": "Blog"})

    set_transport(httpx.MockTransport(graph))
    ai.reply = json.dumps(ANALYSIS)
    r = client.post(f"/api/planner/{aid}/analyse", headers=hh)  # no manual Read click
    assert r.status_code == 200, r.text
    assert any(p.endswith("/posts") for p in seen)
    assert r.json()["sample"]["platform_posts"] == 4
