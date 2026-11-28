"""Weekly email report, sent only to the workspace owner's own address.

Built from the workspace's own data with the same rules as the dashboard: a missing metric
reads Unavailable, never zero. The latest AI analysis is included only if one exists, and is
labelled as AI-written. SMTP must be configured on the server; otherwise sending is
unavailable and the in-app preview still works."""

import smtplib
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from html import escape

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import ReportSetting, StrategyReport, User, Workspace
from app.services import analytics, automation, notifications
from app.services import leads as lead_svc

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
SEND_HOUR = 8  # workspace local time


class ReportError(Exception):
    """Safe to show to the user."""


def smtp_configured() -> bool:
    s = get_settings()
    return bool(s.smtp_host and s.smtp_from)


def get_setting(db: Session, ws: Workspace) -> ReportSetting:
    row = db.scalar(select(ReportSetting).where(ReportSetting.workspace_id == ws.id))
    if row is None:
        row = ReportSetting(workspace_id=ws.id)
        db.add(row)
        db.flush()
    return row


def _fmt(k: dict) -> str:
    if k["value"] is None:
        return "Unavailable"
    return f"{k['value']:.2f}%" if k.get("unit") == "percent" else f"{k['value']:,.0f}"


def build_report(db: Session, ws: Workspace, now: datetime | None = None, days: int = 7) -> dict:
    now = now or datetime.now(UTC)
    sections: list[dict] = []

    kpis = [
        k
        for k in analytics.compute_kpis(db, ws, days, now)
        if k["name"]
        in (
            "followers_total",
            "posts_published",
            "impressions_total",
            "reach_total",
            "engagements_total",
        )
    ]
    sections.append(
        {
            "title": f"Social metrics, last {days} days",
            "lines": [f"{k['label']}: {_fmt(k)}" for k in kpis],
            "note": "Impressions, reach and views are different measurements and are never added.",
        }
    )

    rows = analytics.post_rows(db, ws, days, None, "engagement_rate_impressions")
    top = [r for r in rows if r["rank"] is not None][:3]
    sections.append(
        {
            "title": "Top posts",
            "lines": [
                f"{r['title']} ({r['platform']}): engagement rate per impression "
                f"{r['derived']['engagement_rate_impressions']:.2f}%"
                for r in top
                if r["derived"]["engagement_rate_impressions"] is not None
            ]
            or ["No measured posts in this period."],
            "note": "Ranking shows association, not proof of what caused the result.",
        }
    )

    biz = lead_svc.business_kpis(db, ws, days, now)
    sections.append(
        {
            "title": "Business outcomes",
            "lines": [
                f"{k['label']}: "
                + (
                    "Unavailable"
                    if k["value"] is None
                    else (
                        f"{k['value']:,.0f}"
                        if k["unit"] == "count"
                        else f"{k['value']:,.2f} {k['unit']}"
                    )
                )
                + (f" ({k['coverage']})" if k["coverage"] and k["value"] is not None else "")
                for k in biz
            ],
            "note": "From the leads you recorded. Nothing is estimated.",
        }
    )

    plan = [i for i in automation.build_plan(db, ws, now) if i["priority"] == "high"]
    sections.append(
        {
            "title": "Needs your attention",
            "lines": [f"{i['title']}. {i['detail']}".strip() for i in plan] or ["Nothing urgent."],
            "note": "",
        }
    )

    latest = db.scalar(
        select(StrategyReport)
        .where(
            StrategyReport.workspace_id == ws.id,
            StrategyReport.created_at >= now - timedelta(days=14),
        )
        .order_by(StrategyReport.created_at.desc())
        .limit(1)
    )
    if latest and get_setting(db, ws).include_strategy:
        sections.append(
            {
                "title": "AI analysis (written by AI from your measured data)",
                "lines": [latest.summary] + [r["action"] for r in latest.recommendations[:3]],
                "note": "Patterns are correlations, not proof. Open the app to see the evidence.",
            }
        )

    subject = f"{ws.name}: weekly social report ({now.date()})"
    text = "\n\n".join(
        f"{s['title']}\n"
        + "\n".join(f"- {line}" for line in s["lines"])
        + (f"\n({s['note']})" if s["note"] else "")
        for s in sections
    )
    html = "".join(
        f"<h3>{escape(s['title'])}</h3><ul>"
        + "".join(f"<li>{escape(line)}</li>" for line in s["lines"])
        + "</ul>"
        + (f"<p><small>{escape(s['note'])}</small></p>" if s["note"] else "")
        for s in sections
    )
    return {"subject": subject, "text": text, "html": f"<div>{html}</div>", "sections": sections}


def _send_mail(to: str, subject: str, text: str, html: str) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, s.smtp_from, to
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
        if s.smtp_starttls:
            smtp.starttls()
        if s.smtp_user:
            smtp.login(s.smtp_user, s.smtp_password)
        smtp.send_message(msg)


def send_report(db: Session, ws: Workspace, now: datetime | None = None) -> str:
    """Send to the workspace owner only. Returns the address it was sent to."""
    now = now or datetime.now(UTC)
    if not smtp_configured():
        raise ReportError("Email is not configured on the server (SMTP_HOST and SMTP_FROM).")
    owner = db.get(User, ws.owner_id)
    row = get_setting(db, ws)
    rep = build_report(db, ws, now)
    try:
        _send_mail(owner.email, rep["subject"], rep["text"], rep["html"])
    except Exception as exc:  # network, auth or TLS failure; message never includes secrets
        row.last_error = f"Sending failed ({type(exc).__name__})."
        notifications.notify(
            db,
            ws.id,
            "report",
            "The weekly report could not be emailed",
            body=row.last_error,
            link="/automation",
            severity="warn",
            dedupe_key=f"report-failed:{now.date()}",
        )
        db.commit()
        raise ReportError(row.last_error) from exc
    row.last_sent_at, row.last_error = now, ""
    db.commit()
    return owner.email


def send_if_due(db: Session, ws: Workspace, now: datetime | None = None) -> bool:
    now = now or datetime.now(UTC)
    row = get_setting(db, ws)
    db.commit()
    if not row.enabled or not smtp_configured():
        return False
    local = now.astimezone(automation._tz(ws))
    if local.weekday() != row.weekday or local.hour < SEND_HOUR:
        return False
    last = automation._aware(row.last_sent_at)
    if last and now - last < timedelta(days=6):
        return False
    failed_at = automation._aware(row.updated_at)
    if row.last_error and failed_at and now - failed_at < timedelta(hours=6):
        return False  # do not hammer the mail server after a failure
    try:
        send_report(db, ws, now)
    except ReportError:
        return False
    return True
