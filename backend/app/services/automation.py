"""Routine auto-publish, the daily plan and the automation tick.

Safety rules (AGENTS.md):
- Nothing is auto-published unless the user enabled it for that workspace AND platform, and
  put that exact draft in the auto-queue. Editing a draft removes it from the queue.
- Only routine drafts qualify: no review flags, every claim verified, no problems, no
  approval requirement. Eligibility is checked again at the moment of scheduling.
- Scheduling goes through the normal publisher, so pause, quiet hours, daily limit, retries
  and idempotency all still apply. Every auto action is audited and creates a visible record.
"""

import logging
from datetime import UTC, datetime, timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import (
    Approval,
    AuditLog,
    BrandProfile,
    ContentItem,
    ContentPlan,
    InboxItem,
    Lead,
    PlanItem,
    PostVariant,
    SocialAccount,
    User,
    Workspace,
)
from app.models import DailyPlan as DailyPlanRow
from app.services import analytics, publishing
from app.services import leads as lead_svc
from app.services.workspaces import audit

log = logging.getLogger("brandpilot.automation")
PLATFORMS = ("linkedin", "x", "facebook", "instagram")
_LABELS = {"linkedin": "LinkedIn", "x": "X", "facebook": "Facebook", "instagram": "Instagram"}


def _label(platform: str) -> str:
    return _LABELS.get(platform, platform.title())


SCHEDULE_DELAY = timedelta(minutes=2)
# Posting-consistency goal from the PRD (success metrics): at least 4 posts a week per
# active platform. It is a goal the owner set, not a platform capability.
WEEKLY_POST_TARGET = 4
PILLAR_WINDOW_DAYS = 30
MIN_POSTS_FOR_PILLAR_BALANCE = 3
NEW_LEAD_STALE_DAYS = 2


class AutomationError(Exception):
    """Safe to show to the user."""


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def _tz(ws: Workspace):
    try:
        return ZoneInfo(ws.timezone or "UTC")
    except Exception:
        return UTC


def _connected_account(db: Session, ws_id: str, platform: str) -> SocialAccount | None:
    return db.scalar(
        select(SocialAccount)
        .where(
            SocialAccount.workspace_id == ws_id,
            SocialAccount.platform == platform,
            SocialAccount.mode == "api",
            SocialAccount.status == "connected",
        )
        .order_by(SocialAccount.created_at)
        .limit(1)
    )


# ================================================================== eligibility
def blockers(db: Session, v: PostVariant) -> list[str]:
    """Why this draft cannot be published automatically. Empty means it qualifies."""
    out = []
    if v.status != "draft":
        out.append(f"Only drafts can be auto-queued (this is {v.status.replace('_', ' ')}).")
    if v.importance != "routine" or v.requires_approval:
        out.append("Only routine content can auto-publish. This one needs your approval.")
    if v.flags:
        out.append("It has review flags.")
    if not v.claims_verified:
        out.append("It contains claims that are not verified.")
    out += publishing.problems_for(db, v)
    if _connected_account(db, v.workspace_id, v.platform) is None:
        out.append(f"No connected {v.platform} account.")
    return out


def set_auto_queue(
    db: Session, user: User, ws: Workspace, v: PostVariant, queued: bool
) -> PostVariant:
    if queued:
        probs = blockers(db, v)
        if probs:
            raise AutomationError(probs[0])
    v.auto_queue = queued
    audit(db, user, ws.id, "automation.queue", "post_variant", v.id, {"queued": queued})
    db.commit()
    return v


# ================================================================== auto-publish run
def _used_today(db: Session, ws: Workspace, platform: str, now: datetime) -> int:
    start = now.astimezone(_tz(ws)).replace(hour=0, minute=0, second=0, microsecond=0)
    start_utc = start.astimezone(UTC)
    when = func.coalesce(PostVariant.published_at, PostVariant.scheduled_for)
    return (
        db.scalar(
            select(func.count())
            .select_from(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.platform == platform,
                PostVariant.status.in_(("scheduled", "publishing", "published")),
                when >= start_utc,
                when < start_utc + timedelta(days=1),
            )
        )
        or 0
    )


