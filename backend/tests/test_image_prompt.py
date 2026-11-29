import json

from app.ai.generation import parse


def _raw(**extra: object) -> str:
    v = {"platform": "linkedin", "text": "Hello world", "hashtags": [], "cta": "", **extra}
    return json.dumps({"title": "t", "variants": [v]})


def test_image_prompt_is_parsed_and_trimmed():
    g = parse(_raw(image_prompt="  A calm desk scene, 4:5  "), ["linkedin"])
    assert g.variants["linkedin"].image_prompt == "A calm desk scene, 4:5"


def test_image_prompt_optional_and_capped():
    assert parse(_raw(), ["linkedin"]).variants["linkedin"].image_prompt == ""
    long = parse(_raw(image_prompt="x" * 5000), ["linkedin"]).variants["linkedin"].image_prompt
    assert len(long) == 1500


# ---- dedicated image prompt endpoint (scripted AI, no real model) -------------------------
import pytest  # noqa: E402

from app.ai.base import AIUnavailable  # noqa: E402
from app.ai.generation import GenerationError  # noqa: E402
from app.ai.image_prompt import parse as parse_image_prompt  # noqa: E402
from tests.test_studio import FakeAI, gen, reply, setup, variant  # noqa: E402


@pytest.fixture()
def ai(monkeypatch):
    f = FakeAI()
    monkeypatch.setattr("app.api.studio.get_ai_provider", lambda *a, **k: f)
    return f


def test_parse_strips_fences_quotes_and_labels():
    raw = '```\nPrompt: "A calm desk with a laptop, soft morning light, teal palette, 4:5"\n```'
    assert parse_image_prompt(raw).startswith("A calm desk")
    with pytest.raises(GenerationError):
        parse_image_prompt("ok")


def test_image_prompt_endpoint_writes_only_the_prompt(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Original text about queues."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    assert not v["ai_metadata"].get("image_prompt")
    ai.reply = "A clean isometric diagram of a queue feeding three workers, teal and cream, soft light, 16:9"
    r = client.post(
        f"/api/variants/{v['id']}/image-prompt", json={"instruction": "isometric"}, headers=hh
    )
    assert r.status_code == 200
    out = r.json()
    assert out["ai_metadata"]["image_prompt"].startswith("A clean isometric")
    assert out["body"] == "Original text about queues." and out["status"] == v["status"]
    assert "isometric" in ai.calls[-1][1] and "Original text about queues." in ai.calls[-1][1]


def test_image_prompt_endpoint_errors_are_clear_and_nothing_is_saved(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Some text."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    ai.reply = AIUnavailable("AI is not configured")
    assert (
        client.post(f"/api/variants/{v['id']}/image-prompt", json={}, headers=hh).status_code == 503
    )
    ai.reply = "no"
    assert (
        client.post(f"/api/variants/{v['id']}/image-prompt", json={}, headers=hh).status_code == 502
    )
    got = client.get(
        f"/api/content/{client.get('/api/content', headers=hh).json()[0]['id']}", headers=hh
    ).json()
    assert not got["variants"][0]["ai_metadata"].get("image_prompt")
    assert client.post("/api/variants/nope/image-prompt", json={}, headers=hh).status_code == 404


def test_image_prompt_sees_full_post_context_including_unsaved_edits(client, ai):
    hh = setup(client)
    ai.reply = reply(
        variant(
            "linkedin", "Saved body about queues.", hashtags=["queues"], cta="Reply with your stack"
        )
    )
    v = gen(client, hh, platforms=["linkedin"], pillar="Architecture", brief="Why queues beat cron")
    vid = v.json()["variants"][0]["id"]
    ai.reply = "A tidy conveyor of glowing tickets flowing into three workers, teal palette, soft light, 16:9"
    r = client.post(
        f"/api/variants/{vid}/image-prompt",
        json={
            "instruction": "",
            "body": "Edited body about retries and dead letters.",
            "hashtags": ["retries"],
        },
        headers=hh,
    )
    assert r.status_code == 200
    sent = ai.calls[-1][1]
    assert "Edited body about retries" in sent and "Saved body about queues" not in sent
    assert "Why queues beat cron" in sent and "Architecture" in sent
    assert "Reply with your stack" in sent and "retries" in sent
    assert r.json()["body"] == "Saved body about queues."  # nothing saved from the override


def test_image_prompt_asks_for_headline_and_cta_text_unless_switched_off(client, ai):
    hh = setup(client)
    ai.reply = reply(
        variant("linkedin", "Stop building for a million users.", cta="Ship this week")
    )
    vid = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]["id"]
    ai.reply = (
        'Bold headline "Ship first, scale later" top-left, slate background, teal accents, 16:9'
    )
    assert client.post(f"/api/variants/{vid}/image-prompt", json={}, headers=hh).status_code == 200
    on = ai.calls[-1][1]
    assert "HEADLINE" in on and "CTA" in on and "Do not put any text" not in on
    assert (
        client.post(
            f"/api/variants/{vid}/image-prompt", json={"include_text": False}, headers=hh
        ).status_code
        == 200
    )
    off = ai.calls[-1][1]
    assert "Do not put any text" in off and "HEADLINE" not in off


def test_parse_keeps_inner_quotes_but_strips_a_wrapping_pair():
    kept = parse_image_prompt('Headline "Ship first" in bold white on slate, 16:9 aspect ratio')
    assert '"Ship first"' in kept
    assert not parse_image_prompt('"A calm desk scene with soft light, 4:5 ratio"').startswith('"')


def test_prompt_carries_brand_colours_style_and_hierarchy(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Queues hide failures."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    prof = client.get("/api/brand-profile", headers=hh)
    body = prof.json() if prof.status_code == 200 else {}
    body = {k: body[k] for k in body if k not in ("is_confirmed", "updated_at", "id", "workspace_id")}
    body.update(brand_colors=["#0f766e", "#F5F0E6"], visual_style="Flat vector, generous whitespace")
    body.setdefault("links", [])
    assert client.put("/api/brand-profile", json=body, headers=hh).status_code == 200
    ai.reply = "A flat vector queue diagram in #0F766E on #F5F0E6, headline top-left, 4:5"
    r = client.post(f"/api/variants/{v['id']}/image-prompt", json={"instruction": ""}, headers=hh)
    assert r.status_code == 200
    sent = ai.calls[-1][1]
    assert "#0F766E" in sent and "#F5F0E6" in sent
    assert "Flat vector, generous whitespace" in sent
    assert "4.5:1" in sent and "Queues hide failures." in sent
