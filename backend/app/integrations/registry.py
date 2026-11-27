from app.integrations.base import PlatformAdapter
from app.integrations.facebook.adapter import FacebookAdapter
from app.integrations.instagram.adapter import InstagramAdapter
from app.integrations.linkedin.adapter import LinkedInAdapter
from app.integrations.x.adapter import XAdapter

PLATFORMS = ("linkedin", "x", "facebook", "instagram")
_ADAPTERS: dict[str, PlatformAdapter] = {
    "linkedin": LinkedInAdapter(),
    "x": XAdapter(),
    "facebook": FacebookAdapter(),
    "instagram": InstagramAdapter(),
}


def get_adapter(platform: str) -> PlatformAdapter:
    try:
        return _ADAPTERS[platform]
    except KeyError as exc:
        raise KeyError(f"Unknown platform: {platform}") from exc
