"""Text-to-image generation through the providers the owner has configured.

Request formats follow each provider's public documentation. None has been exercised live with a
working key yet (the current keys have no image quota or credit), so each path is covered by
mocked tests only and the UI says so. Errors are typed like the text providers' so the user sees
"no credit" or "rate limited" rather than a stack trace. There is no silent fallback between
image models: the owner picks the model and sees which one answered.
"""

import base64
import binascii
from dataclasses import dataclass

import httpx

from app.ai import http_providers as hp
from app.ai import router as rt
from app.ai.base import AIServerError, AIUnavailable
from app.core.config import get_settings

MAX_BYTES = 10 * 1024 * 1024


@dataclass
class ImageResult:
    data: bytes
    mime: str
    provider: str
    model: str


# Models documented to produce images per provider. The owner can add others on the AI models page.
SUGGESTED: dict[str, list[tuple[str, str]]] = {
    "gemini": [("gemini-2.5-flash-image", "Gemini 2.5 Flash Image (Nano Banana)")],
    "openrouter": [("google/gemini-2.5-flash-image", "Gemini 2.5 Flash Image (paid)")],
    "aimlapi": [("flux/schnell", "FLUX schnell"), ("flux-pro/v1.1", "FLUX 1.1 pro")],
    "cloudflare": [
        ("@cf/black-forest-labs/flux-1-schnell", "FLUX.1 schnell (free allowance)"),
        ("@cf/stabilityai/stable-diffusion-xl-base-1.0", "Stable Diffusion XL"),
    ],
}
SUPPORTED = tuple(SUGGESTED)  # Eden AI image generation is a different API and is not wired.

_ASPECT_SIZE = {"1:1": (1024, 1024), "4:5": (896, 1120), "16:9": (1344, 768), "9:16": (768, 1344)}


def _decode(b64: str, provider: str) -> bytes:
    try:
        raw = base64.b64decode(b64.split(",", 1)[-1], validate=False)
    except (binascii.Error, ValueError) as exc:
        raise AIServerError(f"{provider} returned image data that could not be decoded") from exc
    if not raw:
        raise AIUnavailable(f"{provider} returned an empty image")
    if len(raw) > MAX_BYTES:
        raise AIUnavailable(f"{provider} returned an image over 10 MB")
    return raw


def _mime_from_data_url(url: str) -> str:
    if url.startswith("data:") and ";" in url:
        return url[5 : url.index(";")]
    return "image/png"


def _download(url: str) -> tuple[bytes, str]:
    try:
        with httpx.Client(timeout=60, transport=hp._transport, follow_redirects=True) as c:
            r = c.get(url)
    except httpx.HTTPError as exc:
        raise AIServerError(
            f"Could not download the generated image: {type(exc).__name__}"
        ) from exc
    if r.status_code != 200 or not r.content:
        raise AIServerError(f"Could not download the generated image (HTTP {r.status_code})")
    if len(r.content) > MAX_BYTES:
        raise AIUnavailable("The generated image is over 10 MB")
    return r.content, r.headers.get("content-type", "image/png").split(";")[0]


def generate(provider: str, model: str, prompt: str, aspect: str = "1:1") -> ImageResult:
    if provider not in SUPPORTED:
        raise AIUnavailable(
            f"{provider} cannot generate images from this tool. Use one of: {', '.join(SUPPORTED)}."
        )
    if not rt.configured(provider):
        raise hp.AIAuthError(f"{provider} is not configured. Add its key on the Accounts page.")
    if aspect not in _ASPECT_SIZE:
        aspect = "1:1"
    key = rt.key_of(provider)
    if provider == "gemini":
        data = hp._post(
            "Gemini",
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            {"x-goog-api-key": key},
            {
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {
                    "responseModalities": ["IMAGE"],
                    "imageConfig": {"aspectRatio": aspect},
                },
            },
        )
        parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
        for p in parts:
            blob = p.get("inlineData") or p.get("inline_data")
            if blob and blob.get("data"):
                mime = blob.get("mimeType") or blob.get("mime_type") or "image/png"
                return ImageResult(_decode(blob["data"], "Gemini"), mime, provider, model)
        raise AIUnavailable("Gemini returned no image (the prompt may have been blocked).")
    if provider == "openrouter":
        data = hp._post(
            "OpenRouter",
            "https://openrouter.ai/api/v1/chat/completions",
            {"Authorization": f"Bearer {key}"},
            {
                "model": model,
                "modalities": ["image", "text"],
                "messages": [{"role": "user", "content": f"{prompt}\n\nAspect ratio {aspect}."}],
                "max_tokens": 2000,
            },
        )
        msg = ((data.get("choices") or [{}])[0].get("message")) or {}
        for im in msg.get("images") or []:
            url = (im.get("image_url") or {}).get("url", "")
            if url.startswith("data:"):
                return ImageResult(
                    _decode(url, "OpenRouter"), _mime_from_data_url(url), provider, model
                )
            if url.startswith("https://"):
                raw, mime = _download(url)
                return ImageResult(raw, mime, provider, model)
        raise AIUnavailable("OpenRouter returned no image for this model.")
    if provider == "aimlapi":
        w, h = _ASPECT_SIZE[aspect]
        data = hp._post(
            "AI/ML API",
            "https://api.aimlapi.com/v1/images/generations",
            {"Authorization": f"Bearer {key}"},
            {
                "model": model,
                "prompt": prompt,
                "image_size": {"width": w, "height": h},
                "num_images": 1,
            },
        )
        item = (data.get("data") or data.get("images") or [{}])[0]
        if item.get("b64_json"):
            return ImageResult(_decode(item["b64_json"], "AI/ML API"), "image/png", provider, model)
        if item.get("url", "").startswith("https://"):
            raw, mime = _download(item["url"])
            return ImageResult(raw, mime, provider, model)
        raise AIUnavailable("AI/ML API returned no image for this model.")
    # cloudflare
    acct = get_settings().cloudflare_account_id
    w, h = _ASPECT_SIZE[aspect]
    body: dict = {"prompt": prompt[:2048]}
    if "flux" in model:
        body["steps"] = 4
    else:
        body.update(width=w, height=h)
    data = hp._post(
        "Cloudflare",
        f"https://api.cloudflare.com/client/v4/accounts/{acct}/ai/run/{model}",
        {"Authorization": f"Bearer {key}"},
        body,
    )
    b64 = (data.get("result") or {}).get("image")
    if not b64:
        raise AIUnavailable("Cloudflare returned no image for this model.")
    return ImageResult(_decode(b64, "Cloudflare"), "image/jpeg", provider, model)
