"""Content Studio tests with a scripted fake AI provider (no real model is called)."""

import json

import pytest

from app.ai.base import AIResult, AIUnavailable
from app.core.config import get_settings
from tests.conftest import signup

PLATFORMS = ["linkedin", "instagram", "facebook", "x"]


class FakeAI:
    name = "fake"

    def __init__(self):
        self.reply: str | Exception = ""
        self.calls: list[tuple[str, str]] = []

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult:
        self.calls.append((system, prompt))
        if isinstance(self.reply, Exception):
            raise self.reply
        return AIResult(text=self.reply, model="fake-1", input_tokens=100, output_tokens=50)


def variant(platform, text, claims=None, hashtags=None, cta=""):
    return {
        "platform": platform,
        "text": text,
        "hashtags": hashtags or [],
        "cta": cta,
        "media_suggestion": "carousel" if platform == "instagram" else "",
        "claims": claims or [],
    }


def reply(*variants, title="Test title"):
    return json.dumps({"title": title, "variants": list(variants)})


@pytest.fixture()
def ai(monkeypatch):
    f = FakeAI()
    monkeypatch.setattr("app.api.studio.get_ai_provider", lambda *a, **k: f)
    return f


def setup(client):
    h = signup(client)
    wid = client.get("/api/workspaces").json()[0]["id"]
    return {**h, "X-Workspace-Id": wid}


def gen(client, hh, platforms=None, **kw):
    body = {
        "brief": "How to automate onboarding with an AI agent",
        "platforms": PLATFORMS if platforms is None else platforms,
    }
    body.update(kw)
    return client.post("/api/studio/generate", json=body, headers=hh)


def plain_reply():
    return reply(
        variant(
            "linkedin",
            "Long form LinkedIn lesson about automation workflows.\n\nStep one.",
            hashtags=["#AI", "automation"],
        ),
        variant("instagram", "Slide by slide guide to automating onboarding.", hashtags=["ai"]),
        variant("facebook", "A practical intro to automating onboarding. What do you automate?"),
        variant("x", "Automate onboarding in 3 steps:\n---\n1. Map it\n---\n2. Script it"),
    )


def test_one_topic_four_platform_drafts_with_own_fields(client, ai):
    hh = setup(client)
    ai.reply = plain_reply()
    r = gen(client, hh, pillar="AI automation")
    assert r.status_code == 201, r.text
    item = r.json()
    assert {v["platform"] for v in item["variants"]} == set(PLATFORMS)
    bodies = {v["body"] for v in item["variants"]}
    assert len(bodies) == 4  # not one copy pasted everywhere
    li = next(v for v in item["variants"] if v["platform"] == "linkedin")
    assert li["hashtags"] == ["AI", "automation"]  # '#' stripped
    assert li["ai_metadata"]["model"] == "fake-1" and li["ai_metadata"]["prompt_version"]
    assert item["pillar"] == "AI automation" and item["mode"] == "generate"


def test_prompt_carries_brand_context_rules_and_only_active_facts(client, ai):
    hh = setup(client)
    client.post("/api/facts", json={"statement": "Active fact one"}, headers=hh)
    f2 = client.post("/api/facts", json={"statement": "Disabled fact"}, headers=hh).json()
    client.patch(f"/api/facts/{f2['id']}", json={"is_active": False}, headers=hh)
    ai.reply = plain_reply()
    gen(client, hh)
    system, prompt = ai.calls[0]
    assert "Muhammad Ibrar" in system and "[F1] Active fact one" in system
    assert "Disabled fact" not in system
    assert "Never invent client results" in system
    assert "280" in prompt and "3000" in prompt and "2200" in prompt


def test_platform_validation_never_silently_truncates(client, ai):
    hh = setup(client)
    long_post = "x" * 300
    ai.reply = reply(variant("x", long_post), variant("instagram", "caption"))
    item = gen(client, hh, platforms=["x", "instagram"]).json()
    x = next(v for v in item["variants"] if v["platform"] == "x")
    assert x["body"] == long_post and any("20 characters over" in p for p in x["problems"])
    ig = next(v for v in item["variants"] if v["platform"] == "instagram")
    assert any("need an image" in p for p in ig["problems"])


