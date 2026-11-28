"""In-app notifications. Every event notifies once (dedupe_key), is generated from the
workspace's own state, and links to where it can be handled."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import InboxItem, Notification, PostVariant, SocialAccount, Workspace
from app.services import leads as lead_svc

SEVERITIES = ("info", "warn", "urgent")
RECENT = timedelta(hours=48)  # old state is not turned into a flood of notifications

INTENT_TITLE = {
    "lead_signal": "Possible enquiry",
    "complaint": "Complaint",
    "question": "Question",
    "praise": "Message",
    "other": "Message",
}


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def notify(
    db: Session,
    ws_id: str,
    kind: str,
    title: str,
    *,
    dedupe_key: str,
    body: str = "",
    link: str = "",
    severity: str = "info",
) -> bool:
    """Create the notification unless this event already notified. Returns True if new."""
    if severity not in SEVERITIES:
        severity = "info"
    exists = db.scalar(
        select(Notification.id).where(
            Notification.workspace_id == ws_id, Notification.dedupe_key == dedupe_key
        )
    )
    if exists:
        return False
    db.add(
        Notification(
            workspace_id=ws_id,
            kind=kind,
            severity=severity,
            title=title[:200],
            body=body[:500],
            link=link[:200],
            dedupe_key=dedupe_key[:160],
        )
    )
    db.flush()
    return True


def generate(db: Session, ws: Workspace, now: datetime | None = None) -> int:
    """Scan current state and create notifications for new events. Idempotent."""
    now = now or now_utc()
    made = 0
    since = now - RECENT

    for i in db.scalars(
        select(InboxItem).where(
            InboxItem.workspace_id == ws.id,
            InboxItem.status == "new",
            InboxItem.priority == "high",
            InboxItem.intent != "spam",
            InboxItem.created_at >= since,
        )
    ):
        who = i.author_name or i.author_handle or "someone"
        made += notify(
            db,
            ws.id,
            "inbox",
            f"{INTENT_TITLE.get(i.intent, 'Message')} from {who}",
            body=i.body[:200],
            link=f"/inbox?item={i.id}",
            severity="warn",
            dedupe_key=f"inbox:{i.id}",
        )

    for lead in lead_svc.follow_ups_due(db, ws, now):
        when = _aware(lead.next_follow_up_at)
        made += notify(
            db,
            ws.id,
            "follow_up",
            f"Follow up with {lead.name}",
            body=f"Planned for {when.date()}." if when else "",
            link=f"/leads?lead={lead.id}",
            severity="warn",
            dedupe_key=f"followup:{lead.id}:{when.date() if when else ''}",
        )

    for v in db.scalars(
        select(PostVariant).where(
            PostVariant.workspace_id == ws.id,
            PostVariant.status == "failed",
            PostVariant.updated_at >= since,
        )
    ):
        made += notify(
            db,
            ws.id,
            "publish_failed",
            f"A {v.platform} post did not publish",
            body=v.last_error[:200],
            link="/publishing",
            severity="urgent",
            dedupe_key=f"publish-failed:{v.id}:{v.attempt_count}",
        )

    for a in db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id,
            SocialAccount.mode == "api",
            SocialAccount.status.in_(("expired", "error")),
        )
    ):
        made += notify(
            db,
            ws.id,
            "account",
            f"{a.platform.title()} account needs reconnecting",
            body=a.status_detail[:200],
            link="/accounts",
            severity="urgent",
            dedupe_key=f"account:{a.id}:{a.status}:{a.connected_at}",
        )

    waiting = (
        db.scalar(
            select(func.count())
            .select_from(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.requires_approval.is_(True),
                PostVariant.status.in_(("draft", "needs_review")),
            )
        )
        or 0
    )
    if waiting:
        made += notify(
            db,
            ws.id,
            "approvals",
            f"{waiting} draft{'s' if waiting != 1 else ''} waiting for your decision",
            link="/approvals",
            dedupe_key=f"approvals:{now.date()}",
        )
    db.commit()
    return made


def unread_count(db: Session, ws: Workspace) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.workspace_id == ws.id, Notification.read_at.is_(None))
        )
        or 0
    )
