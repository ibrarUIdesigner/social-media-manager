"""All five AI providers, the router (task routes, retries, opt-in fallback, rest periods) and the
AI settings API. No real provider is called: HTTP is answered by mock transports."""

import json

import httpx
import pytest
from sqlalchemy import select

from app.ai import http_providers as hp
from app.ai import router as rt
from app.ai.base import (
    AIAuthError,
    AIBadRequest,
    AIRateLimited,
    AIServerError,
    AITimeout,
    AIUnavailable,
)
from app.core.config import get_settings
from app.core.db import Base, SessionLocal, engine
from app.models import AIModel, AIRoute, AIUsage
from tests.conftest import signup

SECRETS = {
    "mistral_api_key": "mk-SECRET-1",
    "openrouter_api_key": "or-SECRET-2",
    "cloudflare_api_token": "cf-SECRET-3",
    "cloudflare_account_id": "acct123",
    "gemini_api_key": "gm-SECRET-4",
    "groq_api_key": "gq-SECRET-5",
}


@pytest.fixture(autouse=True)
def keys(monkeypatch):
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    s = get_settings()
    for k, v in SECRETS.items():
        monkeypatch.setattr(s, k, v)
    monkeypatch.setattr(s, "ai_provider", "none")
    monkeypatch.setattr(rt, "_sleep", lambda _s: None)
    rt.reset_state()
    yield
    hp.set_transport(None)
    rt.reset_state()


