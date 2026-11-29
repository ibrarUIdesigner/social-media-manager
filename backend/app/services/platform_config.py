# ruff: noqa: E501  (user-facing help strings are kept on one line each)
"""Developer-app credentials and connection settings entered in the UI instead of .env.

Stored values override the matching environment value. The adapters keep reading
`get_settings()`, so nothing else changes: after every save the stored values are applied onto
that settings object, and clearing a value restores whatever .env provided.

Secrets are AES-GCM encrypted with TOKEN_ENCRYPTION_KEY (which must stay in .env, since it is
what protects everything else) and are never returned by the API: only "is set" and the source.
"""

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.crypto import CryptoNotConfigured, decrypt, encrypt
from app.models import PlatformSetting, User
from app.services.accounts import redirect_uri
from app.services.workspaces import audit


class ConfigError(Exception):
    """User-presentable validation problem (never contains a secret)."""


@dataclass(frozen=True)
class Field:
    key: str  # also the Settings attribute name
    label: str
    kind: str  # text | secret | url | bool | version
    help: str = ""
    placeholder: str = ""


GROUPS: dict[str, dict] = {
    "meta": {
        "label": "Meta (Facebook and Instagram)",
        "platforms": ["facebook", "instagram"],
        "docs": "https://developers.facebook.com/apps/",
        "steps": [
            "Create an app of type Business at developers.facebook.com and add Facebook Login.",
            "Copy the App ID and App Secret from App settings > Basic into the fields here.",
            "Under Facebook Login > Settings, add both redirect URIs shown below as Valid OAuth Redirect URIs.",
            "While the app is in development mode, add yourself as an app Admin or Tester.",
        ],
        "fields": [
            Field("meta_app_id", "App ID", "text", "Not secret. Shown in App settings > Basic."),
            Field(
                "meta_app_secret", "App secret", "secret", "Encrypted at rest. Never shown again."
            ),
            Field(
                "meta_graph_version",
                "Graph API version",
                "version",
                "Leave as is unless Meta retires it.",
                "v21.0",
            ),
            Field(
                "meta_request_engagement_scopes",
                "Request comment permissions",
                "bool",
                "Asks for the extra permissions needed to read and answer comments. Needs Meta app review; reconnect after changing.",
            ),
        ],
    },
    "linkedin": {
        "label": "LinkedIn",
        "platforms": ["linkedin"],
        "docs": "https://www.linkedin.com/developers/apps",
        "steps": [
            "Create an app at linkedin.com/developers and request the Share on LinkedIn product.",
            "Copy the Client ID and Primary Client Secret from the Auth tab.",
            "Add the redirect URI shown below under Authorized redirect URLs.",
        ],
        "fields": [
            Field("linkedin_client_id", "Client ID", "text", "Not secret."),
            Field(
                "linkedin_client_secret",
                "Client secret",
                "secret",
                "Encrypted at rest. Never shown again.",
            ),
        ],
    },
    "x": {
        "label": "X",
        "platforms": ["x"],
        "docs": "https://developer.x.com/en/portal/dashboard",
        "steps": [
            "Create a project and app in the X developer portal and enable OAuth 2.0 with read and write.",
            "Set the app type to Web App and copy the Client ID and Client Secret.",
            "Add the redirect URI shown below as a Callback URI.",
        ],
        "fields": [
            Field("x_client_id", "Client ID", "text", "Not secret."),
            Field(
                "x_client_secret",
                "Client secret",
                "secret",
                "Encrypted at rest. Never shown again.",
            ),
        ],
    },
    "ai_gemini": {
        "label": "Gemini",
        "platforms": [],
        "docs": "https://aistudio.google.com/apikey",
        "steps": ["Create an API key in Google AI Studio and paste it here."],
        "fields": [
            Field("gemini_api_key", "API key", "secret", "Encrypted at rest. Never shown again.")
        ],
    },
    "ai_groq": {
        "label": "Groq",
        "platforms": [],
        "docs": "https://console.groq.com/keys",
        "steps": ["Create an API key in the Groq console and paste it here."],
        "fields": [
            Field("groq_api_key", "API key", "secret", "Encrypted at rest. Never shown again.")
        ],
    },
    "ai_mistral": {
        "label": "Mistral",
        "platforms": [],
        "docs": "https://console.mistral.ai/api-keys",
        "steps": ["Create an API key in the Mistral console and paste it here."],
        "fields": [
            Field("mistral_api_key", "API key", "secret", "Encrypted at rest. Never shown again.")
        ],
    },
    "ai_cloudflare": {
        "label": "Cloudflare Workers AI",
        "platforms": [],
        "docs": "https://dash.cloudflare.com/profile/api-tokens",
        "steps": [
            "In the Cloudflare dashboard, copy your Account ID (Workers AI > Use REST API shows it).",
            "Create an API token with the Workers AI permission and paste it here.",
        ],
        "fields": [
            Field(
                "cloudflare_account_id",
                "Account ID",
                "text",
                "Not secret. Needed to build the Workers AI address.",
            ),
            Field(
                "cloudflare_api_token",
                "API token",
                "secret",
                "Encrypted at rest. Never shown again.",
            ),
        ],
    },
    "ai_edenai": {
        "label": "Eden AI",
        "platforms": [],
        "docs": "https://app.edenai.run/",
        "steps": [
            "Create an API key in your Eden AI account and paste it here. Free models are marked as free when you add models."
        ],
        "fields": [
            Field("edenai_api_key", "API key", "secret", "Encrypted at rest. Never shown again.")
        ],
    },
    "ai_aimlapi": {
        "label": "AI/ML API",
        "platforms": [],
        "docs": "https://aimlapi.com/app/keys",
        "steps": [
            "Create an API key at aimlapi.com and paste it here. The account needs credit before models answer."
        ],
        "fields": [
            Field("aimlapi_api_key", "API key", "secret", "Encrypted at rest. Never shown again.")
        ],
    },
    "ai_openrouter": {
        "label": "OpenRouter",
        "platforms": [],
        "docs": "https://openrouter.ai/keys",
        "steps": [
            "Create an API key at openrouter.ai/keys and paste it here. Add credit if you use paid models."
        ],
        "fields": [
            Field(
                "openrouter_api_key", "API key", "secret", "Encrypted at rest. Never shown again."
            ),
            Field(
                "openrouter_site_url",
                "Your site address",
                "url",
                "Optional. Sent to OpenRouter for app attribution.",
                "https://your-site.example.com",
            ),
        ],
    },
    "general": {
        "label": "Connection settings",
        "platforms": [],
        "docs": "",
        "steps": [],
        "fields": [
            Field(
                "oauth_redirect_base",
                "Public address for OAuth callbacks",
                "url",
                "Where platforms send you back after you approve access. Blank uses the app address. Use an HTTPS tunnel while developing if a platform refuses http://localhost.",
                "https://your-tunnel.example.com",
            ),
            Field(
                "public_media_base_url",
                "Public address for media (Instagram)",
                "url",
                "Instagram downloads your image from this address, so it must be publicly reachable over HTTPS.",
                "https://your-backend.example.com",
            ),
        ],
    },
}

