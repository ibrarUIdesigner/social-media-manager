import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC datetimes on every backend. SQLite drops tzinfo on read, which made
    the API emit times without a UTC marker that browsers then parsed as local time."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value


def _id() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(UTC)


class Timestamps:
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now, onupdate=_now)


class User(Base, Timestamps):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(120))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class RefreshToken(Base, Timestamps):
    __tablename__ = "refresh_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime())
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class PasswordResetToken(Base, Timestamps):
    __tablename__ = "password_reset_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime())
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class Workspace(Base, Timestamps):
    __tablename__ = "workspaces"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    type: Mapped[str] = mapped_column(String(16))  # personal | agency
    name: Mapped[str] = mapped_column(String(120))
    slug: Mapped[str] = mapped_column(String(120), unique=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    profile: Mapped["BrandProfile"] = relationship(back_populates="workspace", uselist=False)


class BrandProfile(Base, Timestamps):
    __tablename__ = "brand_profiles"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), unique=True)
    display_name: Mapped[str] = mapped_column(String(120), default="")
    headline: Mapped[str] = mapped_column(Text, default="")
    bio: Mapped[str] = mapped_column(Text, default="")
    tone: Mapped[str] = mapped_column(Text, default="")
    audience: Mapped[str] = mapped_column(Text, default="")
    services: Mapped[list] = mapped_column(JSON, default=list)
    pillars: Mapped[list] = mapped_column(JSON, default=list)
    ctas: Mapped[list] = mapped_column(JSON, default=list)
    banned_topics: Mapped[list] = mapped_column(JSON, default=list)
    links: Mapped[list] = mapped_column(JSON, default=list)
    # How the brand looks, used to brief image generation: colours as hex values and free text.
    visual_style: Mapped[str] = mapped_column(Text, default="", server_default="")
    brand_colors: Mapped[list] = mapped_column(JSON, default=list)
    is_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    workspace: Mapped[Workspace] = relationship(back_populates="profile")


class VerifiedFact(Base, Timestamps):
    __tablename__ = "verified_facts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    statement: Mapped[str] = mapped_column(Text)
    source_note: Mapped[str] = mapped_column(Text, default="")
    verified_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class AuditLog(Base, Timestamps):
    __tablename__ = "audit_log"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str | None] = mapped_column(
        ForeignKey("workspaces.id"), nullable=True, index=True
    )
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str] = mapped_column(String(60))
    entity_id: Mapped[str] = mapped_column(String(36))
    details: Mapped[dict] = mapped_column(JSON, default=dict)