def chat(text="hello", model="m", usage=(11, 7)):
    return {
        "model": model,
        "choices": [{"message": {"content": text}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": usage[0], "completion_tokens": usage[1]},
    }


def serve(handler):
    hp.set_transport(httpx.MockTransport(handler))


# ------------------------------------------------------------------ provider wire formats
def test_mistral_request_and_response():
    seen = {}

    def h(req: httpx.Request):
        seen.update(
            url=str(req.url), auth=req.headers["authorization"], body=json.loads(req.content)
        )
        return httpx.Response(200, json=chat("Bonjour", "mistral-small-latest"))

    serve(h)
    r = hp.MistralProvider("mk-SECRET-1", "mistral-small-latest").generate("sys", "hi", 300)
    assert (
        seen["url"] == "https://api.mistral.ai/v1/chat/completions"
        and seen["auth"] == "Bearer mk-SECRET-1"
    )
    assert (
        seen["body"]["model"] == "mistral-small-latest" and seen["body"]["max_tokens"] == 600
    )  # x2 headroom
    assert [m["role"] for m in seen["body"]["messages"]] == ["system", "user"]
    assert (r.text, r.input_tokens, r.output_tokens) == ("Bonjour", 11, 7)


def test_mistral_typed_content_chunks_are_joined_and_thinking_dropped():
    content = [
        {"type": "thinking", "thinking": [{"type": "text", "text": "hidden"}]},
        {"type": "text", "text": "Part one. "},
        {"type": "text", "text": "Part two."},
    ]
    serve(
        lambda req: httpx.Response(
            200,
            json={
                "model": "magistral-medium-latest",
                "choices": [{"message": {"content": content}}],
                "usage": {},
            },
        )
    )
    assert (
        hp.MistralProvider("k", "magistral-medium-latest").generate("s", "p").text
        == "Part one. Part two."
    )


def test_openrouter_request_headers_and_response(monkeypatch):
    monkeypatch.setattr(get_settings(), "openrouter_site_url", "https://me.example.com")
    seen = {}

    def h(req: httpx.Request):
        seen.update(url=str(req.url), headers=dict(req.headers), body=json.loads(req.content))
        return httpx.Response(200, json=chat("Hi there", "vendor/model-x"))

    serve(h)
    r = hp.OpenRouterProvider("or-SECRET-2", "vendor/model-x").generate("s", "p", 100)
    assert seen["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert (
        seen["headers"]["authorization"] == "Bearer or-SECRET-2"
        and seen["headers"]["x-title"] == "BrandPilot"
    )
    assert (
        seen["headers"]["http-referer"] == "https://me.example.com"
        and seen["body"]["model"] == "vendor/model-x"
    )
    assert r.model == "vendor/model-x" and r.output_tokens == 7


def test_openrouter_upstream_error_inside_a_200_is_a_rate_limit():
    serve(lambda req: httpx.Response(200, json={"error": {"code": 429, "message": "slow down"}}))
    with pytest.raises(AIRateLimited):
        hp.OpenRouterProvider("k", "m").generate("s", "p")


def test_cloudflare_uses_the_account_scoped_endpoint():
    seen = {}

    def h(req: httpx.Request):
        seen.update(
            url=str(req.url), auth=req.headers["authorization"], body=json.loads(req.content)
        )
        return httpx.Response(200, json=chat("Edge reply", "@cf/meta/llama-3.1-8b-instruct"))

    serve(h)
    r = hp.CloudflareProvider("cf-SECRET-3", "@cf/meta/llama-3.1-8b-instruct", "acct123").generate(
        "s", "p"
    )
    assert (
        seen["url"]
        == "https://api.cloudflare.com/client/v4/accounts/acct123/ai/v1/chat/completions"
    )
    assert (
        seen["auth"] == "Bearer cf-SECRET-3"
        and seen["body"]["model"] == "@cf/meta/llama-3.1-8b-instruct"
    )
    assert r.text == "Edge reply"


def test_cloudflare_needs_both_token_and_account_id(monkeypatch):
    monkeypatch.setattr(get_settings(), "cloudflare_account_id", "")
    assert rt.configured("cloudflare") is False
    with pytest.raises(AIUnavailable):
        rt.build("cloudflare", "@cf/x")


def test_gemini_and_groq_keep_their_own_formats():
    seen = []

    def h(req: httpx.Request):
        seen.append((str(req.url), dict(req.headers), json.loads(req.content)))
        if "googleapis" in str(req.url):
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {"content": {"parts": [{"text": "G"}, {"text": "skip", "thought": True}]}}
                    ],
                    "usageMetadata": {
                        "promptTokenCount": 5,
                        "candidatesTokenCount": 2,
                        "thoughtsTokenCount": 1,
                    },
                },
            )
        return httpx.Response(200, json=chat("Q", "openai/gpt-oss-120b"))

    serve(h)
    g = hp.GeminiProvider("gm-SECRET-4", "gemini-x").generate("s", "p", 100)
    q = hp.GroqProvider("gq-SECRET-5", "openai/gpt-oss-120b").generate("s", "p", 100)
    assert g.text == "G" and (g.input_tokens, g.output_tokens) == (5, 3) and q.text == "Q"
    assert (
        seen[0][0].endswith("/models/gemini-x:generateContent")
        and seen[0][1]["x-goog-api-key"] == "gm-SECRET-4"
    )
    assert seen[0][2]["generationConfig"]["maxOutputTokens"] == 400  # unchanged x4 headroom
    assert seen[1][2]["max_completion_tokens"] == 400 and "max_tokens" not in seen[1][2]


@pytest.mark.parametrize(
    "status,exc",
    [
        (429, AIRateLimited),
        (401, AIAuthError),
        (402, AIAuthError),
        (400, AIBadRequest),
        (422, AIBadRequest),
        (503, AIServerError),
    ],
)
def test_errors_are_typed_and_never_leak_keys(status, exc):
    serve(
        lambda req: httpx.Response(
            status, json={"error": "echo mk-SECRET-1"}, headers={"retry-after": "3"}
        )
    )
    with pytest.raises(exc) as e:
        hp.MistralProvider("mk-SECRET-1", "m").generate("s", "p")
    assert "SECRET" not in str(e.value) and f"HTTP {status}" in str(e.value)
    if status == 429:
        assert e.value.retry_after == 3.0


def test_timeouts_and_connection_errors_are_typed():
    def boom(req):
        raise httpx.ReadTimeout("slow", request=req)

    serve(boom)
    with pytest.raises(AITimeout):
        hp.OpenRouterProvider("k", "m").generate("s", "p")

    def down(req):
        raise httpx.ConnectError("no route", request=req)

    serve(down)
    with pytest.raises(AIServerError):
        hp.OpenRouterProvider("k", "m").generate("s", "p")


