"""Approval workflow, scheduling and the publisher.

Safety properties (AGENTS.md / TECH_SPEC section 6):
- A variant is claimed with one atomic UPDATE (scheduled -> publishing); a second trigger
  loses the claim and is logged as a `skipped` attempt. A variant with a stored platform
  post id is never published again.
- Every attempt writes a publish_attempts row. Transient failures retry with backoff up to
  the workspace limit; permanent failures stop. Thread progress is saved so a retry resumes
  after the posts that already went out.
- Pause (workspace-wide or per platform), quiet hours, daily limits and account state HOLD a
  due post without losing it. Resume continues from the queue.
- A crash mid-publish leaves `publishing`; recovery marks it failed (never auto-retries),
  because we cannot prove whether the platform accepted it. The user confirms before retry.
"""

import logging
import secrets
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai.platforms import validate
from app.core.config import get_settings
from app.core.crypto import CryptoNotConfigured, decrypt
from app.integrations.base import AdapterError, MediaPayload, PublishRequest
from app.integrations.registry import get_adapter
from app.models import (
    AccountToken,
    Approval,
    AuditLog,
    AutomationSetting,
    MediaAsset,
    PostVariant,
    PublishAttempt,
    SocialAccount,
    User,
    VariantMedia,
    Workspace,
)
from app.services.media import MediaError, media_problems, path_of
from app.services.workspaces import audit

log = logging.getLogger("brandpilot.publishing")


class WorkflowError(Exception):
    """A rule blocked the action. Message is safe to show the user."""


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


# ---------------------------------------------------------------- content helpers
def assets_of(db: Session, v: PostVariant) -> list[MediaAsset]:
    return list(
        db.scalars(
            select(MediaAsset)
            .join(VariantMedia, VariantMedia.media_id == MediaAsset.id)
            .where(VariantMedia.post_variant_id == v.id)
            .order_by(VariantMedia.position)
        )
    )


def problems_for(db: Session, v: PostVariant) -> list[str]:
    """Everything that blocks publishing this variant right now."""
    from app.ai.platforms import RULES

    assets = assets_of(db, v)
    out = validate(v.platform, v.body, v.hashtags, media_attached=True)
    out += media_problems(v.platform, assets, RULES[v.platform]["media_required"])
    return out


def compose_text(platform: str, body: str, hashtags: list[str]) -> str:
    tags = " ".join(f"#{t}" for t in hashtags)
    if not tags:
        return body
    if platform == "x":
        parts = body.split("\n---\n")
        if len(parts[-1]) + 1 + len(tags) <= 280:
            parts[-1] = f"{parts[-1]} {tags}"
        return "\n---\n".join(parts)
    return f"{body}\n\n{tags}"


def system_audit(db: Session, ws: Workspace, action: str, entity_id: str, details: dict) -> None:
    db.add(
        AuditLog(
            workspace_id=ws.id,
            actor_id=ws.owner_id,
            action=action,
            entity_type="post_variant",
            entity_id=entity_id,
            details={"by": "publisher", **details},
        )
    )


# ---------------------------------------------------------------- automation settings
def get_setting(db: Session, ws_id: str, platform: str | None) -> AutomationSetting:
    s = db.scalar(
        select(AutomationSetting).where(
            AutomationSetting.workspace_id == ws_id,
            AutomationSetting.platform.is_(None)
            if platform is None
            else AutomationSetting.platform == platform,
        )
    )
    if s is None:
        # Workspace-wide starts PAUSED; the user must explicitly resume publishing.
        s = AutomationSetting(
            workspace_id=ws_id,
            platform=platform,
            is_paused=platform is None,
            paused_reason="New workspace: publishing starts paused." if platform is None else "",
        )
        db.add(s)
        db.flush()
    return s


def reset_to_review(v: PostVariant) -> None:
    """Content changed after approval/scheduling: drop both and require review again."""
    v.scheduled_for = None
    v.next_attempt_at = None
    v.auto_queue = False  # an edited post must be opted in again
    v.status = "needs_review" if v.importance == "sensitive" else "draft"


