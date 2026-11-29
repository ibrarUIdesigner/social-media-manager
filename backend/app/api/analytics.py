from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.db import get_db
from app.models import KpiSnapshot, User, Workspace
from app.services import analytics as svc
from app.services import leads as lead_svc
from app.services.workspaces import audit

router = APIRouter(
    prefix="/api/analytics", dependencies=[Depends(csrf_protect)], tags=["analytics"]
)


@router.post("/sync")
def sync_now(
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Manual sync. Read-only against the platforms, so it is not blocked by the publishing
    pause. Each run adds new snapshots; nothing is overwritten."""
    summary = svc.sync_workspace(db, ws, force=True)
    audit(
        db,
        user,
        ws.id,
        "analytics.sync",
        "workspace",
        ws.id,
        {
            "accounts": summary["accounts_synced"],
            "posts": summary["posts_synced"],
            "errors": len(summary["errors"]),
        },
    )
    db.commit()
    return {**summary, "last_synced": svc.last_synced(db, ws)}


@router.get("/overview")
def overview(
    days: int = Query(default=30, ge=7, le=180),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> dict:
    return {
        "days": days,
        "last_synced": svc.last_synced(db, ws),
        "kpis": svc.compute_kpis(db, ws, days),
        "business": lead_svc.business_kpis(db, ws, days),
        "followers_series": svc.followers_series(db, ws, days),
        "posts_series": svc.posts_series(db, ws, days),
        "platforms": svc.platform_comparison(db, ws, days),
    }


@router.get("/posts")
def posts(
    days: int = Query(default=30, ge=7, le=180),
    platform: str | None = Query(default=None, pattern="^(linkedin|x|facebook|instagram)$"),
    sort: str = Query(default="engagement_rate_impressions"),
    account_id: str | None = Query(default=None, max_length=36),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> dict:
    if sort not in svc.RANK_METRICS:
        raise HTTPException(422, f"sort must be one of: {', '.join(svc.RANK_METRICS)}")
    rows = svc.post_rows(db, ws, days, platform, sort, account_id=account_id)
    compared = [r for r in rows if r["vs_median"] is not None]
    return {
        "sort": sort,
        "rows": rows,
        "comparison": {
            "needed": svc.MIN_FOR_COMPARISON,
            "standout_ratio": svc.STANDOUT_RATIO,
            "enough": bool(compared),
            "measured": len([r for r in rows if r["rank"] is not None]),
        },
    }


@router.get("/best-times")
def best_times(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)) -> dict:
    return svc.best_times(db, ws)


@router.get("/kpi-history")
def kpi_history(
    name: str = Query(pattern="^[a-z_]{3,40}$"),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.scalars(
        select(KpiSnapshot)
        .where(KpiSnapshot.workspace_id == ws.id, KpiSnapshot.kpi_name == name)
        .order_by(KpiSnapshot.snapshot_date)
    ).all()
    return [
        {
            "date": r.snapshot_date,
            "value": r.value,
            "formula_version": r.formula_version,
            "period_days": r.period_days,
        }
        for r in rows
    ]


@router.get("/definitions")
def definitions(_: User = Depends(current_user)) -> dict:
    return {
        "platforms": svc.DEFINITIONS,
        "kpis": {k: {"label": v[0], "formula": v[3]} for k, v in svc.KPI_DEFS.items()},
        "formula_version": svc.FORMULA_VERSION,
    }