def test_empty_or_truncated_output_is_an_error_not_a_blank_draft():
    serve(
        lambda req: httpx.Response(
            200, json={"choices": [{"message": {"content": ""}, "finish_reason": "length"}]}
        )
    )
    with pytest.raises(AIUnavailable, match="token limit"):
        hp.MistralProvider("k", "m").generate("s", "p")


# ------------------------------------------------------------------ live model lists
def test_model_lists_come_from_each_providers_own_endpoint():
    def h(req: httpx.Request):
        u = str(req.url)
        if "mistral" in u:
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": "mistral-small-latest",
                            "name": "Small",
                            "max_context_length": 32000,
                            "capabilities": {"completion_chat": True},
                        },
                        {"id": "mistral-embed", "capabilities": {"completion_chat": False}},
                    ]
                },
            )
        if "openrouter" in u:
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": "a/free:free",
                            "name": "Free one",
                            "context_length": 8000,
                            "pricing": {"prompt": "0", "completion": "0"},
                            "architecture": {"output_modalities": ["text"]},
                        },
                        {"id": "b/img", "architecture": {"output_modalities": ["image"]}},
                    ]
                },
            )
        if "cloudflare" in u:
            assert req.url.params["task"] == "Text Generation"
            return httpx.Response(
                200, json={"result": [{"name": "@cf/meta/llama-3.1-8b-instruct"}]}
            )
        if "groq" in u:
            return httpx.Response(
                200,
                json={
                    "data": [
                        {"id": "llama-x", "active": True, "context_window": 8192},
                        {"id": "old", "active": False},
                    ]
                },
            )
        return httpx.Response(
            200,
            json={
                "models": [
                    {
                        "name": "models/gemini-x",
                        "displayName": "Gemini X",
                        "supportedGenerationMethods": ["generateContent"],
                        "inputTokenLimit": 1000,
                    },
                    {"name": "models/embed", "supportedGenerationMethods": ["embedContent"]},
                ]
            },
        )

    serve(h)
    ids = lambda p: [m["id"] for m in hp.list_models(p, "k", "acct123")]  # noqa: E731
    assert ids("mistral") == ["mistral-small-latest"]
    assert (
        ids("openrouter") == ["a/free:free"]
        and hp.list_models("openrouter", "k")[0]["free"] is True
    )
    assert ids("cloudflare") == ["@cf/meta/llama-3.1-8b-instruct"]
    assert ids("groq") == ["llama-x"] and ids("gemini") == ["gemini-x"]
    with pytest.raises(AIAuthError):
        hp.list_models("cloudflare", "k", "")


# ------------------------------------------------------------------ router
def add(provider, model, **kw):
    with SessionLocal() as db:
        m = AIModel(provider=provider, model_id=model, label=model, **kw)
        db.add(m)
        db.commit()
        return m.id


def route(task, ids, **kw):
    with SessionLocal() as db:
        db.add(AIRoute(task=task, model_ids=ids, **kw))
        db.commit()


class Calls:
    def __init__(self, script):
        self.script, self.log = script, []

    def __call__(self, req: httpx.Request):
        body = json.loads(req.content) if req.content else {}
        host = req.url.host
        self.log.append((host, body.get("model")))
        out = self.script(host, len([1 for h, _ in self.log if h == host]))
        return (
            out
            if isinstance(out, httpx.Response)
            else httpx.Response(200, json=chat(out, body.get("model") or "x"))
        )


def test_without_routes_the_single_env_provider_still_answers(monkeypatch):
    s = get_settings()
    with pytest.raises(AIUnavailable, match="No AI provider configured"):
        rt.get_ai_provider("content")
    monkeypatch.setattr(s, "ai_provider", "groq")
    monkeypatch.setattr(s, "groq_model", "llama-x")
    calls = Calls(lambda h, n: "from groq")
    serve(calls)
    p = rt.get_ai_provider("content")
    r = p.generate("s", "p")
    assert (
        r.text == "from groq"
        and r.provider == "groq"
        and p.name == "groq"
        and calls.log == [("api.groq.com", "llama-x")]
    )


