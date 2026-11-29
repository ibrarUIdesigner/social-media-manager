"""Gemini, Groq, Mistral, Cloudflare Workers AI and OpenRouter over plain REST (httpx; no extra
dependency).

Each provider speaks its own wire format and turns failures into typed errors, so the router can
retry, fall back or stop. Error messages carry the status only: never the request, the key or the
response body."""

import time

import httpx

from app.ai.base import (
    AIAuthError,
    AIBadRequest,
    AIRateLimited,
    AIResult,
    AIServerError,
    AITimeout,
    AIUnavailable,
)
from app.core.config import get_settings

_transport: httpx.BaseTransport | None = None  # tests inject a mock; production uses the default


def set_transport(t: httpx.BaseTransport | None) -> None:
    global _transport
    _transport = t


def _retry_after(r: httpx.Response) -> float | None:
    v = r.headers.get("retry-after", "")
    try:
        return float(v) if v else None
    except ValueError:
        return None


def _error_for(label: str, r: httpx.Response) -> AIUnavailable:
    code = r.status_code
    msg = f"{label} request failed: HTTP {code}"
    if code == 429:
        return AIRateLimited(msg, _retry_after(r))
    text = r.text.lower() if r.content else ""
    if any(
        w in text
        for w in (
            "out of funds",
            "insufficient credit",
            "insufficient_credit",
            "insufficient balance",
            "top up your balance",
            "billing",
        )
    ):
        return AIAuthError(f"{msg} (out of credit)")
    if code in (401, 403):
        return AIAuthError(f"{msg} (check the API key and its permissions)")
    if code == 402:
        return AIAuthError(f"{msg} (out of credit)")
    if code in (400, 404, 413, 422):
        return AIBadRequest(msg)
    if code >= 500:
        return AIServerError(msg)
    return AIUnavailable(msg)


def _request(
    label: str,
    method: str,
    url: str,
    headers: dict[str, str],
    body: dict | None = None,
    params: dict | None = None,
    timeout: float | None = None,
) -> dict:
    t = timeout if timeout is not None else float(get_settings().ai_timeout_seconds)
    try:
        with httpx.Client(timeout=t, transport=_transport) as c:
            r = c.request(method, url, headers=headers, json=body, params=params)
    except httpx.TimeoutException as exc:
        raise AITimeout(f"{label} request timed out after {t:.0f}s") from exc
    except httpx.HTTPError as exc:
        raise AIServerError(f"{label} request failed: {type(exc).__name__}") from exc
    if r.status_code >= 400:
        raise _error_for(label, r)
    try:
        return r.json()
    except ValueError as exc:
        raise AIServerError(f"{label} returned a response that is not JSON") from exc


def _post(label: str, url: str, headers: dict[str, str], body: dict) -> dict:
    return _request(label, "POST", url, headers, body)


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str, model: str) -> None:
        self._key = api_key
        self._model = model

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult:
        data = _post(
            "Gemini",
            f"https://generativelanguage.googleapis.com/v1beta/models/{self._model}:generateContent",
            {"x-goog-api-key": self._key},
            {
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                # Thinking models spend output budget on reasoning; leave headroom.
                "generationConfig": {"maxOutputTokens": max(max_tokens, 1) * 4},
            },
        )
        try:
            cands = data.get("candidates") or []
            parts = cands[0].get("content", {}).get("parts", []) if cands else []
            text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
        except (AttributeError, IndexError, TypeError) as exc:
            raise AIUnavailable("Gemini returned an unexpected response.") from exc
        if not text:
            raise AIUnavailable("Gemini returned no text (possibly blocked or truncated).")
        u = data.get("usageMetadata") or {}
        out = (u.get("candidatesTokenCount") or 0) + (u.get("thoughtsTokenCount") or 0)
        return AIResult(
            text=text,
            model=self._model,
            input_tokens=u.get("promptTokenCount"),
            output_tokens=out if u else None,
        )


class GroqProvider:
    name = "groq"

    def __init__(self, api_key: str, model: str) -> None:
        self._key = api_key
        self._model = model

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult:
        data = _post(
            "Groq",
            "https://api.groq.com/openai/v1/chat/completions",
            {"Authorization": f"Bearer {self._key}"},
            {
                "model": self._model,
                # Reasoning models (gpt-oss) count reasoning tokens in this budget.
                "max_completion_tokens": max(max_tokens, 1) * 4,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": prompt},
                ],
            },
        )
        try:
            text = data["choices"][0]["message"].get("content") or ""
        except (KeyError, IndexError, TypeError, AttributeError) as exc:
            raise AIUnavailable("Groq returned an unexpected response.") from exc
        if not text:
            raise AIUnavailable("Groq returned no text (possibly truncated).")
        u = data.get("usage") or {}
        return AIResult(
            text=text,
            model=self._model,
            input_tokens=u.get("prompt_tokens"),
            output_tokens=u.get("completion_tokens"),
        )


