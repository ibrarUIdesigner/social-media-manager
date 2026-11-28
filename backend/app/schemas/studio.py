from datetime import datetime

from pydantic import BaseModel, Field


class GenerateIn(BaseModel):
    mode: str = Field(default="generate", pattern="^(generate|repurpose)$")
    brief: str = Field(min_length=3, max_length=8000)
    pillar: str = Field(default="", max_length=120)
    audience: str = Field(default="", max_length=1000)
    platforms: list[str] = Field(min_length=1, max_length=4)
    instruction: str = Field(default="", max_length=500)
    # platform -> social account id, for workspaces with several pages or profiles
    accounts: dict[str, str] = Field(default_factory=dict, max_length=4)


class VariantOut(BaseModel):
    id: str
    platform: str
    body: str
    hashtags: list[str]
    cta: str
    media_suggestion: str
    status: str
    importance: str
    requires_approval: bool
    claims: list[dict]
    claims_verified: bool
    flags: list[str]
    problems: list[str]
    ai_metadata: dict
    scheduled_for: datetime | None
    updated_at: datetime
    media: list[dict] = []
    social_account_id: str | None = None
    platform_post_id: str | None = None
    published_at: datetime | None = None
    next_attempt_at: datetime | None = None
    last_error: str = ""
    attempt_count: int = 0


class ContentItemOut(BaseModel):
    id: str
    title: str
    pillar: str
    target_audience: str
    brief: str
    mode: str
    importance: str
    created_at: datetime
    variants: list[VariantOut]
    missing_platforms: list[str] = []


class VariantPatch(BaseModel):
    body: str = Field(max_length=70000)
    hashtags: list[str] = Field(max_length=30)
    cta: str = Field(default="", max_length=1000)
    media_suggestion: str = Field(default="", max_length=1000)


class RegenerateIn(BaseModel):
    instruction: str = Field(default="", max_length=500)


class ImagePromptIn(BaseModel):
    instruction: str = Field(default="", max_length=500)
    # The editor's current text, so the prompt matches what the owner sees (not saved).
    body: str | None = Field(default=None, max_length=10000)
    cta: str | None = Field(default=None, max_length=1000)
    hashtags: list[str] | None = Field(default=None, max_length=30)
    include_text: bool = True  # headline, subline and CTA written onto the image


class UsageFeatureOut(BaseModel):
    feature: str
    calls: int
    input_tokens: int
    output_tokens: int


class UsageOut(BaseModel):
    calls: int
    failed_calls: int
    input_tokens: int
    output_tokens: int
    cost_usd: float | None
    cost_note: str
    by_feature: list[UsageFeatureOut]
