from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    display_name: str = Field(min_length=1, max_length=120)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str
    password: str = Field(min_length=10, max_length=128)


class UserOut(ORM):
    id: str
    email: EmailStr
    display_name: str


class WorkspaceIn(BaseModel):
    type: str = Field(pattern="^(personal|agency)$")
    name: str = Field(min_length=1, max_length=120)
    timezone: str = "UTC"


class WorkspaceOut(ORM):
    id: str
    type: str
    name: str
    slug: str
    timezone: str


class BrandProfileIn(BaseModel):
    display_name: str = Field(max_length=120)
    headline: str = Field(max_length=500)
    bio: str = Field(max_length=4000)
    tone: str = Field(max_length=1000)
    audience: str = Field(max_length=1000)
    services: list[str] = Field(max_length=30)
    pillars: list[str] = Field(max_length=20)
    ctas: list[str] = Field(max_length=20)
    banned_topics: list[str] = Field(max_length=50)
    links: list[str] = Field(max_length=20)
    confirm: bool = False


class BrandProfileOut(ORM):
    display_name: str
    headline: str
    bio: str
    tone: str
    audience: str
    services: list[str]
    pillars: list[str]
    ctas: list[str]
    banned_topics: list[str]
    links: list[str]
    is_confirmed: bool
    updated_at: datetime


class FactIn(BaseModel):
    statement: str = Field(min_length=3, max_length=1000)
    source_note: str = Field(default="", max_length=1000)


class FactPatch(BaseModel):
    statement: str | None = Field(default=None, min_length=3, max_length=1000)
    source_note: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None


class FactOut(ORM):
    id: str
    statement: str
    source_note: str
    verified_at: datetime
    is_active: bool


class AuditOut(ORM):
    id: str
    action: str
    entity_type: str
    entity_id: str
    details: dict
    created_at: datetime


class AITestIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)


class AITestOut(BaseModel):
    text: str
    model: str
    input_tokens: int | None
    output_tokens: int | None
    facts_in_context: int


class PlatformOut(BaseModel):
    platform: str
    label: str
    configured: bool
    env_vars: list[str]


class PlatformsOut(BaseModel):
    platforms: list[PlatformOut]
    encryption_ready: bool


class SocialAccountOut(ORM):
    id: str
    platform: str
    mode: str
    handle: str
    display_name: str
    status: str
    status_detail: str
    capabilities: dict
    connected_at: datetime | None
    last_checked_at: datetime | None
    audience: str = ""
    pillars: list[str] = []
    focus: str = ""


class PageProfileIn(BaseModel):
    audience: str = Field(default="", max_length=1000)
    pillars: list[str] = Field(default_factory=list, max_length=12)
    focus: str = Field(default="", max_length=1000)


class ConnectOut(BaseModel):
    auth_url: str


class FallbackIn(BaseModel):
    platform: str = Field(pattern="^(linkedin|x|facebook|instagram)$")
    handle: str = Field(min_length=1, max_length=160)
