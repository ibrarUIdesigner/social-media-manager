import anthropic

from app.ai.base import AIResult, AIUnavailable


class ClaudeProvider:
    name = "claude"

    def __init__(self, api_key: str, model: str) -> None:
        self._client = anthropic.Anthropic(api_key=api_key)
        self._model = model

    def generate(self, system: str, prompt: str, max_tokens: int = 800) -> AIResult:
        try:
            msg = self._client.messages.create(
                model=self._model,
                max_tokens=max_tokens,
                system=system,
                messages=[{"role": "user", "content": prompt}],
            )
        except anthropic.APIError as exc:
            # Never include request headers/keys in the surfaced message.
            raise AIUnavailable(f"Claude request failed: {type(exc).__name__}") from exc
        text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
        return AIResult(
            text=text,
            model=self._model,
            input_tokens=msg.usage.input_tokens,
            output_tokens=msg.usage.output_tokens,
        )
