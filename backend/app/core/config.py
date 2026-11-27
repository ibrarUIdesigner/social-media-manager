from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]  # backend/


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env", extra="ignore", validate_default=True
    )

    @field_validator("database_url")
    @classmethod
    def _absolute_sqlite(cls, v: str) -> str:
        """Resolve relative SQLite paths against backend/ so cwd never matters."""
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
    dev_print_reset_links: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