def run_auto_publish(db: Session, ws: Workspace, now: datetime | None = None) -> dict:
    """Schedule queued routine drafts for platforms where the user switched this on."""
    now = now or now_utc()
    result: dict = {"scheduled": 0, "held": []}
    g = publishing.get_setting(db, ws.id, None)
    db.commit()
    for platform in PLATFORMS:
        s = publishing.get_setting(db, ws.id, platform)
        if not s.auto_publish_routine:
            continue
        if g.is_paused or s.is_paused:
            result["held"].append(f"{platform}: publishing is paused")
            continue
        if any(publishing._in_quiet_hours(x, ws, now) for x in (g, s)):
            result["held"].append(f"{platform}: quiet hours")
            continue
        acct = _connected_account(db, ws.id, platform)
        if acct is None:
            result["held"].append(f"{platform}: no connected account")
            continue
        room = max(0, s.auto_daily_cap - _used_today(db, ws, platform, now))
        if room == 0:
            result["held"].append(f"{platform}: daily auto-publish cap reached")
            continue
        queued = db.scalars(
            select(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.platform == platform,
                PostVariant.auto_queue.is_(True),
                PostVariant.status == "draft",
            )
            .order_by(PostVariant.created_at)
        ).all()
        for v in queued:
            if room == 0:
                break
            why = blockers(db, v)
            if why:  # state changed since it was queued: take it out, tell the user
                v.auto_queue = False
                result["held"].append(f"{platform}: removed a draft from the queue ({why[0]})")
                audit_system(db, ws, "automation.dequeue", v.id, {"reason": why[0]})
                continue
            claimed = db.execute(
                update(PostVariant)
                .where(
                    PostVariant.id == v.id,
                    PostVariant.status == "draft",
                    PostVariant.auto_queue.is_(True),
                )
                .values(
                    status="scheduled",
                    auto_queue=False,
                    social_account_id=acct.id,
                    scheduled_for=now + SCHEDULE_DELAY,
                    next_attempt_at=None,
                    attempt_count=0,
                    last_error="",
                )
            ).rowcount
            if claimed != 1:
                continue
            db.add(
                Approval(
                    post_variant_id=v.id,
                    decided_by=ws.owner_id,
                    decision="auto_approved",
                    comment="Routine post auto-scheduled from the auto-queue you set up.",
                )
            )
            audit_system(
                db, ws, "automation.auto_schedule", v.id, {"at": (now + SCHEDULE_DELAY).isoformat()}
            )
            result["scheduled"] += 1
            room -= 1
        db.commit()
    return result


def audit_system(db: Session, ws: Workspace, action: str, entity_id: str, details: dict) -> None:
    db.add(
        AuditLog(
            workspace_id=ws.id,
            actor_id=ws.owner_id,
            action=action,
            entity_type="post_variant",
            entity_id=entity_id,
            details={"by": "automation", **details},
        )
    )


def auto_status(db: Session, ws: Workspace) -> dict:
    """Settings, queue and candidates for the Automation page."""
    rows = []
    for p in PLATFORMS:
        s = publishing.get_setting(db, ws.id, p)
        rows.append(
            {
                "platform": p,
                "enabled": s.auto_publish_routine,
                "daily_cap": s.auto_daily_cap,
                "account_connected": _connected_account(db, ws.id, p) is not None,
                "paused": s.is_paused,
            }
        )
    db.commit()
    variants = db.execute(
        select(PostVariant, ContentItem.title)
        .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
        .where(
            PostVariant.workspace_id == ws.id,
            PostVariant.status == "draft",
        )
        .order_by(PostVariant.created_at)
        .limit(100)
    ).all()
    queue, candidates = [], []
    for v, title in variants:
        b = blockers(db, v)
        item = {
            "id": v.id,
            "title": title,
            "platform": v.platform,
            "body": v.body[:240],
            "queued": v.auto_queue,
            "blockers": b,
        }
        if v.auto_queue:
            queue.append(item)
        elif v.importance == "routine":
            candidates.append(item)
    return {
        "workspace_paused": publishing.get_setting(db, ws.id, None).is_paused,
        "platforms": rows,
        "queue": queue,
        "candidates": candidates,
    }