class _ChatCompletions:
    """The OpenAI-style chat completions format shared by Mistral, Cloudflare and OpenRouter."""

    name = ""
    label = ""
    # Reasoning models spend part of the output budget thinking and then return no text if it runs
    # out (seen live on OpenRouter's free models). Gemini and Groq already get x4 headroom for the
    # same reason; this is the same idea, per provider. It is a ceiling, not a spend: a model that
    # does not reason simply stops sooner.
    headroom = 1
    # Gateways front many models and some reject a system message. On a 400/422 the request is
    # retried once with the system text folded into the user message.
    fold_system_on_reject = False

    def __init__(self, api_key: str, model: str) -> None:
        self._key = api_key
        self._model = model

    def _url(self) -> str:
        raise NotImplementedError

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._key}", "Content-Type": "application/json"}

    def _body(self, system: str, prompt: str, max_tokens: int) -> dict:
        msgs = ([{"role": "system", "content": system}] if system else []) + [
            {"role": "user", "content": prompt}
        ]
        return {
            "model": self._model,
            "max_tokens": max(max_tokens, 1) * self.headroom,
            "messages": msgs,
        }

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult:
        try:
            data = _post(
                self.label, self._url(), self._headers(), self._body(system, prompt, max_tokens)
            )
        except AIBadRequest:
            if not self.fold_system_on_reject:
                raise
            folded = self._body("", system + "\n\n" + prompt, max_tokens)
            data = _post(self.label, self._url(), self._headers(), folded)
        if isinstance(data.get("error"), dict) and not data.get("choices"):
            # OpenRouter can answer 200 with an error object for upstream failures.
            code = data["error"].get("code")
            if code == 429:
                raise AIRateLimited(f"{self.label} request failed: rate limited")
            raise AIServerError(f"{self.label} request failed: upstream error {code}")
        try:
            choice = data["choices"][0]
            content = choice["message"].get("content")
        except (KeyError, IndexError, TypeError, AttributeError) as exc:
            raise AIUnavailable(f"{self.label} returned an unexpected response.") from exc
        if isinstance(content, list):  # Mistral can return typed chunks (text, thinking, ...)
            content = "".join(
                c.get("text", "")
                for c in content
                if isinstance(c, dict) and c.get("type", "text") == "text"
            )
        text = (content or "").strip()
        if not text:
            why = (
                "truncated by the token limit"
                if choice.get("finish_reason") == "length"
                else "empty"
            )
            raise AIUnavailable(f"{self.label} returned no text ({why}).")
        u = data.get("usage") or {}
        return AIResult(
            text=text,
            model=str(data.get("model") or self._model),
            input_tokens=u.get("prompt_tokens"),
            output_tokens=u.get("completion_tokens"),
        )


class MistralProvider(_ChatCompletions):
    """https://docs.mistral.ai/api : POST /v1/chat/completions with a Bearer key."""

    name = "mistral"
    label = "Mistral"
    headroom = 2

    def _url(self) -> str:
        return "https://api.mistral.ai/v1/chat/completions"


class OpenRouterProvider(_ChatCompletions):
    """https://openrouter.ai/docs : OpenAI-compatible; model ids look like `vendor/model`."""

    name = "openrouter"
    label = "OpenRouter"
    headroom = 4

    def _url(self) -> str:
        return "https://openrouter.ai/api/v1/chat/completions"

    def _headers(self) -> dict[str, str]:
        h = super()._headers()
        s = get_settings()
        h["X-Title"] = s.openrouter_app_name or "BrandPilot"  # optional app attribution
        if s.openrouter_site_url:
            h["HTTP-Referer"] = s.openrouter_site_url
        return h


class EdenAIProvider(_ChatCompletions):
    """https://www.edenai.co/docs/v3 : one OpenAI-compatible endpoint for hundreds of models;
    model ids look like `vendor/model`. Many are reasoning models, hence the headroom."""

    name = "edenai"
    label = "Eden AI"
    headroom = 4
    fold_system_on_reject = True

    def _url(self) -> str:
        return "https://api.edenai.run/v3/chat/completions"


class AIMLAPIProvider(_ChatCompletions):
    """https://docs.aimlapi.com : OpenAI-compatible gateway at api.aimlapi.com/v1."""

    name = "aimlapi"
    label = "AI/ML API"
    headroom = 4
    fold_system_on_reject = True

    def _url(self) -> str:
        return "https://api.aimlapi.com/v1/chat/completions"