FIELDS: dict[str, Field] = {f.key: f for g in GROUPS.values() for f in g["fields"]}
_GROUP_OF: dict[str, str] = {f.key: gid for gid, g in GROUPS.items() for f in g["fields"]}
_ENV: dict[str, object] = {}  # .env values of keys currently overridden from the UI


def reload_overrides(db: Session) -> None:
    """Apply stored values onto the settings object. A key is restored to its .env value only
    if this module overrode it earlier, so unrelated changes to settings are never touched."""
    s = get_settings()
    stored = {r.key: r for r in db.scalars(select(PlatformSetting))}
    for key, field in FIELDS.items():
        row = stored.get(key)
        value = None
        if row is not None:
            try:
                value = decrypt(row.value) if row.is_secret else row.value
            except Exception:  # key changed or data damaged: fall back rather than break connecting
                value = None
        if value is None:
            if key in _ENV:
                setattr(s, key, _ENV.pop(key))
            continue
        _ENV.setdefault(key, getattr(s, key))  # remember what .env provided
        setattr(s, key, (value == "true") if field.kind == "bool" else value)


def _source(key: str, stored: set[str]) -> str:
    if key in stored and key in _ENV:  # applied from the UI
        return "app"
    return "env" if getattr(get_settings(), key) not in ("", None, False) else "unset"