def set_platform_auto(
    db: Session,
    user: User,
    ws: Workspace,
    platform: str,
    enabled: bool | None,
    daily_cap: int | None,
) -> None:
    s = publishing.get_setting(db, ws.id, platform)
    if enabled is True and _connected_account(db, ws.id, platform) is None:
        raise AutomationError(f"Connect a {platform} account before turning this on.")
    if enabled is not None:
        s.auto_publish_routine = enabled
    if daily_cap is not None:
        s.auto_daily_cap = daily_cap
    audit(
        db,
        user,
        ws.id,
        "automation.auto_publish",
        "automation_setting",
        s.id,
        {"platform": platform, "enabled": enabled, "daily_cap": daily_cap},
    )
    db.commit()


# ================================================================== daily plan
def build_plan(db: Session, ws: Workspace, now: datetime | None = None) -> list[dict]:
    """What needs attention today, from the workspace's own records. No AI, nothing guessed."""
    now = now or now_utc()
    items: list[dict] = []

    def add(kind, title, detail="", link="", priority="normal"):
        items.append(
            {"kind": kind, "title": title, "detail": detail, "link": link, "priority": priority}
        )

    accounts = db.scalars(select(SocialAccount).where(SocialAccount.workspace_id == ws.id)).all()
    live = [a for a in accounts if a.mode == "api"]
    for a in live:
        if a.status in ("expired", "error"):
            add(
                "account",
                f"Reconnect {_label(a.platform)}",
                a.status_detail or "The connection stopped working.",
                "/accounts",
                "high",
            )

    failed = db.scalars(
        select(PostVariant).where(PostVariant.workspace_id == ws.id, PostVariant.status == "failed")
    ).all()
    for v in failed[:5]:
        add(
            "publish_failed",
            f"A {v.platform} post did not publish",
            v.last_error[:160],
            "/publishing",
            "high",
        )

    n_high = db.scalar(
        select(func.count())
        .select_from(InboxItem)
        .where(
            InboxItem.workspace_id == ws.id,
            InboxItem.status == "new",
            InboxItem.priority == "high",
            InboxItem.intent != "spam",
        )
    )
    n_open = db.scalar(
        select(func.count())
        .select_from(InboxItem)
        .where(
            InboxItem.workspace_id == ws.id,
            InboxItem.status == "new",
            InboxItem.intent != "spam",
        )
    )
    if n_open:
        add(
            "inbox",
            f"{n_open} message{'s' if n_open != 1 else ''} to answer",
            f"{n_high} high priority (possible enquiries, complaints)." if n_high else "",
            "/inbox",
            "high" if n_high else "normal",
        )

    for lead in lead_svc.follow_ups_due(db, ws, now)[:5]:
        add("follow_up", f"Follow up with {lead.name}", "", f"/leads?lead={lead.id}", "high")

    waiting = db.scalar(
        select(func.count())
        .select_from(PostVariant)
        .where(
            PostVariant.workspace_id == ws.id,
            PostVariant.requires_approval.is_(True),
            PostVariant.status.in_(("draft", "needs_review")),
        )
    )
    if waiting:
        add(
            "approvals",
            f"{waiting} draft{'s' if waiting != 1 else ''} waiting for approval",
            "",
            "/approvals",
        )

    ready = db.scalar(
        select(func.count())
        .select_from(PostVariant)
        .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
        .where(
            PostVariant.workspace_id == ws.id,
            PostVariant.status == "approved",
            PostVariant.scheduled_for.is_(None),
            ContentItem.archived.is_(False),
        )
    )
    if ready:
        add(
            "ready_to_schedule",
            f"{ready} approved post{'s' if ready != 1 else ''} not scheduled yet",
            "Approved is not scheduled. Pick a time so they go out.",
            "/approvals",
            "normal",
        )

    stale_leads = db.scalar(
        select(func.count())
        .select_from(Lead)
        .where(
            Lead.workspace_id == ws.id,
            Lead.stage == "new",
            Lead.created_at <= now - timedelta(days=NEW_LEAD_STALE_DAYS),
        )
    )
    if stale_leads:
        add(
            "new_leads",
            f"{stale_leads} new lead{'s' if stale_leads != 1 else ''} not contacted for "
            f"{NEW_LEAD_STALE_DAYS}+ days",
            "Move them on or mark them lost so the pipeline stays honest.",
            "/leads",
            "normal",
        )

    tz = _tz(ws)
    start = now.astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    today = db.scalars(
        select(PostVariant)
        .where(
            PostVariant.workspace_id == ws.id,
            PostVariant.status == "scheduled",
            PostVariant.scheduled_for >= start,
            PostVariant.scheduled_for < start + timedelta(days=1),
        )
        .order_by(PostVariant.scheduled_for)
    ).all()
    if today:
        add(
            "scheduled",
            f"{len(today)} post{'s' if len(today) != 1 else ''} scheduled today",
            ", ".join(sorted({v.platform for v in today})),
            "/calendar",
            "low",
        )

    if live and publishing.get_setting(db, ws.id, None).is_paused:
        add(
            "paused",
            "Publishing is paused",
            "Nothing will post until you resume it.",
            "/publishing",
        )

    horizon = now + timedelta(days=3)
    for a in live:
        if a.status != "connected":
            continue
        has = db.scalar(
            select(func.count())
            .select_from(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.platform == a.platform,
                PostVariant.status.in_(("scheduled", "approved")),
                PostVariant.scheduled_for <= horizon,
            )
        )
        recent = db.scalar(
            select(func.count())
            .select_from(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.platform == a.platform,
                PostVariant.status == "published",
                PostVariant.published_at >= now - timedelta(days=3),
            )
        )
        if not has and not recent:
            add(
                "gap",
                f"Nothing posted or scheduled on {_label(a.platform)} for 3 days",
                "Use Suggest ideas in Content Studio to find a topic.",
                f"/studio?platform={a.platform}",
            )

    bt = analytics.best_times(db, ws)
    if bt.get("sufficient") and bt.get("hours"):
        top = max(bt["hours"], key=lambda h: h["avg_engagement_rate"])
        add(
            "best_time",
            f"Your strongest posting hour so far: {top['label']}",
            f"Based on {bt['samples']} posts. {bt['caveat']}",
            "/analytics",
            "low",
        )

    order = {"high": 0, "normal": 1, "low": 2}
    items.sort(key=lambda i: order[i["priority"]])
    if not items:
        add(
            "clear",
            "Nothing urgent today",
            "No pending decisions, failures or messages.",
            "",
            "low",
        )
    return items


