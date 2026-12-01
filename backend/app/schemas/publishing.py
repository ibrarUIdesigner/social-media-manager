from datetime import datetime

from pydantic import BaseModel, Field


class MediaOut(BaseModel):
    id: str
    category: str
    original_name: str
    mime_type: str
    size_bytes: int
    width: int | None
    height: int | None
    duration_seconds: float | None
    alt_text: str
    tags: list[str]
    created_at: datetime
    in_use: int = 0


class MediaPatch(BaseModel):
    category: str | None = None
    alt_text: str | None = Field(default=None, max_length=1000)
    tags: list[str] | None = Field(default=None, max_length=30)


class AttachIn(BaseModel):
    media_ids: list[str] = Field(max_length=10)


class ApproveIn(BaseModel):
    comment: str = Field(default="", max_length=1000)
    acknowledge_flags: bool = False


class RejectIn(BaseModel):
    comment: str = Field(default="", max_length=1000)


class ScheduleIn(BaseModel):
    account_id: str
    scheduled_for: datetime | None = None  # None = publish now


class RetryIn(BaseModel):
    confirm_not_posted: bool = False


class ManualIn(BaseModel):
    note: str = Field(default="", max_length=300)


class CalendarEntry(BaseModel):
    variant_id: str
    item_id: str
    title: str
    platform: str
    status: str
    importance: str
    when: datetime | None
    account_handle: str | None
    account_id: str | None = None
    last_error: str = ""


class QueueEntry(BaseModel):
    item_id: str
    title: str
    pillar: str


class AttemptOut(BaseModel):
    id: str
    variant_id: str
    title: str
    platform: str
    attempt_no: int
    started_at: datetime
    finished_at: datetime | None
    outcome: str
    http_status: int | None
    error_code: str
    error_message: str
    response_excerpt: str


class AutomationRow(BaseModel):
    platform: str | None
    is_paused: bool
    paused_reason: str
    daily_post_limit: int | None
    quiet_start: str | None
    quiet_end: str | None
    max_retries: int


class AutomationOut(BaseModel):
    workspace: AutomationRow
    platforms: list[AutomationRow]
    scheduler_enabled: bool
    external_cron: bool = False


class AutomationPatch(BaseModel):
    is_paused: bool | None = None
    paused_reason: str | None = Field(default=None, max_length=300)
    daily_post_limit: int | None = Field(default=None, ge=1, le=200)
    clear_daily_limit: bool = False
    quiet_start: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    quiet_end: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    clear_quiet_hours: bool = False
    max_retries: int | None = Field(default=None, ge=1, le=10)
