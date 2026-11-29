from dataclasses import dataclass, field
from typing import Protocol


class AIUnavailable(Exception):
    """Raised when no AI provider is configured or the provider call fails.

    Subclasses say why, so the router can decide between retrying, falling back and giving up.
    Messages never contain keys or request bodies."""

    transient = False  # worth retrying the same model shortly
    fallback_ok = True  # worth trying another configured model

    def __init__(self, message: str = "", attempts: list[dict] | None = None) -> None:
        super().__init__(message)
        self.attempts = attempts or []


class AIRateLimited(AIUnavailable):
    transient = True

    def __init__(self, message: str = "", retry_after: float | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class AITimeout(AIUnavailable):
    transient = True


class AIServerError(AIUnavailable):
    transient = True


class AIAuthError(AIUnavailable):
    """Bad or missing key, or no credit. Retrying cannot help; another provider may."""


class AIBadRequest(AIUnavailable):
    """The provider rejected this request (for example a prompt too long for the model).
    The same request would fail on the next model for the same reason, so no fallback."""

    fallback_ok = False


@dataclass
class AIResult:
    text: str
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None
    provider: str | None = None  # the provider that actually answered
    attempts: list[dict] = field(default_factory=list)  # failed tries before this answer
    latency_ms: int | None = None


class AIProvider(Protocol):
    name: str

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult: ...
