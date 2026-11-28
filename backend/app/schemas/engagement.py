from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Platform = Literal["linkedin", "x", "facebook", "instagram"]


# ------------------------------------------------------------------ inbox
class ReplyOut(BaseModel):
    id: str
    inbox_item_id: str
    body: str
    source: str
    status: str
    importance: str
    flags: list[str]
    claims: list[dict]
    acknowledged_flags: list[str]
    problems: list[str]
    max_chars: int
    approved_at: datetime | None
    sent_via: str
    platform_reply_id: str | None
    sent_at: datetime | None
    last_error: str
    outcome_unknown: bool
    ai_metadata: dict
    updated_at: datetime


class PostRef(BaseModel):
    id: str
    title: str
    body: str
    platform: str


class InboxItemOut(BaseModel):
    id: str
    platform: str
    account_handle: str | None
    source: str
    kind: str
    author_handle: str
    author_name: str
    body: str
    received_at: datetime
    status: str
    intent: str
    intent_source: str
    priority: str
    flags: list[str]
    lead_id: str | None
    post: PostRef | None
    replied_at: datetime | None
    reply: ReplyOut | None


class InboxDetailOut(InboxItemOut):
    replies: list[ReplyOut]
    earlier: list[InboxItemOut]
    can_send_on_platform: bool


class ManualItemIn(BaseModel):
    platform: Platform
    kind: Literal["comment", "mention", "message"] = "message"
    author_name: str = Field(default="", max_length=160)
    author_handle: str = Field(default="", max_length=160)
    body: str = Field(min_length=1, max_length=5000)
    post_variant_id: str | None = None
    received_at: datetime | None = None


class ItemPatch(BaseModel):
    status: Literal["new", "replied", "ignored", "resolved"] | None = None
    intent: Literal["question", "lead_signal", "complaint", "praise", "spam", "other"] | None = None


class SuggestIn(BaseModel):
    instruction: str = Field(default="", max_length=400)
    replace: bool = False


class ReplyIn(BaseModel):
    body: str = Field(min_length=1, max_length=8000)


class ApproveIn(BaseModel):
    acknowledged_flags: list[str] = Field(default_factory=list)


class SendIn(BaseModel):
    confirm_unknown: bool = False


# ------------------------------------------------------------------ leads
Stage = Literal["new", "contacted", "qualified", "proposal", "won", "lost"]
Channel = Literal["post", "dm", "mention", "referral", "search", "other"]


class LeadEventOut(BaseModel):
    id: str
    kind: str
    from_stage: str
    to_stage: str
    note: str
    created_at: datetime


class LeadOut(BaseModel):
    id: str
    name: str
    handle: str
    platform: str
    company: str
    service_interest: str
    stage: str
    notes: str
    value_amount: float | None
    currency: str
    next_follow_up_at: datetime | None
    follow_up_due: bool
    lost_reason: str
    closed_at: datetime | None
    attribution_kind: str
    attribution_channel: str
    attribution_note: str
    source_post: PostRef | None
    source_inbox_item_id: str | None
    first_touch_at: datetime | None
    created_at: datetime
    updated_at: datetime


class LeadDetailOut(LeadOut):
    events: list[LeadEventOut]


class LeadIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    handle: str = Field(default="", max_length=160)
    platform: Platform | Literal[""] = ""
    company: str = Field(default="", max_length=160)
    service_interest: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=5000)
    attribution_channel: Channel | Literal[""] = ""
    attribution_note: str = Field(default="", max_length=500)
    source_post_variant_id: str | None = None
    next_follow_up_at: datetime | None = None


class LeadPatch(BaseModel):
    """Only fields that are sent are changed (use model_fields_set)."""

    name: str | None = Field(default=None, max_length=160)
    handle: str | None = Field(default=None, max_length=160)
    company: str | None = Field(default=None, max_length=160)
    service_interest: str | None = Field(default=None, max_length=200)
    notes: str | None = Field(default=None, max_length=5000)
    value_amount: float | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    next_follow_up_at: datetime | None = None
    attribution_channel: Channel | Literal[""] | None = None
    attribution_note: str | None = Field(default=None, max_length=500)
    source_post_variant_id: str | None = None


class StageIn(BaseModel):
    stage: Stage
    note: str = Field(default="", max_length=1000)
    lost_reason: str = Field(default="", max_length=500)
    value_amount: float | None = None


class NoteIn(BaseModel):
    note: str = Field(min_length=1, max_length=2000)