# ---------------------------------------------------------------- approval workflow
def approve(
    db: Session, user: User, ws: Workspace, v: PostVariant, comment: str, acknowledge: bool
) -> PostVariant:
    if v.status not in ("draft", "needs_review"):
        raise WorkflowError(f"A {v.status.replace('_', ' ')} post cannot be approved.")
    if (v.flags or not v.claims_verified) and not acknowledge:
        raise WorkflowError(
            "This draft has review flags. Confirm you have reviewed them to approve it."
        )
    v.status = "approved"
    db.add(
        Approval(
            post_variant_id=v.id,
            decided_by=user.id,
            decision="approved",
            comment=comment,
            acknowledged_flags=list(v.flags),
        )
    )
    audit(db, user, ws.id, "approval.approve", "post_variant", v.id, {"flags": len(v.flags)})
    db.commit()
    return v


def reject(db: Session, user: User, ws: Workspace, v: PostVariant, comment: str) -> PostVariant:
    if v.status not in ("draft", "needs_review", "approved"):
        raise WorkflowError("Cancel the schedule before rejecting this post.")
    v.status = "needs_review" if v.importance == "sensitive" else "draft"
    db.add(Approval(post_variant_id=v.id, decided_by=user.id, decision="rejected", comment=comment))
    audit(db, user, ws.id, "approval.reject", "post_variant", v.id)
    db.commit()
    return v


def schedule(
    db: Session,
    user: User,
    ws: Workspace,
    v: PostVariant,
    account_id: str,
    when: datetime | None,
) -> PostVariant:
    if v.status in ("publishing", "published"):
        raise WorkflowError("This post is already publishing or published.")
    if v.status in ("failed", "cancelled"):
        raise WorkflowError("Use Retry (failed) or Reopen (cancelled) first.")
    if v.requires_approval and v.status not in ("approved", "scheduled"):
        raise WorkflowError("This post needs approval before it can be scheduled.")
    if v.status == "needs_review":
        raise WorkflowError("This post needs review and approval first.")
    acct = db.scalar(
        select(SocialAccount).where(
            SocialAccount.id == account_id,
            SocialAccount.workspace_id == ws.id,
            SocialAccount.platform == v.platform,
        )
    )
    if acct is None:
        raise WorkflowError(f"Choose a connected {v.platform} account in this workspace.")
    if acct.mode != "api":
        raise WorkflowError(
            "Fallback accounts cannot publish through the API. Copy the text, post it yourself, "
            "then mark it as published manually."
        )
    if acct.status != "connected":
        raise WorkflowError("That account is not connected. Reconnect it first.")
    probs = problems_for(db, v)
    if probs:
        raise WorkflowError("Fix before scheduling: " + " ".join(probs))
    now = now_utc()
    when = _aware(when) or now
    if when < now - timedelta(minutes=1):
        raise WorkflowError("The scheduled time is in the past.")
    v.social_account_id = acct.id
    v.scheduled_for = when
    v.next_attempt_at = None
    v.attempt_count = 0
    v.last_error = ""
    v.status = "scheduled"
    audit(db, user, ws.id, "post.schedule", "post_variant", v.id, {"at": when.isoformat()})
    db.commit()
    return v


def cancel(db: Session, user: User, ws: Workspace, v: PostVariant) -> PostVariant:
    if v.status not in ("scheduled", "approved"):
        raise WorkflowError("Only approved or scheduled posts can be cancelled.")
    v.status = "cancelled"
    v.scheduled_for = None
    v.next_attempt_at = None
    audit(db, user, ws.id, "post.cancel", "post_variant", v.id)
    db.commit()
    return v


def reopen(db: Session, user: User, ws: Workspace, v: PostVariant) -> PostVariant:
    if v.status not in ("cancelled", "failed"):
        raise WorkflowError("Only cancelled or failed posts can be reopened.")
    if v.platform_post_id:
        raise WorkflowError("This post was already published and cannot be reopened.")
    v.status = "needs_review" if v.importance == "sensitive" else "draft"
    v.scheduled_for = None
    v.next_attempt_at = None
    v.last_error = ""
    v.publish_progress = []
    audit(db, user, ws.id, "post.reopen", "post_variant", v.id)
    db.commit()
    return v