def test_a_task_uses_its_own_route_then_the_default_route():
    a, b = add("mistral", "mistral-small-latest"), add("openrouter", "vendor/x")
    route("short", [a])
    route("default", [b])
    calls = Calls(lambda h, n: "ok")
    serve(calls)
    rt.get_ai_provider("short").generate("s", "p")
    rt.get_ai_provider("plan").generate("s", "p")  # no plan route: falls to default
    assert [h for h, _ in calls.log] == ["api.mistral.ai", "openrouter.ai"]


def test_fallback_happens_only_when_allowed_and_only_after_a_failure():
    a = add("mistral", "m1")
    b = add("openrouter", "o1", allow_fallback=True)
    route("content", [a, b])
    calls = Calls(
        lambda h, n: httpx.Response(429, json={}) if h == "api.mistral.ai" else "backup answer"
    )
    serve(calls)
    p = rt.get_ai_provider("content")
    r = p.generate("s", "p")
    assert r.text == "backup answer" and r.provider == "openrouter" and p.name == "openrouter"
    assert (
        r.attempts
        and r.attempts[0]["provider"] == "mistral"
        and r.attempts[0]["kind"] == "ratelimited"
    )
    assert [h for h, _ in calls.log].count(
        "api.mistral.ai"
    ) == 1  # no pointless retry on a long wait


def test_a_model_not_marked_as_fallback_is_never_used_as_one():
    a, b = add("mistral", "m1"), add("openrouter", "o1")  # allow_fallback False
    route("content", [a, b])
    calls = Calls(
        lambda h, n: httpx.Response(429, json={}) if h == "api.mistral.ai" else "should not run"
    )
    serve(calls)
    with pytest.raises(AIUnavailable, match="Tried: mistral"):
        rt.get_ai_provider("content").generate("s", "p")
    assert all(h == "api.mistral.ai" for h, _ in calls.log)


def test_fallback_can_be_switched_off_per_route():
    a, b = add("mistral", "m1"), add("openrouter", "o1", allow_fallback=True)
    route("content", [a, b], fallback=False)
    calls = Calls(lambda h, n: httpx.Response(503, json={}) if h == "api.mistral.ai" else "nope")
    serve(calls)
    with pytest.raises(AIUnavailable):
        rt.get_ai_provider("content").generate("s", "p")
    assert not any(h == "openrouter.ai" for h, _ in calls.log)


def test_transient_errors_are_retried_a_bounded_number_of_times_before_falling_back():
    a, b = add("mistral", "m1"), add("openrouter", "o1", allow_fallback=True)
    route("content", [a, b])
    calls = Calls(
        lambda h, n: httpx.Response(503, json={}) if h == "api.mistral.ai" else "recovered"
    )
    serve(calls)
    r = rt.get_ai_provider("content").generate("s", "p")
    assert [h for h, _ in calls.log].count("api.mistral.ai") == 1 + get_settings().ai_max_retries
    assert r.text == "recovered"


def test_a_flaky_model_that_recovers_is_not_replaced():
    a = add("mistral", "m1")
    route("content", [a])
    calls = Calls(lambda h, n: httpx.Response(500, json={}) if n == 1 else "second time lucky")
    serve(calls)
    r = rt.get_ai_provider("content").generate("s", "p")
    assert r.text == "second time lucky" and r.provider == "mistral" and r.attempts == []


def test_a_short_rate_limit_wait_is_honoured_once():
    a = add("mistral", "m1")
    route("content", [a])
    slept = []
    rt._sleep = slept.append
    calls = Calls(
        lambda h, n: (
            httpx.Response(429, json={}, headers={"retry-after": "2"})
            if n == 1
            else "after the wait"
        )
    )
    serve(calls)
    assert rt.get_ai_provider("content").generate("s", "p").text == "after the wait" and slept == [
        2.0
    ]


