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
    sched.start()
    log.info("Scheduler started (every %ss)", s.scheduler_interval_seconds)
    return sched