def build_create_next(db: Session, ws: Workspace, now: datetime | None = None) -> list[dict]:
    """What to write next, from the workspace's own records. Deterministic, no AI.

    Separate from the attention list on purpose: these are growth nudges, not urgent
    decisions, so they never turn a quiet day into a busy one.
    """
    now = now or now_utc()
    out: list[dict] = []
    accounts = db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id, SocialAccount.status == "connected"
        )
    ).all()
    seen: set[str] = set()
    week_ahead = now + timedelta(days=7)
    for a in accounts:
        if a.platform in seen:
            continue
        seen.add(a.platform)
        planned = db.scalar(
            select(func.count())
            .select_from(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.platform == a.platform,
                (
                    (
                        (PostVariant.status == "published")
                        & (PostVariant.published_at >= now - timedelta(days=7))
                    )
                    | (
                        (PostVariant.status == "scheduled")
                        & (PostVariant.scheduled_for >= now)
                        & (PostVariant.scheduled_for <= week_ahead)
                    )
                ),
            )
        )
        if planned < WEEKLY_POST_TARGET:
            out.append(
                {
                    "kind": "cadence",
                    "title": f"{_label(a.platform)}: {planned} of {WEEKLY_POST_TARGET} posts "
                    "published or scheduled this week",
                    "detail": "Goal from your PRD: at least 4 a week per active platform.",
                    "link": f"/studio?platform={a.platform}",
                    "priority": "normal",
                }
            )

    # Pages with nothing planned for the coming week point at the Content Planner.
    planned_accounts = {
        aid
        for (aid,) in db.execute(
            select(PlanItem.social_account_id)
            .join(ContentPlan, ContentPlan.id == PlanItem.plan_id)
            .where(
                PlanItem.workspace_id == ws.id,
                ContentPlan.status == "active",
                PlanItem.status != "skipped",
                PlanItem.scheduled_for >= now,
                PlanItem.scheduled_for <= week_ahead,
            )
        )
    }
    for a in accounts[:6]:
        if a.id not in planned_accounts and len([o for o in out if o["kind"] == "no_plan"]) < 3:
            out.append(
                {
                    "kind": "no_plan",
                    "title": f"{a.display_name or a.handle}: nothing planned for the next 7 days",
                    "detail": "Plan this Page's posts in the Content Planner.",
                    "link": f"/planner?account={a.id}",
                    "priority": "normal",
                }
            )

    profile = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws.id))
    pillars = [p for p in (profile.pillars if profile else []) if isinstance(p, str) and p]
    if pillars:
        rows = db.execute(
            select(ContentItem.pillar, func.count())
            .select_from(PostVariant)
            .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.status == "published",
                PostVariant.published_at >= now - timedelta(days=PILLAR_WINDOW_DAYS),
            )
            .group_by(ContentItem.pillar)
        ).all()
        counts = {p: n for p, n in rows}
        total = sum(counts.values())
        if total >= MIN_POSTS_FOR_PILLAR_BALANCE:
            missing = [p for p in pillars if counts.get(p, 0) == 0]
            for p in missing[:2]:
                out.append(
                    {
                        "kind": "pillar_gap",
                        "title": f'No post on the "{p}" pillar in {PILLAR_WINDOW_DAYS} days',
                        "detail": f"{total} posts published in that time, none on this pillar.",
                        "link": f"/studio?pillar={quote(p)}",
                        "priority": "normal",
                    }
                )
    return out


