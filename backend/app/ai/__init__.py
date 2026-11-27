from app.ai.base import AIProvider, AIUnavailable
from app.core.config import get_settings


def get_ai_provider() -> AIProvider:
    """Provider is chosen by config (AI_PROVIDER), so swapping is a config change."""
    s = get_settings()
    if s.ai_provider == "claude":
        if not s.anthropic_api_key:
            raise AIUnavailable("AI_PROVIDER=claude but ANTHROPIC_API_KEY is not set.")
        from app.ai.claude import ClaudeProvider

        return ClaudeProvider(s.anthropic_api_key, s.ai_model)
    raise AIUnavailable("No AI provider configured. Set AI_PROVIDER and the matching API key.")