def test_bad_requests_do_not_fall_back_and_auth_errors_do():
    a, b = add("mistral", "m1"), add("openrouter", "o1", allow_fallback=True)
    route("content", [a, b])
    serve(Calls(lambda h, n: httpx.Response(400, json={}) if h == "api.mistral.ai" else "x"))
    with pytest.raises(AIUnavailable, match="HTTP 400"):
        rt.get_ai_provider("content").generate("s", "p")
    rt.reset_state()
    serve(Calls(lambda h, n: httpx.Response(401, json={}) if h == "api.mistral.ai" else "backup"))
    assert rt.get_ai_provider("content").generate("s", "p").provider == "openrouter"


def test_a_rate_limited_model_rests_instead_of_being_hammered():
    a, b = add("mistral", "m1"), add("openrouter", "o1", allow_fallback=True)
    route("content", [a, b])
    calls = Calls(lambda h, n: httpx.Response(429, json={}) if h == "api.mistral.ai" else "ok")
    serve(calls)
    rt.get_ai_provider("content").generate("s", "p")
    rt.get_ai_provider("content").generate("s", "p")
    assert [h for h, _ in calls.log].count("api.mistral.ai") == 1  # the second request skipped it
    assert rt.cooldown_info()[0]["provider"] == "mistral"
    r = rt.get_ai_provider("content").generate("s", "p")
    assert r.attempts[0]["kind"] == "resting"


def test_the_only_model_is_still_tried_while_resting():
    a = add("mistral", "m1")
    route("content", [a])
    state = {"n": 0}

    def h(h_, n):
        state["n"] += 1
        return httpx.Response(429, json={}) if state["n"] == 1 else "back again"

    serve(Calls(h))
    with pytest.raises(AIUnavailable):
        rt.get_ai_provider("content").generate("s", "p")
    assert rt.get_ai_provider("content").generate("s", "p").text == "back again"


def test_cheapest_and_fastest_strategies_pick_by_declared_price_and_observed_speed():
    a = add("mistral", "dear", price_in_per_mtok=3, price_out_per_mtok=9)
    b = add("openrouter", "cheap", price_in_per_mtok=0.1, price_out_per_mtok=0.2)
    c = add("groq", "unpriced")
    route("short", [a, c, b], strategy="cheapest")
    with SessionLocal() as db:
        assert [e.model for e in rt.plan_for(db, "short").chain] == ["cheap", "dear", "unpriced"]
        db.get(AIRoute, "short").strategy = "fastest"
        db.commit()
    rt._st("mistral", "dear").ema_ms = 400
    rt._st("openrouter", "cheap").ema_ms = 900
    with SessionLocal() as db:
        assert [e.model for e in rt.plan_for(db, "short").chain] == ["dear", "cheap", "unpriced"]


def test_disabled_models_and_providers_without_keys_are_skipped_not_fatal(monkeypatch):
    a = add("mistral", "m1", enabled=False)
    b = add("cloudflare", "@cf/x")
    c = add("openrouter", "o1")
    monkeypatch.setattr(get_settings(), "cloudflare_account_id", "")
    route("content", [a, b, c])
    calls = Calls(lambda h, n: "only the usable one")
    serve(calls)
    r = rt.get_ai_provider("content").generate("s", "p")
    assert r.provider == "openrouter" and len(calls.log) == 1


def test_one_failing_provider_does_not_stop_the_others():
    a, b = add("mistral", "m1"), add("groq", "g1", allow_fallback=True)
    route("content", [a, b])

    def h(host, n):
        raise_ = httpx.ConnectError("down")
        if host == "api.mistral.ai":
            raise raise_
        return "groq is fine"

    serve(
        lambda req: (
            (_ for _ in ()).throw(httpx.ConnectError("down", request=req))
            if req.url.host == "api.mistral.ai"
            else httpx.Response(200, json=chat("groq is fine"))
        )
    )
    assert rt.get_ai_provider("content").generate("s", "p").text == "groq is fine"


# ------------------------------------------------------------------ settings API
def hdr(client, email="a@example.com"):
    h = signup(client, email)
    return {**h, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}