def test_thread_parts_checked_individually(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("x", "ok part\n---\n" + "y" * 285))
    x = gen(client, hh, platforms=["x"]).json()["variants"][0]
    assert any(p.startswith("Post 2 of thread") for p in x["problems"])


def test_routine_educational_is_auto_eligible_not_review(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "A general explanation of how webhooks work."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert v["importance"] == "routine" and v["requires_approval"] is False
    assert v["status"] == "draft" and v["flags"] == [] and v["claims_verified"] is True


def test_promotional_content_is_important(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "My pricing for automation projects starts this month."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert v["importance"] == "important" and v["requires_approval"] is True


def test_verified_claim_is_linked_but_still_important(client, ai):
    hh = setup(client)
    client.post(
        "/api/facts", json={"statement": "Built an AI agent for support triage"}, headers=hh
    )
    ai.reply = reply(
        variant(
            "linkedin",
            "I built an agent for support triage.",
            claims=[{"text": "built an agent for triage", "fact": "F1"}],
        )
    )
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert v["claims_verified"] is True and v["claims"][0]["verified"] is True
    assert v["claims"][0]["fact_statement"] == "Built an AI agent for support triage"
    assert v["importance"] == "important" and v["requires_approval"] is True


def test_hallucinated_fact_id_is_unverified_and_blocked(client, ai):
    hh = setup(client)
    client.post("/api/facts", json={"statement": "Real fact"}, headers=hh)
    ai.reply = reply(
        variant(
            "linkedin",
            "I helped a client double revenue.",
            claims=[{"text": "helped a client double revenue", "fact": "F9"}],
        ),
        variant("x", "I saved a client a lot.", claims=[{"text": "saved a client", "fact": None}]),
    )
    item = gen(client, hh, platforms=["linkedin", "x"]).json()
    for v in item["variants"]:
        assert v["claims_verified"] is False and v["status"] == "needs_review"
        assert v["importance"] == "sensitive" and v["requires_approval"] is True
        assert any(f.startswith("Unverified claim") for f in v["flags"])
    assert item["importance"] == "sensitive"


def test_unbacked_figures_in_text_are_flagged_even_without_claims(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "After 10 years and 50 clients I learned this."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert v["importance"] == "sensitive" and v["claims_verified"] is False
    assert any("figures" in f for f in v["flags"])


def test_banned_topic_is_flagged(client, ai):
    hh = setup(client)
    p = client.get("/api/brand-profile", headers=hh).json()
    p.update(banned_topics=["crypto"], confirm=True)
    client.put("/api/brand-profile", json=p, headers=hh)
    ai.reply = reply(variant("facebook", "Why crypto is changing automation."))
    v = gen(client, hh, platforms=["facebook"]).json()["variants"][0]
    assert any("banned topic: crypto" in f for f in v["flags"]) and v["status"] == "needs_review"


def test_edit_reclassifies_and_never_auto_approves(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "General tip about caching."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    r = client.patch(
        f"/api/variants/{v['id']}",
        json={
            "body": "I have 12 years of experience with caching.",
            "hashtags": ["#dev", "dev"],
            "cta": "",
            "media_suggestion": "",
        },
        headers=hh,
    )
    assert r.status_code == 200
    e = r.json()
    assert e["status"] == "needs_review" and e["importance"] == "sensitive"
    assert e["hashtags"] == ["dev"]


def test_deactivating_fact_unverifies_claim_on_next_edit(client, ai):
    hh = setup(client)
    f = client.post("/api/facts", json={"statement": "Won a hackathon"}, headers=hh).json()
    ai.reply = reply(
        variant("linkedin", "I won a hackathon.", claims=[{"text": "won", "fact": "F1"}])
    )
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert v["claims_verified"] is True
    client.patch(f"/api/facts/{f['id']}", json={"is_active": False}, headers=hh)
    e = client.patch(
        f"/api/variants/{v['id']}",
        json={"body": "I won a hackathon!", "hashtags": [], "cta": "", "media_suggestion": ""},
        headers=hh,
    ).json()
    assert e["claims_verified"] is False and e["status"] == "needs_review"


def test_ai_unavailable_saves_nothing_and_logs_failed_call(client, ai):
    hh = setup(client)
    ai.reply = AIUnavailable("No AI provider configured.")
    r = gen(client, hh)
    assert r.status_code == 503 and "No AI provider" in r.json()["detail"]
    assert client.get("/api/content", headers=hh).json() == []
    assert client.get("/api/ai/usage", headers=hh).json()["failed_calls"] == 1


def test_malformed_output_is_502_nothing_saved_tokens_still_counted(client, ai):
    hh = setup(client)
    ai.reply = "Sure! Here are some posts for you."
    r = gen(client, hh)
    assert r.status_code == 502
    assert client.get("/api/content", headers=hh).json() == []
    u = client.get("/api/ai/usage", headers=hh).json()
    assert u["calls"] == 1 and u["input_tokens"] == 100


def test_missing_platform_reported(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Only this one came back."))
    item = gen(client, hh, platforms=["linkedin", "x"]).json()
    assert len(item["variants"]) == 1 and item["missing_platforms"] == ["x"]


def test_repurpose_mode_sends_source_and_adapts(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Adapted version."), variant("x", "Short adapted."))
    item = gen(
        client,
        hh,
        mode="repurpose",
        brief="MY LONG ORIGINAL ARTICLE TEXT",
        platforms=["linkedin", "x"],
    ).json()
    assert item["mode"] == "repurpose"
    _, prompt = ai.calls[0]
    assert "SOURCE" in prompt and "MY LONG ORIGINAL ARTICLE TEXT" in prompt
    assert "Do not just shorten" in prompt


def test_duplicate_protection_flags_near_identical_draft(client, ai):
    hh = setup(client)
    text = "Webhooks let one system notify another the moment something happens in real time"
    ai.reply = reply(variant("linkedin", text))
    gen(client, hh, platforms=["linkedin"])
    second = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert any("duplicate protection" in f for f in second["flags"])


def test_regenerate_keeps_id_and_reevaluates(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "First draft about queues."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    ai.reply = reply(variant("linkedin", "Second draft about queues, shorter."))
    r = client.post(
        f"/api/variants/{v['id']}/regenerate", json={"instruction": "shorter"}, headers=hh
    )
    assert r.status_code == 200 and r.json()["id"] == v["id"]
    assert "Second draft" in r.json()["body"]
    assert "shorter" in ai.calls[-1][1]


def test_usage_tracks_tokens_and_cost_is_unavailable_until_priced(client, ai, monkeypatch):
    hh = setup(client)
    ai.reply = plain_reply()
    gen(client, hh)
    u = client.get("/api/ai/usage", headers=hh).json()
    assert u["calls"] == 1 and u["input_tokens"] == 100 and u["output_tokens"] == 50
    assert u["cost_usd"] is None and "Unavailable" in u["cost_note"]
    s = get_settings()
    monkeypatch.setattr(s, "ai_price_input_per_mtok", 3.0)
    monkeypatch.setattr(s, "ai_price_output_per_mtok", 15.0)
    gen(client, hh)
    u = client.get("/api/ai/usage", headers=hh).json()
    assert u["cost_usd"] == pytest.approx(100 / 1e6 * 3 + 50 / 1e6 * 15)  # only priced calls


def test_list_filter_get_delete_and_isolation(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Alpha content about testing."))
    a = gen(client, hh, platforms=["linkedin"], pillar="Testing").json()
    ai.reply = reply(variant("x", "Beta short post about deploys."))
    gen(client, hh, platforms=["x"])
    assert len(client.get("/api/content", headers=hh).json()) == 2
    only_x = client.get("/api/content?platform=x", headers=hh).json()
    assert len(only_x) == 1 and only_x[0]["variants"][0]["platform"] == "x"
    assert len(client.get("/api/content?pillar=Testing", headers=hh).json()) == 1
    assert client.get(f"/api/content/{a['id']}", headers=hh).status_code == 200

    client.cookies.clear()
    h2 = signup(client, "other3@example.com")
    w2 = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    assert client.get(f"/api/content/{a['id']}", headers=w2).status_code == 404
    vid = a["variants"][0]["id"]
    body = {"body": "hijack", "hashtags": [], "cta": "", "media_suggestion": ""}
    assert client.patch(f"/api/variants/{vid}", json=body, headers=w2).status_code == 404
    assert client.delete(f"/api/content/{a['id']}", headers=w2).status_code == 404
    assert client.get("/api/content", headers=w2).json() == []


def test_delete_blocked_when_scheduled_then_allowed(client, ai):
    from app.core.db import SessionLocal
    from app.models import PostVariant

    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Delete me content about linting."))
    item = gen(client, hh, platforms=["linkedin"]).json()
    with SessionLocal() as db:
        v = db.get(PostVariant, item["variants"][0]["id"])
        v.status = "scheduled"
        db.commit()
    assert client.delete(f"/api/content/{item['id']}", headers=hh).status_code == 409
    with SessionLocal() as db:
        db.get(PostVariant, item["variants"][0]["id"]).status = "draft"
        db.commit()
    assert client.delete(f"/api/content/{item['id']}", headers=hh).status_code == 204


def test_validation_of_inputs(client, ai):
    hh = setup(client)
    assert gen(client, hh, platforms=["tiktok"]).status_code == 422
    assert gen(client, hh, platforms=[]).status_code == 422
    assert gen(client, hh, brief="").status_code == 422
    assert client.get("/api/studio/platform-rules", headers=hh).json()["x"]["max_chars"] == 280


def test_api_timestamps_carry_a_utc_marker(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Timestamp check content about clocks."))
    item = gen(client, hh, platforms=["linkedin"]).json()
    for stamp in (item["created_at"], item["variants"][0]["updated_at"]):
        assert stamp.endswith("Z") or stamp.endswith("+00:00"), stamp
    listed = client.get("/api/content", headers=hh).json()[0]["created_at"]
    assert listed.endswith("Z") or listed.endswith("+00:00")


def test_post_ideas_use_brand_context_and_save_nothing(client, ai):
    h = setup(client)
    ai.reply = json.dumps(
        {
            "ideas": [
                {
                    "title": "Why React",
                    "brief": "Explain React basics.",
                    "pillar": "Dev",
                    "why": "pillar",
                },
                {"title": "", "brief": "no title is dropped"},
            ]
        }
    )
    r = client.post("/api/studio/ideas", headers=h, json={"count": 3, "platforms": ["facebook"]})
    assert r.status_code == 200, r.text
    out = r.json()
    assert [i["title"] for i in out["ideas"]] == ["Why React"]
    assert out["based_on"]["recent_posts"] == 0
    system, prompt = ai.calls[0]
    assert "Suggest topics and angles only" in system and "facebook" in prompt
    assert client.get("/api/content", headers=h).json() == []  # ideas are not saved
    assert any(
        u["feature"] == "post_ideas"
        for u in client.get("/api/ai/usage", headers=h).json()["by_feature"]
    )


def test_post_ideas_errors(client, ai):
    h = setup(client)
    assert (
        client.post("/api/studio/ideas", headers=h, json={"platforms": ["tiktok"]}).status_code
        == 422
    )
    ai.reply = "nope"
    assert client.post("/api/studio/ideas", headers=h, json={}).status_code == 502
    ai.reply = AIUnavailable("No AI provider configured.")
    assert client.post("/api/studio/ideas", headers=h, json={}).status_code == 503


# ---- per-page (account) targeting -------------------------------------------------------
def _mk_pages(client, hh):
    from tests.test_publishing import mk_account

    wid = hh["X-Workspace-Id"]
    return (
        wid,
        mk_account(wid, "facebook"),
        mk_account(wid, "facebook"),
        mk_account(wid, "linkedin"),
    )


def test_generate_for_a_chosen_page_sets_it_and_tells_the_model(client, ai):
    hh = setup(client)
    wid, page_a, page_b, li = _mk_pages(client, hh)
    from app.core.db import SessionLocal
    from app.models import SocialAccount

    with SessionLocal() as db:
        db.get(SocialAccount, page_b).display_name = "Acme Studio"
        db.commit()
    ai.reply = reply(variant("facebook", "A post for the studio page."))
    r = gen(client, hh, platforms=["facebook"], accounts={"facebook": page_b})
    assert r.status_code == 201
    assert r.json()["variants"][0]["social_account_id"] == page_b
    sent = ai.calls[-1][1]
    assert "Publishing account per platform" in sent and "Acme Studio" in sent
    vid = r.json()["variants"][0]["id"]
    ai.reply = reply(variant("facebook", "Second take for the studio page."))
    client.post(f"/api/variants/{vid}/regenerate", json={"instruction": ""}, headers=hh)
    assert "Acme Studio" in ai.calls[-1][1]  # page context survives regeneration


def test_generate_rejects_wrong_platform_foreign_or_unlisted_accounts(client, ai):
    hh = setup(client)
    wid, page_a, page_b, li = _mk_pages(client, hh)
    ai.reply = reply(variant("facebook", "x"))
    assert gen(client, hh, platforms=["facebook"], accounts={"facebook": li}).status_code == 422
    assert gen(client, hh, platforms=["facebook"], accounts={"x": page_a}).status_code == 422
    assert gen(client, hh, platforms=["facebook"], accounts={"facebook": "nope"}).status_code == 422
    other = setup_second(client)
    assert (
        gen(client, other, platforms=["facebook"], accounts={"facebook": page_a}).status_code == 422
    )
    assert not ai.calls  # nothing was sent to the model


def setup_second(client):
    h = signup(client, "second@example.com")
    wid = client.get("/api/workspaces").json()[0]["id"]
    return {**h, "X-Workspace-Id": wid}


# ---- page profile drives ideas and drafts ------------------------------------------------
def _profile(client, hh, aid, **kw):
    body = {"audience": "", "pillars": [], "focus": ""} | kw
    return client.put(f"/api/accounts/{aid}/profile", json=body, headers=hh)


def test_page_profile_is_saved_cleaned_and_listed(client, ai):
    hh = setup(client)
    wid, page_a, page_b, li = _mk_pages(client, hh)
    r = _profile(
        client,
        hh,
        page_b,
        audience="Local shop owners",
        pillars=[" Tips ", "tips", "Offers", ""],
        focus="Our retail page",
    )
    assert r.status_code == 200
    out = next(a for a in client.get("/api/accounts", headers=hh).json() if a["id"] == page_b)
    assert (
        out["audience"] == "Local shop owners"
        and out["pillars"] == ["Tips", "Offers"]
        and out["focus"] == "Our retail page"
    )
    other = next(a for a in client.get("/api/accounts", headers=hh).json() if a["id"] == page_a)
    assert other["audience"] == "" and other["pillars"] == []
    assert _profile(client, setup_second(client), page_b, audience="x").status_code == 404


def test_ideas_and_drafts_use_the_selected_pages_profile(client, ai):
    hh = setup(client)
    wid, page_a, page_b, li = _mk_pages(client, hh)
    _profile(
        client, hh, page_b, audience="Local shop owners", pillars=["Tips"], focus="Our retail page"
    )
    ai.reply = json.dumps(
        {"ideas": [{"title": "t", "brief": "b", "pillar": "Tips", "why": "w"}] * 3}
    )
    r = client.post(
        "/api/studio/ideas",
        json={"count": 3, "platforms": ["facebook"], "account_id": page_b},
        headers=hh,
    )
    assert r.status_code == 200
    sent = ai.calls[-1][1]
    assert (
        "ONE specific account" in sent and "Local shop owners" in sent and "Our retail page" in sent
    )
    client.post("/api/studio/ideas", json={"count": 3, "platforms": ["facebook"]}, headers=hh)
    assert "ONE specific account" not in ai.calls[-1][1]  # no page chosen, no page tailoring
    assert (
        client.post(
            "/api/studio/ideas",
            json={"count": 3, "platforms": ["facebook"], "account_id": "nope"},
            headers=hh,
        ).status_code
        == 422
    )
    ai.reply = reply(variant("facebook", "Shop tip of the week."))
    gen(client, hh, platforms=["facebook"], accounts={"facebook": page_b})
    drafted = ai.calls[-1][1]
    assert "audience: Local shop owners" in drafted and "topics: Tips" in drafted


def test_generation_prompt_carries_the_reach_playbook_without_trend_claims(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Queues hide failures."))
    assert gen(client, hh, platforms=["linkedin"]).status_code == 201
    prompt = ai.calls[-1][1]
    assert "REACH PLAYBOOK" in prompt and "Hook:" in prompt and "Keywords:" in prompt
    assert "never claim a tag is" in prompt and "engagement bait" in prompt