class SocialAccount(Base, Timestamps):
    __tablename__ = "social_accounts"
    __table_args__ = (UniqueConstraint("workspace_id", "platform", "external_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    platform: Mapped[str] = mapped_column(String(16))  # linkedin | x | facebook | instagram
    mode: Mapped[str] = mapped_column(String(12), default="api")  # api | fallback
    external_id: Mapped[str] = mapped_column(String(120))
    handle: Mapped[str] = mapped_column(String(160), default="")
    display_name: Mapped[str] = mapped_column(String(160), default="")
    # connected | expired | error | disconnected | fallback
    status: Mapped[str] = mapped_column(String(16), default="connected")
    status_detail: Mapped[str] = mapped_column(Text, default="")
    capabilities: Mapped[dict] = mapped_column(JSON, default=dict)
    next_allowed_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    connected_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    last_checked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    # Page/profile details the owner writes, used by Studio ideas and drafts. Platforms do not
    # give us a reliable audience or topic list, so nothing here is guessed.
    audience: Mapped[str] = mapped_column(Text, default="", server_default="")
    pillars: Mapped[list] = mapped_column(JSON, default=list)
    focus: Mapped[str] = mapped_column(Text, default="", server_default="")
    # Visual identity of this page; overrides the brand's when set.
    visual_style: Mapped[str] = mapped_column(Text, default="", server_default="")
    brand_colors: Mapped[list] = mapped_column(JSON, default=list)


class AccountToken(Base, Timestamps):
    __tablename__ = "account_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), unique=True)
    access_token_enc: Mapped[str] = mapped_column(Text)
    refresh_token_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    scopes: Mapped[list] = mapped_column(JSON, default=list)


class PlatformSetting(Base, Timestamps):
    """App-level integration settings entered in the UI (developer app ids, secrets, URLs).

    Overrides the matching .env value. Secrets are AES-GCM encrypted; they never leave the
    backend. Global to the installation (the developer app is shared by every workspace).
    """

    __tablename__ = "platform_settings"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(Text)  # ciphertext when is_secret
    is_secret: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class OAuthState(Base, Timestamps):
    __tablename__ = "oauth_states"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    state_hash: Mapped[str] = mapped_column(String(64), unique=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"))
    platform: Mapped[str] = mapped_column(String(16))
    code_verifier_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime())
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class ContentItem(Base, Timestamps):
    """One master idea; each platform version is a PostVariant."""

    __tablename__ = "content_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    pillar: Mapped[str] = mapped_column(String(120), default="")
    target_audience: Mapped[str] = mapped_column(Text, default="")
    brief: Mapped[str] = mapped_column(Text, default="")  # topic, or source text when repurposing
    mode: Mapped[str] = mapped_column(String(12), default="generate")  # generate | repurpose
    importance: Mapped[str] = mapped_column(String(12), default="routine")
    created_by: Mapped[str] = mapped_column(String(8), default="ai")  # user | ai
    campaign_id: Mapped[str | None] = mapped_column(
        String(36), nullable=True
    )  # FK in campaigns phase
    archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    variants: Mapped[list["PostVariant"]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="PostVariant.created_at"
    )


class PostVariant(Base, Timestamps):
    __tablename__ = "post_variants"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    content_item_id: Mapped[str] = mapped_column(ForeignKey("content_items.id"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    platform: Mapped[str] = mapped_column(String(16))
    social_account_id: Mapped[str | None] = mapped_column(
        ForeignKey("social_accounts.id"), nullable=True
    )
    body: Mapped[str] = mapped_column(Text, default="")  # X threads: posts separated by a --- line
    hashtags: Mapped[list] = mapped_column(JSON, default=list)
    cta: Mapped[str] = mapped_column(Text, default="")
    media_suggestion: Mapped[str] = mapped_column(Text, default="")
    # draft | needs_review | approved | scheduled | publishing | published | failed | cancelled
    status: Mapped[str] = mapped_column(String(16), default="draft")
    importance: Mapped[str] = mapped_column(String(12), default="routine")
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=True)
    claims: Mapped[list] = mapped_column(JSON, default=list)  # [{text, fact_id|null, verified}]
    claims_verified: Mapped[bool] = mapped_column(Boolean, default=True)
    flags: Mapped[list] = mapped_column(JSON, default=list)  # human-readable review reasons
    scheduled_for: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    ai_metadata: Mapped[dict] = mapped_column(JSON, default=dict)
    idempotency_key: Mapped[str] = mapped_column(String(36), unique=True, default=_id)
    # Publishing state
    platform_post_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    next_attempt_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str] = mapped_column(Text, default="")
    publish_progress: Mapped[list] = mapped_column(JSON, default=list)  # ids already posted
    auto_queue: Mapped[bool] = mapped_column(Boolean, default=False)  # user opted this in
    item: Mapped[ContentItem] = relationship(back_populates="variants")


class AIUsage(Base, Timestamps):
    """Every AI call: tokens always, cost only when prices are configured (never guessed)."""

    __tablename__ = "ai_usage"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    feature: Mapped[str] = mapped_column(String(40))
    provider: Mapped[str] = mapped_column(String(30))
    model: Mapped[str] = mapped_column(String(160))
    prompt_version: Mapped[str] = mapped_column(String(30), default="")
    fallback_from: Mapped[str] = mapped_column(String(300), default="", server_default="")
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cost_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    ok: Mapped[bool] = mapped_column(Boolean, default=True)


class MediaAsset(Base, Timestamps):
    __tablename__ = "media_assets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    category: Mapped[str] = mapped_column(String(30), default="uploaded")
    original_name: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str] = mapped_column(String(300))
    mime_type: Mapped[str] = mapped_column(String(60))
    size_bytes: Mapped[int] = mapped_column(Integer)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    alt_text: Mapped[str] = mapped_column(Text, default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    public_token: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)


class VariantMedia(Base):
    __tablename__ = "variant_media"
    __table_args__ = (UniqueConstraint("post_variant_id", "media_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    post_variant_id: Mapped[str] = mapped_column(ForeignKey("post_variants.id"), index=True)
    media_id: Mapped[str] = mapped_column(ForeignKey("media_assets.id"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class Approval(Base, Timestamps):
    __tablename__ = "approvals"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    post_variant_id: Mapped[str] = mapped_column(ForeignKey("post_variants.id"), index=True)
    decided_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    decision: Mapped[str] = mapped_column(String(20))  # approved | rejected
    comment: Mapped[str] = mapped_column(Text, default="")
    acknowledged_flags: Mapped[list] = mapped_column(JSON, default=list)
    decided_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)


class PublishAttempt(Base, Timestamps):
    """One row per attempt, never deleted (history is kept even if content is removed)."""

    __tablename__ = "publish_attempts"
    __table_args__ = (UniqueConstraint("post_variant_id", "attempt_no"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    post_variant_id: Mapped[str] = mapped_column(ForeignKey("post_variants.id"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    attempt_no: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    # started | success | transient_error | permanent_error | skipped
    outcome: Mapped[str] = mapped_column(String(20), default="started")
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_code: Mapped[str] = mapped_column(String(60), default="")
    error_message: Mapped[str] = mapped_column(Text, default="")
    response_excerpt: Mapped[str] = mapped_column(Text, default="")


class AutomationSetting(Base, Timestamps):
    """platform NULL = workspace-wide. Workspace-wide starts paused (AGENTS.md safety rule)."""

    __tablename__ = "automation_settings"
    __table_args__ = (UniqueConstraint("workspace_id", "platform"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    platform: Mapped[str | None] = mapped_column(String(16), nullable=True)
    is_paused: Mapped[bool] = mapped_column(Boolean, default=False)
    paused_reason: Mapped[str] = mapped_column(Text, default="")
    daily_post_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quiet_start: Mapped[str | None] = mapped_column(String(5), nullable=True)  # "HH:MM"
    quiet_end: Mapped[str | None] = mapped_column(String(5), nullable=True)
    max_retries: Mapped[int] = mapped_column(Integer, default=3)
    # Phase 7. Off by default; only affects the per-platform row. Only drafts the user put
    # in the auto-queue are ever published automatically.
    auto_publish_routine: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_daily_cap: Mapped[int] = mapped_column(Integer, default=1)


class PostMetricRaw(Base):
    """Only metrics a platform API actually returned. One row per metric per capture, so
    history is retained. A missing metric is a MetricGap, never a zero."""

    __tablename__ = "post_metrics_raw"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    post_variant_id: Mapped[str] = mapped_column(ForeignKey("post_variants.id"), index=True)
    captured_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now, index=True)
    metric_name: Mapped[str] = mapped_column(String(40))
    value: Mapped[float] = mapped_column(Float)
    period: Mapped[str] = mapped_column(String(20), default="lifetime")


class AccountStatRaw(Base):
    __tablename__ = "account_stats_raw"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), index=True)
    captured_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now, index=True)
    metric_name: Mapped[str] = mapped_column(String(40))
    value: Mapped[float] = mapped_column(Float)


class MetricGap(Base, Timestamps):
    """Why a metric is unavailable: permission | tier | unsupported | not_yet_available."""

    __tablename__ = "metric_gaps"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    post_variant_id: Mapped[str | None] = mapped_column(
        ForeignKey("post_variants.id"), nullable=True, index=True
    )
    social_account_id: Mapped[str | None] = mapped_column(
        ForeignKey("social_accounts.id"), nullable=True, index=True
    )
    metric_name: Mapped[str] = mapped_column(String(40))
    reason: Mapped[str] = mapped_column(String(24))
    checked_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)


class KpiSnapshot(Base, Timestamps):
    """Normalized KPIs derived from raw tables, stored per sync for trend history."""

    __tablename__ = "kpi_snapshots"
    __table_args__ = (UniqueConstraint("workspace_id", "kpi_name", "period_days", "snapshot_date"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    kpi_name: Mapped[str] = mapped_column(String(40))
    period_days: Mapped[int] = mapped_column(Integer)
    snapshot_date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD (UTC)
    period_start: Mapped[datetime] = mapped_column(UTCDateTime())
    period_end: Mapped[datetime] = mapped_column(UTCDateTime())
    value: Mapped[float | None] = mapped_column(Float, nullable=True)
    formula_version: Mapped[str] = mapped_column(String(10), default="v1")
    inputs: Mapped[dict] = mapped_column(JSON, default=dict)


class InboxSyncState(Base, Timestamps):
    """Per-account inbox sync status so the UI can say why nothing arrived."""

    __tablename__ = "inbox_sync_state"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), unique=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    cursor: Mapped[str] = mapped_column(String(200), default="")
    # permission | tier | unsupported | needs_scope | error; empty when the last sync worked
    unavailable_reason: Mapped[str] = mapped_column(String(24), default="")
    detail: Mapped[str] = mapped_column(Text, default="")
    last_new_items: Mapped[int] = mapped_column(Integer, default=0)


class InboxItem(Base, Timestamps):
    """A comment, mention or message someone sent us. `source` is platform (synced through an
    official API) or manual (logged by the user, for example a DM or an email)."""

    __tablename__ = "inbox_items"
    __table_args__ = (UniqueConstraint("workspace_id", "platform", "external_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str | None] = mapped_column(
        ForeignKey("social_accounts.id"), nullable=True, index=True
    )
    platform: Mapped[str] = mapped_column(String(16))
    source: Mapped[str] = mapped_column(String(10), default="platform")  # platform | manual
    kind: Mapped[str] = mapped_column(String(10), default="comment")  # comment | mention | message
    external_id: Mapped[str] = mapped_column(String(200))
    parent_external_id: Mapped[str] = mapped_column(String(200), default="")  # the post or comment
    post_variant_id: Mapped[str | None] = mapped_column(
        ForeignKey("post_variants.id"), nullable=True, index=True
    )
    author_external_id: Mapped[str] = mapped_column(String(120), default="")
    author_handle: Mapped[str] = mapped_column(String(160), default="")
    author_name: Mapped[str] = mapped_column(String(160), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    platform_created_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    # new | replied | ignored | resolved
    status: Mapped[str] = mapped_column(String(10), default="new", index=True)
    # question | lead_signal | complaint | praise | spam | other
    intent: Mapped[str] = mapped_column(String(12), default="other")
    intent_source: Mapped[str] = mapped_column(String(8), default="rules")  # rules | user
    priority: Mapped[str] = mapped_column(String(8), default="normal")  # normal | high
    flags: Mapped[list] = mapped_column(JSON, default=list)
    lead_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    replied_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class Reply(Base, Timestamps):
    """A reply to an inbox item. Nothing is ever sent without the user approving this exact
    text; edits reset approval."""

    __tablename__ = "replies"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    inbox_item_id: Mapped[str] = mapped_column(ForeignKey("inbox_items.id"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    body: Mapped[str] = mapped_column(Text, default="")
    source: Mapped[str] = mapped_column(String(8), default="user")  # ai | user
    # draft | approved | sending | sent | failed
    status: Mapped[str] = mapped_column(String(10), default="draft")
    importance: Mapped[str] = mapped_column(String(10), default="important")
    flags: Mapped[list] = mapped_column(JSON, default=list)
    claims: Mapped[list] = mapped_column(JSON, default=list)
    acknowledged_flags: Mapped[list] = mapped_column(JSON, default=list)
    approved_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    sent_via: Mapped[str] = mapped_column(String(10), default="")  # platform | manual
    platform_reply_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="")
    outcome_unknown: Mapped[bool] = mapped_column(Boolean, default=False)
    ai_metadata: Mapped[dict] = mapped_column(JSON, default=dict)
    idempotency_key: Mapped[str] = mapped_column(String(36), unique=True, default=_id)


class Lead(Base, Timestamps):
    __tablename__ = "leads"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    handle: Mapped[str] = mapped_column(String(160), default="")
    platform: Mapped[str] = mapped_column(String(16), default="")  # empty = not from a platform
    company: Mapped[str] = mapped_column(String(160), default="")
    service_interest: Mapped[str] = mapped_column(String(200), default="")
    # new | contacted | qualified | proposal | won | lost
    stage: Mapped[str] = mapped_column(String(10), default="new", index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    value_amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    next_follow_up_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    lost_reason: Mapped[str] = mapped_column(Text, default="")
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    # recorded = the first interaction BrandPilot saw (a comment on one of our posts);
    # self_reported = you or the lead said how they found you; unknown otherwise.
    attribution_kind: Mapped[str] = mapped_column(String(14), default="unknown")
    attribution_channel: Mapped[str] = mapped_column(String(20), default="")
    attribution_note: Mapped[str] = mapped_column(Text, default="")
    source_inbox_item_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_post_variant_id: Mapped[str | None] = mapped_column(
        ForeignKey("post_variants.id"), nullable=True, index=True
    )
    first_touch_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class LeadEvent(Base):
    """Append-only history of a lead (stage changes, notes, value edits)."""

    __tablename__ = "lead_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.id"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    kind: Mapped[str] = mapped_column(String(12))  # created | stage | note | value | follow_up
    from_stage: Mapped[str] = mapped_column(String(10), default="")
    to_stage: Mapped[str] = mapped_column(String(10), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    actor_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now, index=True)


class Notification(Base, Timestamps):
    """In-app notification. `dedupe_key` makes every event notify once per workspace."""

    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("workspace_id", "dedupe_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    kind: Mapped[str] = mapped_column(String(24))
    severity: Mapped[str] = mapped_column(String(8), default="info")  # info | warn | urgent
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str] = mapped_column(String(200), default="")
    dedupe_key: Mapped[str] = mapped_column(String(160))
    read_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class DailyPlan(Base, Timestamps):
    """What needs attention today, built from the workspace's own data (no AI, no guessing)."""

    __tablename__ = "daily_plans"
    __table_args__ = (UniqueConstraint("workspace_id", "plan_date"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    plan_date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD in the workspace timezone
    items: Mapped[list] = mapped_column(JSON, default=list)


class StrategyReport(Base, Timestamps):
    """AI analysis of measured data. Each recommendation cites metric ids that exist in the
    data bundle; the cited values are resolved by the server, not typed by the model."""

    __tablename__ = "strategy_reports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    user_id: Mapped[str] = mapped_column(String(36))
    period_days: Mapped[int] = mapped_column(Integer, default=30)
    summary: Mapped[str] = mapped_column(Text, default="")
    recommendations: Mapped[list] = mapped_column(JSON, default=list)
    missing_data: Mapped[list] = mapped_column(JSON, default=list)
    sample: Mapped[dict] = mapped_column(JSON, default=dict)
    ai_metadata: Mapped[dict] = mapped_column(JSON, default=dict)


class ReportSetting(Base, Timestamps):
    """Weekly email report to the owner's own address. Needs SMTP configured on the server."""

    __tablename__ = "report_settings"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), unique=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    weekday: Mapped[int] = mapped_column(Integer, default=0)  # 0 = Monday, workspace timezone
    include_strategy: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sent_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="")


class PageSnapshot(Base, Timestamps):
    """What we could read from a connected Page or profile, or what the owner pasted in."""

    __tablename__ = "page_snapshots"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), unique=True)
    fetched_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    about: Mapped[str] = mapped_column(Text, default="")
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(160), default="")
    posts: Mapped[list] = mapped_column(JSON, default=list)  # from the platform API
    manual_posts: Mapped[list] = mapped_column(JSON, default=list)  # pasted by the owner
    unavailable_reason: Mapped[str] = mapped_column(String(24), default="")
    detail: Mapped[str] = mapped_column(Text, default="")


class PageAnalysis(Base, Timestamps):
    __tablename__ = "page_analyses"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), index=True)
    result: Mapped[dict] = mapped_column(JSON, default=dict)
    sample: Mapped[dict] = mapped_column(JSON, default=dict)  # what the analysis rested on
    model: Mapped[str | None] = mapped_column(String(80), nullable=True)


class ContentPlan(Base, Timestamps):
    __tablename__ = "content_plans"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), index=True)
    analysis_id: Mapped[str | None] = mapped_column(ForeignKey("page_analyses.id"), nullable=True)
    period: Mapped[str] = mapped_column(String(8), default="week")  # week | month
    start_date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD, workspace timezone
    posts_per_week: Mapped[int] = mapped_column(Integer, default=4)
    focus: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(10), default="active")  # active | archived
    model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    items: Mapped[list["PlanItem"]] = relationship(
        back_populates="plan", cascade="all, delete-orphan", order_by="PlanItem.position"
    )


class PlanItem(Base, Timestamps):
    __tablename__ = "plan_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    plan_id: Mapped[str] = mapped_column(ForeignKey("content_plans.id"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    social_account_id: Mapped[str] = mapped_column(ForeignKey("social_accounts.id"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    scheduled_for: Mapped[datetime] = mapped_column(UTCDateTime())
    time_note: Mapped[str] = mapped_column(String(160), default="")  # why this time
    pillar: Mapped[str] = mapped_column(String(120), default="")
    format: Mapped[str] = mapped_column(String(24), default="text")
    title: Mapped[str] = mapped_column(String(200), default="")
    brief: Mapped[str] = mapped_column(Text, default="")  # the angle
    caption: Mapped[str] = mapped_column(Text, default="")  # suggested opening or caption
    description: Mapped[str] = mapped_column(Text, default="")
    rationale: Mapped[str] = mapped_column(Text, default="")
    flags: Mapped[list] = mapped_column(JSON, default=list)
    similar_to: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(
        String(12), default="suggested"
    )  # suggested|approved|skipped|drafted
    content_item_id: Mapped[str | None] = mapped_column(
        ForeignKey("content_items.id"), nullable=True
    )
    plan: Mapped["ContentPlan"] = relationship(back_populates="items")


class AIModel(Base, Timestamps):
    """A model the owner chose to make available. Global to the installation, like the keys."""

    __tablename__ = "ai_models"
    __table_args__ = (UniqueConstraint("provider", "model_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    provider: Mapped[str] = mapped_column(String(30))
    model_id: Mapped[str] = mapped_column(String(160))
    label: Mapped[str] = mapped_column(String(160), default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # A model is only ever used as a fallback when the owner switched this on.
    allow_fallback: Mapped[bool] = mapped_column(Boolean, default=False)
    price_in_per_mtok: Mapped[float | None] = mapped_column(Float, nullable=True)
    price_out_per_mtok: Mapped[float | None] = mapped_column(Float, nullable=True)


class AIRoute(Base, Timestamps):
    """Which models serve a kind of task, in the owner's order."""

    __tablename__ = "ai_routes"
    task: Mapped[str] = mapped_column(String(30), primary_key=True)
    model_ids: Mapped[list] = mapped_column(JSON, default=list)  # ai_models ids, first is primary
    strategy: Mapped[str] = mapped_column(
        String(12), default="manual"
    )  # manual | cheapest | fastest
    fallback: Mapped[bool] = mapped_column(Boolean, default=True)