def get_plan(db: Session, ws: Workspace, now: datetime | None = None) -> dict:
    now = now or now_utc()
    day = now.astimezone(_tz(ws)).strftime("%Y-%m-%d")
    items = build_plan(db, ws, now)
    row = db.scalar(
        select(DailyPlanRow).where(
            DailyPlanRow.workspace_id == ws.id, DailyPlanRow.plan_date == day
        )
    )
    if row is None:
        row = DailyPlanRow(workspace_id=ws.id, plan_date=day, items=items)
        db.add(row)
    else:
        row.items = items
    db.commit()
    return {
        "date": day,
        "items": items,
        "create_next": build_create_next(db, ws, now),
        "generated_at": now.isoformat(),
    }


# ================================================================== tick
def automation_tick(now: datetime | None = None) -> dict:
    """One pass for every workspace: auto-publish, notifications, plan, weekly report. One
    failing workspace or step never stops the others."""
    from app.core.db import SessionLocal

    now = now or now_utc()
    totals = {"workspaces": 0, "auto_scheduled": 0, "notifications": 0, "reports": 0, "errors": 0}
    with SessionLocal() as db:
        ids = list(db.scalars(select(Workspace.id)))
    for wid in ids:
        with SessionLocal() as db:
            _tick_workspace(db, db.get(Workspace, wid), now, totals)
    return totals


def _tick_workspace(db: Session, ws: Workspace, now: datetime, totals: dict) -> None:
    from app.services import notifications, reports

    steps = (
        ("auto", lambda: run_auto_publish(db, ws, now)),
        ("notify", lambda: notifications.generate(db, ws, now)),
        ("plan", lambda: get_plan(db, ws, now)),
        ("report", lambda: reports.send_if_due(db, ws, now)),
    )
    for name, fn in steps:
        try:
            out = fn()
        except Exception:
            log.exception("automation step %s failed for workspace %s", name, ws.id)
            db.rollback()
            totals["errors"] += 1
            continue
        if name == "auto":
            totals["auto_scheduled"] += out["scheduled"]
        elif name == "notify":
            totals["notifications"] += out
        elif name == "report" and out:
            totals["reports"] += 1
    totals["workspaces"] += 1
