"""Choosing the model for a task, with bounded retries and an explicit, opt-in fallback.

Rules (so cost and behaviour stay predictable):
- One model answers each request. Another is tried only after the first fails, never in parallel.
- The owner decides, per task, which models may serve it and in which order. Nothing outside that
  list is ever used.
- A model after the first is used only if the owner marked it "allow as fallback".
- A rate-limited or failing model rests for a while, so it is not hammered on every request.
- With no routes configured, behaviour is exactly what it was: the single provider from AI_PROVIDER.
"""

import time
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import http_providers as hp
from app.ai.base import (
    AIAuthError,
    AIProvider,
    AIRateLimited,
    AIResult,
    AIUnavailable,
)
from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models import AIModel, AIRoute

# What each kind of task is for. The hint only describes what to consider when ordering models;
# nothing here assumes which model is better at it.
TASKS: dict[str, tuple[str, str]] = {
    "default": ("Everything else", "Used when a task has no route of its own."),
    "content": ("Writing posts", "Writing quality and brand voice."),
    "adapt": ("Repurposing", "Accuracy and platform-specific formatting."),
    "short": (
        "Short rewrites and replies",
        "Speed and efficiency: captions, regenerate, replies, image prompts.",
    ),
    "ideas": ("Post ideas", "Creativity and relevance."),
    "plan": ("Content planning", "Coherence and instruction following over long output."),
    "analysis": ("Analysis and strategy", "Careful reading of data and pages."),
}

PROVIDERS: dict[str, str] = {
    "gemini": "Gemini",
    "groq": "Groq",
    "mistral": "Mistral",
    "cloudflare": "Cloudflare Workers AI",
    "openrouter": "OpenRouter",
    "edenai": "Eden AI",
    "aimlapi": "AI/ML API",
    "claude": "Claude",
}
GROUP_OF = {
    p: f"ai_{p}"
    for p in ("gemini", "groq", "mistral", "cloudflare", "openrouter", "edenai", "aimlapi")
}

_sleep = time.sleep  # tests replace this so retries do not wait


def key_of(provider: str) -> str:
    s = get_settings()
    return {
        "gemini": s.gemini_api_key,
        "groq": s.groq_api_key,
        "mistral": s.mistral_api_key,
        "cloudflare": s.cloudflare_api_token,
        "openrouter": s.openrouter_api_key,
        "edenai": s.edenai_api_key,
        "aimlapi": s.aimlapi_api_key,
        "claude": s.anthropic_api_key,
    }.get(provider, "")


def configured(provider: str) -> bool:
    if provider == "cloudflare":
        return bool(key_of(provider) and get_settings().cloudflare_account_id)
    return bool(key_of(provider))


def build(provider: str, model: str) -> AIProvider:
    s = get_settings()
    key = key_of(provider)
    if not configured(provider):
        raise AIUnavailable(f"{PROVIDERS.get(provider, provider)} is not configured.")
    if provider == "gemini":
        return hp.GeminiProvider(key, model)
    if provider == "groq":
        return hp.GroqProvider(key, model)
    if provider == "mistral":
        return hp.MistralProvider(key, model)
    if provider == "openrouter":
        return hp.OpenRouterProvider(key, model)
    if provider == "edenai":
        return hp.EdenAIProvider(key, model)
    if provider == "aimlapi":
        return hp.AIMLAPIProvider(key, model)
    if provider == "cloudflare":
        return hp.CloudflareProvider(key, model, s.cloudflare_account_id)
    if provider == "claude":
        from app.ai.claude import ClaudeProvider

        return ClaudeProvider(key, model)
    raise AIUnavailable("Unknown AI provider.")


def legacy() -> tuple[str, str] | None:
    """The single provider chosen by AI_PROVIDER, as before routing existed."""
    s = get_settings()
    p = s.ai_provider
    model = {
        "claude": s.ai_model,
        "gemini": s.gemini_model,
        "groq": s.groq_model,
        "mistral": s.mistral_model,
        "cloudflare": s.cloudflare_model,
        "openrouter": s.openrouter_model,
        "edenai": s.edenai_model,
        "aimlapi": s.aimlapi_model,
    }.get(p, "")
    return (p, model) if p in PROVIDERS and configured(p) and model else None


# ------------------------------------------------------------------ live state (this process)
@dataclass
class _State:
    cool_until: float = 0.0
    reason: str = ""
    ema_ms: float | None = None


_STATE: dict[tuple[str, str], _State] = {}


def _st(provider: str, model: str) -> _State:
    return _STATE.setdefault((provider, model), _State())


def reset_state() -> None:
    _STATE.clear()


def cooldown_info() -> list[dict]:
    now = time.monotonic()
    return [
        {"provider": p, "model": m, "seconds": int(s.cool_until - now), "reason": s.reason}
        for (p, m), s in _STATE.items()
        if s.cool_until > now
    ]


def observed_ms(provider: str, model: str) -> float | None:
    return _STATE.get((provider, model), _State()).ema_ms


# ------------------------------------------------------------------ resolution
@dataclass(frozen=True)
class Entry:
    provider: str
    model: str
    label: str = ""
    allow_fallback: bool = False
    price_in: float | None = None
    price_out: float | None = None


@dataclass
class Plan:
    task: str
    chain: list[Entry]
    fallback: bool
    strategy: str = "manual"
    source: str = "route"  # route | default | legacy


