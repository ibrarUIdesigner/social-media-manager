from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.ai import get_ai_provider
from app.ai.base import AIUnavailable
from app.ai.generation import GenerationError
from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.db import get_db
from app.models import Notification, PostVariant, StrategyReport, User, Workspace
from app.services import automation as svc
from app.services import notifications as notif
from app.services import reports, strategy
from app.services.workspaces import audit

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_protect)], tags=["automation"])


# ------------------------------------------------------------------ notifications
def _n(n: Notification) -> dict:
    return {
        "id": n.id,
        "kind": n.kind,
        "severity": n.severity,
        "title": n.title,
        "body": n.body,
        "link": n.link,
        "created_at": n.created_at,
        "read": n.read_at is not None,
    }


@router.get("/notifications")
def list_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> dict:
    q = select(Notification).where(Notification.workspace_id == ws.id)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    rows = db.scalars(q.order_by(Notification.created_at.desc()).limit(limit)).all()
    return {"unread": notif.unread_count(db, ws), "items": [_n(n) for n in rows]}


@router.post("/notifications/read-all")
def read_all(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)) -> dict:
    db.execute(
        update(Notification)
        .where(Notification.workspace_id == ws.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(UTC))
    )
    db.commit()
    return {"unread": 0}


@router.post("/notifications/{nid}/read")
def read_one(
    nid: str, ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
) -> dict:
    n = db.scalar(
        select(Notification).where(Notification.id == nid, Notification.workspace_id == ws.id)
    )
    if not n:
        raise HTTPException(404, "Notification not found")
    if n.read_at is None:
        n.read_at = datetime.now(UTC)
        db.commit()
    return {"unread": notif.unread_count(db, ws)}


@router.post("/notifications/refresh")
def refresh_notifications(
    ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
) -> dict:
    """Scan now instead of waiting for the next automation pass."""
    made = notif.generate(db, ws)
    return {"created": made, "unread": notif.unread_count(db, ws)}


# ------------------------------------------------------------------ daily plan
@router.get("/plan/today")
def plan_today(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)) -> dict:
    return svc.get_plan(db, ws)


# ------------------------------------------------------------------ routine auto-publish
class AutoPatch(BaseModel):
    enabled: bool | None = None
    daily_cap: int | None = Field(default=None, ge=1, le=5)


class QueueIn(BaseModel):
    queued: bool


@router.get("/automation/auto")
def auto_get(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)) -> dict:
    return svc.auto_status(db, ws)


@router.patch("/automation/auto/{platform}")
def auto_patch(
    platform: str,
    body: AutoPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    if platform not in svc.PLATFORMS:
        raise HTTPException(404, "Unknown platform")
    try:
        svc.set_platform_auto(db, user, ws, platform, body.enabled, body.daily_cap)
    except svc.AutomationError as exc:
        raise HTTPException(409, str(exc)) from exc
    return svc.auto_status(db, ws)


@router.post("/variants/{variant_id}/auto-queue")
def auto_queue(
    variant_id: str,
    body: QueueIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    v = db.scalar(
        select(PostVariant).where(PostVariant.id == variant_id, PostVariant.workspace_id == ws.id)
    )
    if not v:
        raise HTTPException(404, "Post not found")
    try:
        svc.set_auto_queue(db, user, ws, v, body.queued)
    except svc.AutomationError as exc:
        raise HTTPException(409, str(exc)) from exc
    return svc.auto_status(db, ws)


# ------------------------------------------------------------------ strategist
class StrategyIn(BaseModel):
    days: int = Field(default=30, ge=7, le=90)


def _s(r: StrategyReport) -> dict:
    return {
        "id": r.id,
        "created_at": r.created_at,
        "period_days": r.period_days,
        "summary": r.summary,
        "recommendations": r.recommendations,
        "missing_data": r.missing_data,
        "sample": r.sample,
        "model": r.ai_metadata.get("model"),
    }


@router.post("/strategy/generate", status_code=201)
def strategy_generate(
    body: StrategyIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        provider = get_ai_provider("analysis")
        row = strategy.generate(db, user, ws, provider, body.days)
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except strategy.StrategyError as exc:
        raise HTTPException(409, str(exc)) from exc
    except GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return _s(row)


@router.get("/strategy")
def strategy_list(
    ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
) -> list[dict]:
    rows = db.scalars(
        select(StrategyReport)
        .where(StrategyReport.workspace_id == ws.id)
        .order_by(StrategyReport.created_at.desc())
        .limit(10)
    ).all()
    return [_s(r) for r in rows]


# ------------------------------------------------------------------ email reports
class ReportSettingsIn(BaseModel):
    enabled: bool | None = None
    weekday: int | None = Field(default=None, ge=0, le=6)
    include_strategy: bool | None = None


def _rs(db: Session, ws: Workspace) -> dict:
    row = reports.get_setting(db, ws)
    db.commit()
    owner = db.get(User, ws.owner_id)
    return {
        "enabled": row.enabled,
        "weekday": row.weekday,
        "weekday_name": reports.WEEKDAYS[row.weekday],
        "include_strategy": row.include_strategy,
        "last_sent_at": row.last_sent_at,
        "last_error": row.last_error,
        "smtp_configured": reports.smtp_configured(),
        "recipient": owner.email,
        "send_hour": reports.SEND_HOUR,
    }


@router.get("/reports/settings")
def report_settings(
    ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
) -> dict:
    return _rs(db, ws)


@router.put("/reports/settings")
def report_settings_put(
    body: ReportSettingsIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    row = reports.get_setting(db, ws)
    if body.enabled is True and not reports.smtp_configured():
        raise HTTPException(409, "Email is not configured on the server (SMTP_HOST and SMTP_FROM).")
    if body.enabled is not None:
        row.enabled = body.enabled
    if body.weekday is not None:
        row.weekday = body.weekday
    if body.include_strategy is not None:
        row.include_strategy = body.include_strategy
    audit(
        db,
        user,
        ws.id,
        "report.settings",
        "report_setting",
        row.id,
        body.model_dump(exclude_none=True),
    )
    db.commit()
    return _rs(db, ws)


@router.get("/reports/preview")
def report_preview(
    ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
) -> dict:
    r = reports.build_report(db, ws)
    db.commit()
    return {"subject": r["subject"], "sections": r["sections"]}


@router.post("/reports/send-now")
def report_send(
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        to = reports.send_report(db, ws)
    except reports.ReportError as exc:
        raise HTTPException(409, str(exc)) from exc
    audit(db, user, ws.id, "report.send", "workspace", ws.id)
    db.commit()
    return {"sent_to": to}