def test_ai_config_lists_providers_without_secrets(client):
    hh = hdr(client)
    r = client.get("/api/ai-config", headers=hh)
    assert r.status_code == 200 and "SECRET" not in r.text
    ps = {p["id"]: p for p in r.json()["providers"]}
    assert {"gemini", "groq", "mistral", "cloudflare", "openrouter"} <= set(ps) and ps["mistral"][
        "configured"
    ]
    assert {t["task"] for t in r.json()["routes"]} >= {
        "content",
        "adapt",
        "short",
        "ideas",
        "plan",
        "analysis",
    }


def test_models_need_a_configured_provider_and_routes_need_known_models(client, monkeypatch):
    hh = hdr(client)
    monkeypatch.setattr(get_settings(), "mistral_api_key", "")
    r = client.post(
        "/api/ai-config/models", json={"provider": "mistral", "model_id": "x"}, headers=hh
    )
    assert r.status_code == 409
    monkeypatch.setattr(get_settings(), "mistral_api_key", "mk-SECRET-1")
    m = client.post(
        "/api/ai-config/models",
        json={
            "provider": "mistral",
            "model_id": "mistral-small-latest",
            "price_in_per_mtok": 0.1,
            "price_out_per_mtok": 0.3,
        },
        headers=hh,
    )
    assert m.status_code == 201 and m.json()["ready"]
    assert (
        client.post(
            "/api/ai-config/models",
            json={"provider": "mistral", "model_id": "mistral-small-latest"},
            headers=hh,
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/ai-config/models", json={"provider": "nope", "model_id": "x"}, headers=hh
        ).status_code
        == 422
    )
    mid = m.json()["id"]
    assert (
        client.put(
            "/api/ai-config/routes/content", json={"model_ids": ["nope"]}, headers=hh
        ).status_code
        == 422
    )
    assert (
        client.put("/api/ai-config/routes/nope", json={"model_ids": [mid]}, headers=hh).status_code
        == 404
    )
    r = client.put(
        "/api/ai-config/routes/content",
        json={"model_ids": [mid], "strategy": "cheapest"},
        headers=hh,
    )
    assert r.status_code == 200 and r.json()["effective"]["chain"][0]["role"] == "primary"
    p = client.patch(
        f"/api/ai-config/models/{mid}", json={"allow_fallback": True, "enabled": False}, headers=hh
    ).json()
    assert p["allow_fallback"] and not p["enabled"]
    assert client.delete(f"/api/ai-config/models/{mid}", headers=hh).status_code == 204
    route_after = next(
        x
        for x in client.get("/api/ai-config", headers=hh).json()["routes"]
        if x["task"] == "content"
    )
    assert route_after["model_ids"] == []  # removed from routes too


def test_available_models_endpoint_proxies_the_providers_list(client):
    hh = hdr(client)
    serve(
        lambda req: httpx.Response(
            200,
            json={
                "data": [{"id": "mistral-small-latest", "capabilities": {"completion_chat": True}}]
            },
        )
    )
    assert (
        client.get("/api/ai-config/providers/mistral/models", headers=hh).json()[0]["id"]
        == "mistral-small-latest"
    )
    serve(lambda req: httpx.Response(401, json={}))
    assert client.get("/api/ai-config/providers/mistral/models", headers=hh).status_code == 502
    assert client.get("/api/ai-config/providers/nope/models", headers=hh).status_code == 404


def test_test_call_reports_success_failure_and_records_usage(client):
    hh = hdr(client)
    mid = client.post(
        "/api/ai-config/models",
        json={
            "provider": "openrouter",
            "model_id": "vendor/x",
            "price_in_per_mtok": 1,
            "price_out_per_mtok": 2,
        },
        headers=hh,
    ).json()["id"]
    serve(lambda req: httpx.Response(200, json=chat("OK", "vendor/x", (1000, 500))))
    r = client.post("/api/ai-config/test", json={"model_id": mid}, headers=hh).json()
    assert r["ok"] and r["reply"] == "OK" and r["input_tokens"] == 1000
    serve(lambda req: httpx.Response(401, json={}))
    bad = client.post("/api/ai-config/test", json={"model_id": mid}, headers=hh).json()
    assert bad["ok"] is False and "SECRET" not in bad["error"]
    with SessionLocal() as db:
        rows = list(
            db.scalars(
                select(AIUsage).where(AIUsage.feature == "ai_test").order_by(AIUsage.created_at)
            )
        )
    assert [r.ok for r in rows] == [True, False] and rows[0].provider == "openrouter"
    assert rows[0].cost_usd == pytest.approx(
        1000 / 1e6 * 1 + 500 / 1e6 * 2
    )  # the model's own prices