def _interrupted(db: Session, v: PostVariant) -> bool:
    last = db.scalar(
        select(PublishAttempt)
        .where(PublishAttempt.post_variant_id == v.id)
        .order_by(PublishAttempt.attempt_no.desc())
    )
    return bool(last and last.error_code == "interrupted") or bool(v.publish_progress)


def retry(
    db: Session, user: User, ws: Workspace, v: PostVariant, confirm_not_posted: bool
) -> PostVariant:
    if v.status != "failed":
        raise WorkflowError("Only failed posts can be retried.")
    if v.platform_post_id:
        raise WorkflowError("This post is already published; it will never be posted twice.")
    if _interrupted(db, v) and not confirm_not_posted:
        raise WorkflowError(
            "This post may already be on the platform (the attempt was interrupted or part of a "
            "thread went out). Check the platform, then confirm it is not posted to retry."
        )
    v.status = "scheduled"
    v.scheduled_for = now_utc()
    v.next_attempt_at = None
    v.attempt_count = 0
    v.last_error = ""
    audit(db, user, ws.id, "post.retry", "post_variant", v.id)
    db.commit()
    return v


def mark_published_manually(
    db: Session, user: User, ws: Workspace, v: PostVariant, note: str
) -> PostVariant:
    """Fallback workflow: the user posted by hand. Recorded, never sent through an API."""
    if v.status not in ("approved", "draft", "failed", "cancelled"):
        raise WorkflowError("This post cannot be marked as published right now.")
    if v.requires_approval and v.status in ("draft",):
        raise WorkflowError("Approve this post before marking it as published.")
    now = now_utc()
    v.status = "published"
    v.published_at = now
    v.platform_post_id = f"manual:{secrets.token_hex(6)}"
    v.last_error = ""
    n = (
        db.scalar(
            select(func.max(PublishAttempt.attempt_no)).where(
                PublishAttempt.post_variant_id == v.id
            )
        )
        or 0
    ) + 1
    db.add(
        PublishAttempt(
            post_variant_id=v.id,
            workspace_id=ws.id,
            attempt_no=n,
            started_at=now,
            finished_at=now,
            outcome="success",
            error_code="manual",
            response_excerpt=note[:300],
        )
    )
    audit(db, user, ws.id, "post.mark_published_manually", "post_variant", v.id)
    db.commit()
    return v


# ---------------------------------------------------------------- publisher
def _next_attempt_no(db: Session, vid: str) -> int:
    return (
        db.scalar(
            select(func.max(PublishAttempt.attempt_no)).where(PublishAttempt.post_variant_id == vid)
        )
        or 0
    ) + 1


def _in_quiet_hours(setting: AutomationSetting, ws: Workspace, now: datetime) -> bool:
    if not (setting.quiet_start and setting.quiet_end):
        return False
    try:
        local = now.astimezone(ZoneInfo(ws.timezone or "UTC"))
    except Exception:
        local = now
    cur = local.strftime("%H:%M")
    a, b = setting.quiet_start, setting.quiet_end
    return (a <= cur < b) if a <= b else (cur >= a or cur < b)


def _hold_reason(
    db: Session, v: PostVariant, ws: Workspace, acct: SocialAccount | None, now: datetime
) -> str | None:
    g = get_setting(db, ws.id, None)
    if g.is_paused:
        return "Publishing is paused for this workspace."
    p = get_setting(db, ws.id, v.platform)
    if p.is_paused:
        return f"Publishing is paused for {v.platform}."
    if acct is None or acct.status != "connected" or acct.mode != "api":
        return "Held: the account is not connected. Reconnect it to publish."
    if acct.next_allowed_at and _aware(acct.next_allowed_at) > now:
        return "Held: waiting out a platform rate limit."
    for s in (g, p):
        if _in_quiet_hours(s, ws, now):
            return "Held: quiet hours."
    try:
        tz = ZoneInfo(ws.timezone or "UTC")
    except Exception:
        tz = UTC
    start = now.astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    for s in (g, p):
        if s.daily_post_limit:
            q = select(func.count()).where(
                PostVariant.workspace_id == ws.id,
                PostVariant.status.in_(("published", "publishing")),
                PostVariant.published_at >= start.astimezone(UTC),
            )
            if s.platform:
                q = q.where(PostVariant.platform == s.platform)
            used = db.scalar(q) or 0
            if used >= s.daily_post_limit:
                return "Held: daily post limit reached."
    return None


