"""Lightweight in-process scheduler (APScheduler). Due state lives in the database, so a
restart loses nothing; the atomic claim in publish_variant makes overlapping workers safe.
Job functions take plain IDs so a later move to Celery + Redis is a wiring change only."""

import logging
from datetime import datetime

from apscheduler.schedulers.background import BackgroundScheduler

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.services import publishing

log = logging.getLogger("brandpilot.scheduler")


def run_publish(variant_id: str) -> str:
    with SessionLocal() as db:
        return publishing.publish_variant(db, variant_id)


def tick(now: datetime | None = None) -> dict:
    now = now or publishing.now_utc()
    results: dict[str, int] = {}
    with SessionLocal() as db:
        recovered = publishing.recover_stuck(db, now)
        ids = publishing.due_ids(db, now)
    for vid in ids:
        try:
            with SessionLocal() as db:
                out = publishing.publish_variant(db, vid, now)
        except Exception:  # one bad post must not stop the rest
            log.exception("publish job failed for %s", vid)
            out = "error"
        results[out] = results.get(out, 0) + 1
    if recovered:
        results["recovered"] = recovered
    return results


def analytics_tick(now: datetime | None = None) -> dict:
    """Capture metrics for every workspace (read-only against platforms; independent of the
    publishing pause). One failing workspace does not stop the others."""
    from sqlalchemy import select

    from app.models import Workspace
    from app.services import analytics

    now = now or publishing.now_utc()
    totals = {"workspaces": 0, "posts_synced": 0, "errors": 0}
    with SessionLocal() as db:
        ids = list(db.scalars(select(Workspace.id)))
    for wid in ids:
        try:
            with SessionLocal() as db:
                ws = db.get(Workspace, wid)
                r = analytics.sync_workspace(db, ws, now)
            totals["workspaces"] += 1
            totals["posts_synced"] += r["posts_synced"]
            totals["errors"] += len(r["errors"])
        except Exception:
            log.exception("analytics sync failed for workspace %s", wid)
            totals["errors"] += 1
    return totals


def inbox_tick(now: datetime | None = None) -> dict:
    """Pull new comments and mentions for every workspace (read-only against the platforms).
    It never sends anything; replies always need the user's approval."""
    from sqlalchemy import select

    from app.models import Workspace
    from app.services import inbox

    now = now or publishing.now_utc()
    totals = {"workspaces": 0, "new_items": 0, "errors": 0}
    with SessionLocal() as db:
        ids = list(db.scalars(select(Workspace.id)))
    for wid in ids:
        try:
            with SessionLocal() as db:
                r = inbox.sync_inbox(db, db.get(Workspace, wid), now)
            totals["workspaces"] += 1
            totals["new_items"] += r["new_items"]
            totals["errors"] += len(r["errors"])
        except Exception:
            log.exception("inbox sync failed for workspace %s", wid)
            totals["errors"] += 1
    return totals


def automation_job() -> dict:
    from app.services import automation

    return automation.automation_tick()


def start_scheduler() -> BackgroundScheduler | None:
    s = get_settings()
    if not s.scheduler_enabled:
        return None
    sched = BackgroundScheduler(timezone="UTC")
    sched.add_job(
        tick,
        "interval",
        seconds=s.scheduler_interval_seconds,
        max_instances=1,
        coalesce=True,
        id="publish-tick",
    )
    sched.add_job(
        analytics_tick,
        "interval",
        minutes=s.analytics_interval_minutes,
        max_instances=1,
        coalesce=True,
        id="analytics-tick",
    )
    sched.add_job(
        inbox_tick,
        "interval",
        minutes=s.inbox_interval_minutes,
        max_instances=1,
        coalesce=True,
        id="inbox-tick",
    )
    sched.add_job(
        automation_job,
        "interval",
        minutes=s.automation_interval_minutes,
        max_instances=1,
        coalesce=True,
        id="automation-tick",
    )
    sched.start()
    log.info("Scheduler started (every %ss)", s.scheduler_interval_seconds)
    return sched