# ------------------------------------------------------------------ the feature modules
def test_studio_and_planner_ask_for_the_right_kind_of_route(client, monkeypatch):
    """Post writing, repurposing and ideas must each ask the router for their own task."""
    from tests.test_studio import FakeAI, reply, variant

    asked = []
    f = FakeAI()
    f.reply = reply(variant("linkedin", "A draft about queues."))
    monkeypatch.setattr(
        "app.api.studio.get_ai_provider", lambda task="default": asked.append(task) or f
    )
    hh = hdr(client)
    from tests.test_publishing import mk_account

    mk_account(hh["X-Workspace-Id"], "linkedin")
    body = {"brief": "How queues work in agents", "platforms": ["linkedin"]}
    assert client.post("/api/studio/generate", json=body, headers=hh).status_code == 201
    assert (
        client.post(
            "/api/studio/generate", json={**body, "mode": "repurpose"}, headers=hh
        ).status_code
        == 201
    )
    f.reply = json.dumps({"ideas": [{"title": "t", "brief": "b", "pillar": "", "why": "w"}] * 3})
    assert (
        client.post(
            "/api/studio/ideas", json={"count": 3, "platforms": ["linkedin"]}, headers=hh
        ).status_code
        == 200
    )
    assert asked == ["content", "adapt", "ideas"]


def test_usage_records_the_provider_that_answered_and_the_fallback_trail(client):
    hh = hdr(client)
    a = add("mistral", "m1")
    b = add("openrouter", "o1", allow_fallback=True)
    route("content", [a, b])
    serve(Calls(lambda h, n: httpx.Response(503, json={}) if h == "api.mistral.ai" else "answer"))
    from app.models import User, Workspace
    from app.services.studio import record_usage

    p = rt.get_ai_provider("content")
    res = p.generate("s", "p")
    with SessionLocal() as db:
        record_usage(
            db, db.scalar(select(User)), db.scalar(select(Workspace)), "studio.content", p, res
        )
        row = db.scalar(select(AIUsage).where(AIUsage.feature == "studio.content"))
    assert row.provider == "openrouter" and row.fallback_from.startswith("mistral:")


# ------------------------------------------------------------------ Eden AI and AI/ML API
def test_eden_ai_request_response_and_headroom(monkeypatch):
    monkeypatch.setattr(get_settings(), "edenai_api_key", "ed-SECRET-6")
    seen = {}

    def h(req: httpx.Request):
        seen.update(
            url=str(req.url), auth=req.headers["authorization"], body=json.loads(req.content)
        )
        return httpx.Response(
            200,
            json={
                "status": "success",
                "model": "gemma-4-31b-it",
                "choices": [
                    {
                        "message": {"content": "OK", "reasoning_content": "thinking..."},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 13, "completion_tokens": 51},
            },
        )

    serve(h)
    r = rt.build("edenai", "google/gemma-4-31b-it").generate("sys", "p", 100)
    assert (
        seen["url"] == "https://api.edenai.run/v3/chat/completions"
        and seen["auth"] == "Bearer ed-SECRET-6"
    )
    assert seen["body"]["model"] == "google/gemma-4-31b-it" and seen["body"]["max_tokens"] == 400
    assert (r.text, r.input_tokens, r.output_tokens) == ("OK", 13, 51) and "thinking" not in r.text


def test_reasoning_that_uses_the_whole_budget_is_an_error_not_an_empty_draft():
    serve(
        lambda req: httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {"content": None, "reasoning_content": "still thinking"},
                        "finish_reason": "length",
                    }
                ]
            },
        )
    )
    with pytest.raises(AIUnavailable, match="token limit"):
        hp.EdenAIProvider("k", "m").generate("s", "p")


