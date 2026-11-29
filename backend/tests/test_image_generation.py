# ruff: noqa: F811
import base64
import json
import struct
import zlib

import httpx
import pytest

from app.ai import http_providers as hp
from app.core.config import get_settings
from tests.test_image_prompt import ai  # noqa: F401,F811
from tests.test_studio import gen, reply, setup, variant


def _png() -> bytes:
    def chunk(t: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))

    raw = b"\x00\xff\x00\x00"
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


@pytest.fixture()
def keys(monkeypatch):
    s = get_settings()
    for k, v in {
        "gemini_api_key": "g-secret",
        "openrouter_api_key": "o-secret",
        "aimlapi_api_key": "a-secret",
        "cloudflare_api_token": "c-secret",
        "cloudflare_account_id": "acct1",
    }.items():
        monkeypatch.setattr(s, k, v)
    yield
    hp.set_transport(None)


def _variant(client, ai):
    hh = setup(client)
    ai.reply = reply(variant("linkedin", "Queues hide failures."))
    v = gen(client, hh, platforms=["linkedin"]).json()["variants"][0]
    return hh, v


def _go(
    client, hh, v, provider, model, handler, prompt="A flat teal queue diagram with a bold headline"
):
    hp.set_transport(httpx.MockTransport(handler))
    return client.post(
        f"/api/variants/{v['id']}/generate-image",
        json={"provider": provider, "model_id": model, "prompt": prompt, "aspect": "4:5"},
        headers=hh,
    )


def test_models_listed_only_for_configured_providers(client, ai, keys):
    hh = setup(client)
    r = client.get("/api/image-models", headers=hh).json()
    assert {m["provider"] for m in r["models"]} == {"gemini", "openrouter", "aimlapi", "cloudflare"}
    assert "Not tested live" in r["note"]


def test_gemini_image_is_saved_and_attached(client, ai, keys):
    hh, v = _variant(client, ai)
    seen = {}

    def h(req):
        seen.update(body=json.loads(req.content), key=req.headers["x-goog-api-key"])
        part = {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(_png()).decode()}}
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [part]}}]})

    r = _go(client, hh, v, "gemini", "gemini-2.5-flash-image", h)
    assert r.status_code == 200, r.text
    assert seen["body"]["generationConfig"]["imageConfig"]["aspectRatio"] == "4:5"
    media = r.json()["media"]
    assert len(media) == 1 and media[0]["name"].startswith("generated-")


def test_cloudflare_aiml_and_openrouter_formats(client, ai, keys):
    hh, v = _variant(client, ai)
    b64 = base64.b64encode(_png()).decode()
    cf = _go(
        client,
        hh,
        v,
        "cloudflare",
        "@cf/black-forest-labs/flux-1-schnell",
        lambda q: httpx.Response(200, json={"result": {"image": b64}, "success": True}),
    )
    assert cf.status_code == 200, cf.text
    am = _go(
        client,
        hh,
        v,
        "aimlapi",
        "flux/schnell",
        lambda q: httpx.Response(200, json={"data": [{"b64_json": b64}]}),
    )
    assert am.status_code == 200, am.text
    orr = _go(
        client,
        hh,
        v,
        "openrouter",
        "google/gemini-2.5-flash-image",
        lambda q: httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "images": [{"image_url": {"url": "data:image/png;base64," + b64}}]
                        }
                    }
                ]
            },
        ),
    )
    assert orr.status_code == 200, orr.text
    assert len(orr.json()["media"]) == 3


def test_errors_are_plain_and_nothing_is_attached(client, ai, keys):
    hh, v = _variant(client, ai)
    r = _go(
        client,
        hh,
        v,
        "openrouter",
        "m",
        lambda q: httpx.Response(402, json={"error": {"message": "no credit"}}),
    )
    assert r.status_code == 402
    r = _go(
        client,
        hh,
        v,
        "gemini",
        "m",
        lambda q: httpx.Response(429, json={"error": {"message": "quota"}}),
    )
    assert r.status_code == 429
    r = _go(
        client,
        hh,
        v,
        "gemini",
        "m",
        lambda q: httpx.Response(
            200, json={"candidates": [{"content": {"parts": [{"text": "sorry"}]}}]}
        ),
    )
    assert r.status_code == 502
    r = _go(client, hh, v, "mistral", "m", lambda q: httpx.Response(200, json={}))
    assert r.status_code == 502
    r = _go(client, hh, v, "gemini", "m", lambda q: httpx.Response(200, json={}), prompt="short")
    assert r.status_code == 422
    assert client.get("/api/media", headers=hh).json() == []


def test_no_prompt_means_no_call(client, ai, keys):
    hh, v = _variant(client, ai)
    r = client.post(
        f"/api/variants/{v['id']}/generate-image",
        json={"provider": "gemini", "model_id": "m"},
        headers=hh,
    )
    assert r.status_code == 422