def _payloads(db: Session, v: PostVariant) -> list[MediaPayload]:
    out = []
    base = get_settings().public_media_base_url.rstrip("/")
    for a in assets_of(db, v):
        url = None
        if v.platform == "instagram" and base:
            if not a.public_token:
                a.public_token = secrets.token_urlsafe(32)
                db.flush()
            url = f"{base}/api/public-media/{a.public_token}"
        out.append(
            MediaPayload(
                data=path_of(a).read_bytes(),
                mime=a.mime_type,
                name=a.original_name,
                alt=a.alt_text,
                public_url=url,
            )
        )
    return out


def _finish(att: PublishAttempt, outcome: str, **kw) -> None:
    att.finished_at = now_utc()
    att.outcome = outcome
    for k, val in kw.items():
        setattr(att, k, val)


def publish_variant(db: Session, variant_id: str, now: datetime | None = None) -> str:
    """Publish one due variant. Returns a short outcome label (used by tests and logs)."""
    now = now or now_utc()
    v = db.get(PostVariant, variant_id)
    if v is None or v.status != "scheduled":
        return "not_scheduled"
    ws = db.get(Workspace, v.workspace_id)
    if v.platform_post_id:  # never publish twice
        v.status = "published"
        db.commit()
        return "already_published"
    due = _aware(v.next_attempt_at) or _aware(v.scheduled_for)
    if due is None or due > now:
        return "not_due"
    acct = db.get(SocialAccount, v.social_account_id) if v.social_account_id else None
    hold = _hold_reason(db, v, ws, acct, now)
    if hold:
        if v.last_error != hold:
            v.last_error = hold
        db.commit()
        return "held"

    # Atomic claim: only one trigger can move scheduled -> publishing.
    claimed = db.execute(
        update(PostVariant)
        .where(PostVariant.id == v.id, PostVariant.status == "scheduled")
        .values(status="publishing", updated_at=now)
    )
    db.commit()
    if claimed.rowcount != 1:
        try:
            db.add(
                PublishAttempt(
                    post_variant_id=variant_id,
                    workspace_id=ws.id,
                    attempt_no=_next_attempt_no(db, variant_id),
                    started_at=now,
                    finished_at=now,
                    outcome="skipped",
                    error_code="duplicate_trigger",
                    error_message="Another trigger already claimed this post.",
                )
            )
            db.commit()
        except IntegrityError:
            db.rollback()
        return "skipped"
    db.refresh(v)

    att = PublishAttempt(
        post_variant_id=v.id,
        workspace_id=ws.id,
        attempt_no=_next_attempt_no(db, v.id),
        started_at=now,
    )
    db.add(att)
    db.commit()

    try:
        row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == acct.id))
        if row is None:
            raise AdapterError("No stored credentials. Reconnect the account.", True, 401)
        from app.integrations.base import AccountInfo, TokenSet

        token = TokenSet(
            access_token=decrypt(row.access_token_enc),
            refresh_token=decrypt(row.refresh_token_enc) if row.refresh_token_enc else None,
            expires_at=_aware(row.expires_at),
            scopes=list(row.scopes or []),
        )
        adapter = get_adapter(v.platform)
        info = AccountInfo(acct.external_id, acct.handle, acct.display_name, acct.capabilities)
        req = PublishRequest(
            text=compose_text(v.platform, v.body, v.hashtags),
            media=_payloads(db, v),
            resume_ids=list(v.publish_progress or []),
            idempotency_key=v.idempotency_key,
        )
        result = adapter.publish(info, token, req)
    except AdapterError as exc:
        return _on_error(db, v, ws, acct, att, exc, now)
    except (CryptoNotConfigured, MediaError) as exc:
        _finish(att, "permanent_error", error_code="setup", error_message=str(exc)[:500])
        v.status, v.last_error = "failed", str(exc)[:500]
        system_audit(db, ws, "publish.failed", v.id, {"code": "setup"})
        db.commit()
        return "failed"
    except Exception as exc:  # unknown state: do NOT auto-retry, it could double-post
        log.exception("Unexpected publish error for %s", v.id)
        msg = f"Unexpected error ({type(exc).__name__}). Check the platform before retrying."
        _finish(att, "permanent_error", error_code="internal", error_message=msg)
        v.status, v.last_error = "failed", msg
        system_audit(db, ws, "publish.failed", v.id, {"code": "internal"})
        db.commit()
        return "failed"

    _finish(att, "success", http_status=200, response_excerpt=result.raw[:300])
    v.status = "published"
    v.platform_post_id = result.ids[0]
    v.publish_progress = result.ids
    v.published_at = now
    v.last_error = ""
    v.next_attempt_at = None
    system_audit(db, ws, "publish.success", v.id, {"platform": v.platform})
    db.commit()
    return "published"