class CloudflareProvider(_ChatCompletions):
    """https://developers.cloudflare.com/workers-ai/ : the account-scoped OpenAI-compatible
    endpoint. Needs the account id as well as the token; model ids look like `@cf/vendor/model`."""

    name = "cloudflare"
    label = "Cloudflare Workers AI"
    headroom = 2

    def __init__(self, api_key: str, model: str, account_id: str) -> None:
        super().__init__(api_key, model)
        self._account = account_id

    def _url(self) -> str:
        return (
            f"https://api.cloudflare.com/client/v4/accounts/{self._account}/ai/v1/chat/completions"
        )


# ------------------------------------------------------------------ live model lists
def list_models(provider: str, key: str, account_id: str = "") -> list[dict]:
    """The models the provider says this key can use, from its own listing endpoint.
    Returns [{id, label, context, price_in, price_out, free}] with None where unknown."""
    auth = {"Authorization": f"Bearer {key}"}
    out: list[dict] = []
    if provider == "mistral":
        d = _request("Mistral", "GET", "https://api.mistral.ai/v1/models", auth, timeout=20)
        for m in d.get("data", []):
            if (m.get("capabilities") or {}).get("completion_chat") is False or m.get(
                "deprecation"
            ):
                continue
            out.append(
                {
                    "id": m["id"],
                    "label": m.get("name") or m["id"],
                    "context": m.get("max_context_length"),
                }
            )
    elif provider == "openrouter":
        d = _request("OpenRouter", "GET", "https://openrouter.ai/api/v1/models", auth, timeout=20)
        for m in d.get("data", []):
            if "text" not in (m.get("architecture") or {}).get("output_modalities", ["text"]):
                continue
            p = m.get("pricing") or {}
            try:
                pin, pout = float(p["prompt"]) * 1e6, float(p["completion"]) * 1e6
            except (KeyError, TypeError, ValueError):
                pin = pout = None
            out.append(
                {
                    "id": m["id"],
                    "label": m.get("name") or m["id"],
                    "context": m.get("context_length"),
                    "price_in": pin,
                    "price_out": pout,
                    "free": pin == 0 and pout == 0,
                }
            )
    elif provider == "edenai":
        d = _request("Eden AI", "GET", "https://api.edenai.run/v3/models", auth, timeout=30)
        for m in d.get("data", []):
            outs = (m.get("capabilities") or {}).get("output_modalities", ["text"])
            if "text" not in outs or m.get("retirement_date"):
                continue
            p = m.get("pricing") or {}
            try:
                pin, pout = (
                    float(p["input_cost_per_token"]) * 1e6,
                    float(p["output_cost_per_token"]) * 1e6,
                )
            except (KeyError, TypeError, ValueError):
                pin = pout = None
            out.append(
                {
                    "id": m["id"],
                    "label": m.get("model_name") or m["id"],
                    "context": m.get("context_length"),
                    "price_in": pin,
                    "price_out": pout,
                    "free": pin == 0 and pout == 0,
                }
            )
    elif provider == "aimlapi":
        d = _request("AI/ML API", "GET", "https://api.aimlapi.com/v1/models", auth, timeout=30)
        for m in d.get("data", []):
            if m.get("type") != "openai/chat-completions":
                continue
            info = m.get("info") or {}
            out.append(
                {
                    "id": m["id"],
                    "label": info.get("name") or m["id"],
                    "context": info.get("contextLength"),
                }
            )
    elif provider == "groq":
        d = _request("Groq", "GET", "https://api.groq.com/openai/v1/models", auth, timeout=20)
        for m in d.get("data", []):
            if m.get("active", True):
                out.append({"id": m["id"], "label": m["id"], "context": m.get("context_window")})
    elif provider == "gemini":
        d = _request(
            "Gemini",
            "GET",
            "https://generativelanguage.googleapis.com/v1beta/models",
            {"x-goog-api-key": key},
            params={"pageSize": 200},
            timeout=20,
        )
        for m in d.get("models", []):
            if "generateContent" in m.get("supportedGenerationMethods", []):
                mid = str(m.get("name", "")).removeprefix("models/")
                out.append(
                    {
                        "id": mid,
                        "label": m.get("displayName") or mid,
                        "context": m.get("inputTokenLimit"),
                    }
                )
    elif provider == "cloudflare":
        if not account_id:
            raise AIAuthError("Cloudflare needs the Account ID as well as the token.")
        d = _request(
            "Cloudflare",
            "GET",
            f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/models/search",
            auth,
            params={"task": "Text Generation", "per_page": 100},
            timeout=20,
        )
        for m in d.get("result", []):
            if m.get("name"):
                out.append({"id": m["name"], "label": m["name"].split("/")[-1], "context": None})
    else:
        raise AIUnavailable("Unknown provider.")
    return sorted(out, key=lambda m: (not m.get("free"), m["id"]))  # free models first


def timed(fn):
    """Run fn and return (result, milliseconds)."""
    t0 = time.perf_counter()
    r = fn()
    return r, int((time.perf_counter() - t0) * 1000)