def test_aimlapi_request_goes_to_its_own_gateway():
    seen = {}

    def h(req: httpx.Request):
        seen.update(url=str(req.url), body=json.loads(req.content))
        return httpx.Response(200, json=chat("hello", "google/gemma-4-31b-it"))

    serve(h)
    assert hp.AIMLAPIProvider("k", "google/gemma-4-31b-it").generate("s", "p", 50).text == "hello"
    assert (
        seen["url"] == "https://api.aimlapi.com/v1/chat/completions"
        and seen["body"]["max_tokens"] == 200
    )


@pytest.mark.parametrize("cls", [hp.EdenAIProvider, hp.AIMLAPIProvider])
def test_gateways_retry_once_with_the_system_text_folded_in_when_it_is_rejected(cls):
    bodies = []

    def h(req: httpx.Request):
        b = json.loads(req.content)
        bodies.append(b)
        if any(m["role"] == "system" for m in b["messages"]):
            return httpx.Response(400, json={"error": "system messages are not supported"})
        return httpx.Response(200, json=chat("folded ok"))

    serve(h)
    assert cls("k", "m").generate("BE BRIEF", "Write a post", 50).text == "folded ok"
    assert len(bodies) == 2 and bodies[1]["messages"] == [
        {"role": "user", "content": "BE BRIEF\n\nWrite a post"}
    ]


def test_other_providers_do_not_fold_the_system_text():
    serve(lambda req: httpx.Response(400, json={}))
    with pytest.raises(AIBadRequest):
        hp.MistralProvider("k", "m").generate("s", "p")


def test_running_out_of_credit_is_reported_as_such_without_the_response_body():
    serve(
        lambda req: httpx.Response(
            403,
            json={
                "message": "You've run out of funds. Please top up your balance: https://example/billing"
            },
        )
    )
    with pytest.raises(AIAuthError, match="out of credit") as e:
        hp.AIMLAPIProvider("k", "m").generate("s", "p")
    assert "top up" not in str(e.value) and "http" not in str(e.value)


def test_eden_and_aiml_model_lists_filter_and_put_free_models_first():
    def h(req: httpx.Request):
        if "edenai" in str(req.url):
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": "x/paid",
                            "model_name": "Paid",
                            "context_length": 8000,
                            "capabilities": {"output_modalities": ["text"]},
                            "pricing": {
                                "input_cost_per_token": 1e-6,
                                "output_cost_per_token": 2e-6,
                            },
                        },
                        {
                            "id": "x/free",
                            "model_name": "Free",
                            "context_length": 9000,
                            "capabilities": {"output_modalities": ["text"]},
                            "pricing": {"input_cost_per_token": 0, "output_cost_per_token": 0},
                        },
                        {
                            "id": "x/image",
                            "capabilities": {"output_modalities": ["image"]},
                            "pricing": {},
                        },
                        {
                            "id": "x/retired",
                            "capabilities": {"output_modalities": ["text"]},
                            "retirement_date": "2026-01-01",
                            "pricing": {},
                        },
                    ]
                },
            )
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "a/chat",
                        "type": "openai/chat-completions",
                        "info": {"name": "Chat A", "contextLength": 5000},
                    },
                    {"id": "a/video", "type": "internal/video-generations/submit", "info": {}},
                ]
            },
        )

    serve(h)
    eden = hp.list_models("edenai", "k")
    assert (
        [m["id"] for m in eden] == ["x/free", "x/paid"]
        and eden[0]["free"]
        and eden[1]["price_in"] == pytest.approx(1.0)
    )
    assert [m["id"] for m in hp.list_models("aimlapi", "k")] == ["a/chat"]


def test_the_two_new_providers_are_in_the_registry_and_the_settings_groups(client):
    hh = hdr(client)
    ids = {p["id"]: p for p in client.get("/api/ai-config", headers=hh).json()["providers"]}
    assert {"edenai", "aimlapi"} <= set(ids) and ids["edenai"]["group"] == "ai_edenai"
    groups = {g["id"] for g in client.get("/api/platform-config", headers=hh).json()["groups"]}
    assert {"ai_edenai", "ai_aimlapi"} <= groups