def _on_error(
    db: Session,
    v: PostVariant,
    ws: Workspace,
    acct: SocialAccount,
    att: PublishAttempt,
    exc: AdapterError,
    now: datetime,
) -> str:
    max_retries = get_setting(db, ws.id, None).max_retries
    if exc.progress:
        v.publish_progress = exc.progress  # resume after what already went out
    detail = {"http_status": exc.status_code, "error_message": str(exc)[:500]}
    if exc.status_code == 401:
        acct.status = "expired"
        acct.status_detail = "The platform rejected the token. Reconnect this account."
    if exc.status_code == 429:
        acct.next_allowed_at = now + timedelta(seconds=exc.retry_after or 900)

    if exc.permanent:
        _finish(att, "permanent_error", error_code="permanent", **detail)
        v.status, v.last_error = "failed", str(exc)[:500]
        system_audit(db, ws, "publish.failed", v.id, {"code": "permanent"})
        db.commit()
        return "failed"

    v.attempt_count += 1
    if v.attempt_count >= max_retries:
        _finish(att, "transient_error", error_code="retries_exhausted", **detail)
        v.status = "failed"
        v.last_error = f"Gave up after {v.attempt_count} attempts: {exc}"[:500]
        system_audit(db, ws, "publish.failed", v.id, {"code": "retries_exhausted"})
        db.commit()
        return "failed"
    delay = exc.retry_after or min(3600, 60 * 5 ** (v.attempt_count - 1))  # 1m, 5m, 25m...
    _finish(att, "transient_error", error_code="transient", **detail)
    v.status = "scheduled"
    v.next_attempt_at = now + timedelta(seconds=delay)
    v.last_error = f"Attempt {v.attempt_count} failed ({exc}). Retrying automatically."[:500]
    db.commit()
    return "retry_scheduled"


def due_ids(db: Session, now: datetime) -> list[str]:
    when = func.coalesce(PostVariant.next_attempt_at, PostVariant.scheduled_for)
    return list(
        db.scalars(
            select(PostVariant.id)
            .where(PostVariant.status == "scheduled", when <= now)
            .order_by(when)
            .limit(50)
        )
    )


def recover_stuck(db: Session, now: datetime | None = None) -> int:
    """Variants left in `publishing` by a crash. Never auto-retried (could double-post)."""
    now = now or now_utc()
    cutoff = now - timedelta(minutes=get_settings().stuck_publishing_minutes)
    stuck = db.scalars(
        select(PostVariant).where(
            PostVariant.status == "publishing", PostVariant.updated_at < cutoff
        )
    ).all()
    for v in stuck:
        att = db.scalar(
            select(PublishAttempt)
            .where(PublishAttempt.post_variant_id == v.id, PublishAttempt.finished_at.is_(None))
            .order_by(PublishAttempt.attempt_no.desc())
        )
        msg = (
            "Interrupted while publishing. Check the platform for this post before retrying; "
            "it was not retried automatically to avoid a duplicate."
        )
        if att:
            _finish(att, "permanent_error", error_code="interrupted", error_message=msg)
        v.status, v.last_error = "failed", msg
        ws = db.get(Workspace, v.workspace_id)
        system_audit(db, ws, "publish.interrupted", v.id, {})
    db.commit()
    return len(stuck)