def _order(chain: list[Entry], strategy: str) -> list[Entry]:
    if strategy == "cheapest":

        def cost(e: Entry) -> float:
            return (
                (e.price_in or 0) + (e.price_out or 0)
                if e.price_in is not None and e.price_out is not None
                else float("inf")
            )

        return sorted(chain, key=cost)
    if strategy == "fastest":
        return sorted(chain, key=lambda e: observed_ms(e.provider, e.model) or float("inf"))
    return chain


def plan_for(db: Session, task: str) -> Plan:
    task = task if task in TASKS else "default"
    for name, source in ((task, "route"), ("default", "default")):
        route = db.get(AIRoute, name)
        if route is None or not route.model_ids:
            continue
        rows = {m.id: m for m in db.scalars(select(AIModel).where(AIModel.id.in_(route.model_ids)))}
        chain = [
            Entry(
                m.provider,
                m.model_id,
                m.label,
                m.allow_fallback,
                m.price_in_per_mtok,
                m.price_out_per_mtok,
            )
            for i in route.model_ids
            if (m := rows.get(i)) and m.enabled and configured(m.provider)
        ]
        if chain:
            return Plan(task, _order(chain, route.strategy), route.fallback, route.strategy, source)
    lg = legacy()
    if lg:
        return Plan(task, [Entry(lg[0], lg[1])], False, "manual", "legacy")
    raise AIUnavailable(
        "No AI provider configured. Add a provider key and a model on the AI models page, "
        "or set AI_PROVIDER in backend/.env."
    )


# ------------------------------------------------------------------ the provider handed to callers
class RoutedProvider:
    """Looks like any provider to existing code (`generate(system, prompt, max_tokens)`)."""

    def __init__(self, plan: Plan) -> None:
        self.plan = plan
        self._used: str | None = None
        self.last_attempts: list[dict] = []  # failed tries of the latest call, for usage records

    @property
    def name(self) -> str:
        return self._used or self.plan.chain[0].provider

    def _try(self, e: Entry, system: str, prompt: str, max_tokens: int) -> AIResult:
        """One model, with bounded retries for transient trouble."""
        p = build(e.provider, e.model)
        s = get_settings()
        tries = 0
        while True:
            t0 = time.perf_counter()
            try:
                res = p.generate(system, prompt, max_tokens)
            except AIRateLimited as exc:
                if tries < 1 and (exc.retry_after is not None and exc.retry_after <= 5):
                    tries += 1
                    _sleep(exc.retry_after)
                    continue
                raise
            except AIUnavailable as exc:
                limit = 1 if exc.__class__.__name__ == "AITimeout" else s.ai_max_retries
                if exc.transient and tries < limit:
                    tries += 1
                    _sleep(min(0.8 * 2 ** (tries - 1), 4.0))
                    continue
                raise
            ms = int((time.perf_counter() - t0) * 1000)
            st = _st(e.provider, e.model)
            st.ema_ms = ms if st.ema_ms is None else 0.7 * st.ema_ms + 0.3 * ms
            st.cool_until = 0.0
            res.provider = e.provider
            res.latency_ms = ms
            return res

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult:
        attempts: list[dict] = []
        chain = self.plan.chain
        now = time.monotonic
        for i, e in enumerate(chain):
            if i > 0 and not (self.plan.fallback and e.allow_fallback):
                continue  # never fall back to a model the owner did not allow
            st = _st(e.provider, e.model)
            others = any(
                j != i and (j == 0 or (self.plan.fallback and chain[j].allow_fallback))
                for j in range(len(chain))
            )
            if st.cool_until > now() and others and i < len(chain) - 1:
                attempts.append(
                    {
                        "provider": e.provider,
                        "model": e.model,
                        "kind": "resting",
                        "error": st.reason,
                    }
                )
                continue
            try:
                res = self._try(e, system, prompt, max_tokens)
            except AIUnavailable as exc:
                kind = exc.__class__.__name__.removeprefix("AI").lower()
                attempts.append(
                    {
                        "provider": e.provider,
                        "model": e.model,
                        "kind": kind,
                        "error": str(exc)[:200],
                    }
                )
                if isinstance(exc, AIRateLimited):
                    st.cool_until, st.reason = now() + max(exc.retry_after or 0, 60), "rate limited"
                elif isinstance(exc, AIAuthError):
                    st.cool_until, st.reason = now() + 300, "key rejected"
                elif exc.transient:
                    st.cool_until, st.reason = now() + 30, "recent failures"
                if not exc.fallback_ok:
                    self.last_attempts = attempts
                    raise AIUnavailable(str(exc), attempts) from exc
                continue
            self._used = e.provider
            self.last_attempts = attempts
            res.attempts = attempts
            return res
        self._used = chain[0].provider
        self.last_attempts = attempts
        tried = (
            "; ".join(f"{a['provider']} ({a['kind']})" for a in attempts)
            or "no model was available"
        )
        raise AIUnavailable(f"The AI request failed. Tried: {tried}.", attempts)


def get_ai_provider(task: str = "default") -> RoutedProvider:
    """The provider for a kind of task. Callers use it exactly like a single provider."""
    with SessionLocal() as db:
        return RoutedProvider(plan_for(db, task))
