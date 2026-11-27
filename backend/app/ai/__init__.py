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
    if s.ai_provider == "gemini":
        if not s.gemini_api_key:
            raise AIUnavailable("AI_PROVIDER=gemini but GEMINI_API_KEY is not set.")
        from app.ai.http_providers import GeminiProvider

        return GeminiProvider(s.gemini_api_key, s.gemini_model)
    if s.ai_provider == "groq":
        if not s.groq_api_key:
            raise AIUnavailable("AI_PROVIDER=groq but GROQ_API_KEY is not set.")
        from app.ai.http_providers import GroqProvider

        return GroqProvider(s.groq_api_key, s.groq_model)
    raise AIUnavailable("No AI provider configured. Set AI_PROVIDER and the matching API key.")