def describe(db: Session) -> list[dict]:
    s = get_settings()
    stored = {r.key for r in db.scalars(select(PlatformSetting))}
    out = []
    for gid, g in GROUPS.items():
        fields = []
        for f in g["fields"]:
            current = getattr(s, f.key)
            fields.append(
                {
                    "key": f.key,
                    "label": f.label,
                    "kind": f.kind,
                    "help": f.help,
                    "placeholder": f.placeholder,
                    "source": _source(f.key, stored),
                    "is_set": bool(current),
                    # Only non-secret values are ever sent back.
                    "value": None
                    if f.kind == "secret"
                    else (current if f.kind == "bool" else str(current or "")),
                }
            )
        out.append(
            {
                "id": gid,
                "label": g["label"],
                "platforms": g["platforms"],
                "docs_url": g["docs"],
                "steps": g["steps"],
                "fields": fields,
                "redirect_uris": [{"platform": p, "uri": redirect_uri(p)} for p in g["platforms"]],
                "configured": all(
                    bool(getattr(s, f.key)) for f in g["fields"] if f.kind in ("text", "secret")
                )
                if g["platforms"]
                else None,
            }
        )
    return out


def _clean(field: Field, raw: object) -> str:
    if field.kind == "bool":
        return "true" if raw in (True, "true", "True", 1) else "false"
    v = str(raw).strip()
    if len(v) > 500:
        raise ConfigError(f"{field.label} is too long.")
    if field.kind == "url":
        if not re.match(r"^https?://[^\s/]+", v):
            raise ConfigError(f"{field.label} must start with http:// or https://.")
        v = v.rstrip("/")
    if field.kind == "version" and not re.fullmatch(r"v\d{1,2}\.\d{1,2}", v):
        raise ConfigError(f"{field.label} should look like v21.0.")
    if field.kind in ("text", "secret") and re.search(r"\s", v):
        raise ConfigError(f"{field.label} cannot contain spaces.")
    return v


def save(db: Session, user: User, workspace_id: str | None, group: str, values: dict) -> None:
    if group not in GROUPS:
        raise ConfigError("Unknown settings group.")
    allowed = {f.key: f for f in GROUPS[group]["fields"]}
    unknown = [k for k in values if k not in allowed]
    if unknown:
        raise ConfigError(f"Unknown setting: {unknown[0]}.")
    changed: list[str] = []
    for key, raw in values.items():
        f = allowed[key]
        if f.kind != "bool" and (raw is None or str(raw).strip() == ""):
            continue  # blank means keep what is stored
        v = _clean(f, raw)
        try:
            blob = encrypt(v) if f.kind == "secret" else v
        except CryptoNotConfigured as exc:
            raise ConfigError(
                "TOKEN_ENCRYPTION_KEY is not set in backend/.env, so secrets cannot be stored yet."
            ) from exc
        row = db.get(PlatformSetting, key)
        if row is None:
            db.add(
                PlatformSetting(
                    key=key, value=blob, is_secret=f.kind == "secret", updated_by=user.id
                )
            )
        else:
            row.value, row.is_secret, row.updated_by = blob, f.kind == "secret", user.id
        changed.append(key)
    # Audit the names only, never the values.
    audit(
        db, user, workspace_id, "platform_config.save", "platform_setting", group, {"keys": changed}
    )
    db.commit()
    reload_overrides(db)


def clear(db: Session, user: User, workspace_id: str | None, key: str) -> None:
    if key not in FIELDS:
        raise ConfigError("Unknown setting.")
    row = db.get(PlatformSetting, key)
    if row is not None:
        db.delete(row)
    audit(
        db,
        user,
        workspace_id,
        "platform_config.clear",
        "platform_setting",
        _GROUP_OF[key],
        {"keys": [key]},
    )
    db.commit()
    reload_overrides(db)
