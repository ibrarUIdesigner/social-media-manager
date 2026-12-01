from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]  # backend/


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env", extra="ignore", validate_default=True
    )

    @field_validator("ai_price_input_per_mtok", "ai_price_output_per_mtok", mode="before")
    @classmethod
    def _blank_price_is_unset(cls, v):
        return 0 if isinstance(v, str) and not v.strip() else v

    @field_validator("database_url")
    @classmethod
    def _absolute_sqlite(cls, v: str) -> str:
        """Resolve relative SQLite paths against backend/ so cwd never matters.

        Also maps plain postgres:// / postgresql:// URLs (Neon, Vercel) to the psycopg 3 driver.
        """
        for plain in ("postgres://", "postgresql://"):
            if v.startswith(plain):
                return "postgresql+psycopg://" + v[len(plain) :]
        prefix = "sqlite:///"
        if v.startswith(prefix) and not Path(v[len(prefix) :]).is_absolute():
            return f"{prefix}{(BASE_DIR / v[len(prefix) :]).as_posix()}"
        return v

    database_url: str = "sqlite:///./brandpilot.db"
    secret_key: str = "dev-insecure-secret-change-me-in-env-file"
    frontend_origin: str = "http://localhost:5173"
    cookie_secure: bool = False
    access_token_minutes: int = 30
    refresh_token_days: int = 14
    ai_provider: str = "none"
    anthropic_api_key: str = ""
    ai_model: str = "claude-sonnet-5-5"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3-flash-preview"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    mistral_api_key: str = ""
    mistral_model: str = ""
    cloudflare_api_token: str = ""
    cloudflare_account_id: str = ""
    cloudflare_model: str = ""
    openrouter_api_key: str = ""
    openrouter_model: str = ""
    openrouter_site_url: str = ""  # optional app attribution sent to OpenRouter
    openrouter_app_name: str = "BrandPilot"
    edenai_api_key: str = ""
    edenai_model: str = ""
    aimlapi_api_key: str = ""
    aimlapi_model: str = ""
    ai_timeout_seconds: int = 60
    ai_max_retries: int = 2  # extra tries on the same model for timeouts, 5xx and short rate limits
    dev_print_reset_links: bool = False
    # Social integrations. Empty client id => platform "not configured" (fallback mode only).
    token_encryption_key: str = ""  # urlsafe-base64 of 32 random bytes
    oauth_redirect_base: str = ""  # defaults to frontend_origin (Vite proxies /api)
    linkedin_client_id: str = ""
    linkedin_client_secret: str = ""
    x_client_id: str = ""
    x_client_secret: str = ""
    meta_app_id: str = ""
    meta_app_secret: str = ""
    meta_graph_version: str = "v21.0"
    # Optional USD prices per million tokens. Unset (0) means cost is shown as Unavailable.
    ai_price_input_per_mtok: float = 0
    ai_price_output_per_mtok: float = 0
    # Publishing / media
    scheduler_enabled: bool = True
    external_cron: bool = False  # jobs are triggered via /api/cron/* (serverless), not in-process
    auto_migrate: bool = False  # run alembic upgrade head on startup (serverless deploys)
    scheduler_interval_seconds: int = 30
    stuck_publishing_minutes: int = 10
    analytics_interval_minutes: int = 180  # "several times daily"
    # Engagement (Phase 6)
    inbox_interval_minutes: int = 30
    reply_hourly_limit: int = 20  # max replies BrandPilot sends per account per hour
    # Off by default so existing Meta connections keep working. Turn on, then reconnect,
    # to request the extra permissions comment replies need (Meta review required).
    meta_request_engagement_scopes: bool = False
    # Automation (Phase 7)
    automation_interval_minutes: int = 10
    # Email reports go only to the account owner. Blank host means email is unavailable.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_starttls: bool = True
    media_dir: str = ""  # defaults to backend/storage
    # Instagram needs publicly reachable media URLs. Set to your public backend origin
    # (for example an HTTPS tunnel). Blank means Instagram publishing is unavailable.
    public_media_base_url: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
