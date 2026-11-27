from dataclasses import dataclass
from typing import Protocol


class AIUnavailable(Exception):
    """Raised when no AI provider is configured or the provider call fails."""


@dataclass
class AIResult:
    text: str
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None


class AIProvider(Protocol):
    name: str

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult: ...
