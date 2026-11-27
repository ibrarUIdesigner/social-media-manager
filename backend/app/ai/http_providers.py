"""Gemini and Groq providers over plain REST (httpx; no extra dependency)."""

import httpx

from app.ai.base import AIResult, AIUnavailable

_TIMEOUT = 60.0


def _post(label: str, url: str, headers: dict[str, str], body: dict) -> dict:
    try:
        r = httpx.post(url, headers=headers, json=body, timeout=_TIMEOUT)
        r.raise_for_status()
        return r.json()
    except httpx.HTTPStatusError as exc:
        # Surface status only - never the request (keys) or full response body.
        raise AIUnavailable(f"{label} request failed: HTTP {exc.response.status_code}") from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise AIUnavailable(f"{label} request failed: {type(exc).__name__}") from exc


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
