"""Vercel Cron entrypoints. Vercel calls these with GET and `Authorization: Bearer $CRON_SECRET`.
They run the same jobs as the in-process scheduler, which is off on serverless."""

import hmac
import os

from fastapi import APIRouter, Header, HTTPException

from app.workers import scheduler

router = APIRouter(prefix="/api/cron", tags=["cron"])

_JOBS = {
    "publish": scheduler.tick,
    "analytics": scheduler.analytics_tick,
    "inbox": scheduler.inbox_tick,
    "automation": scheduler.automation_job,
}


@router.get("/{job}")
def run_job(job: str, authorization: str = Header(default="")) -> dict:
    secret = os.environ.get("CRON_SECRET", "")
    if not secret or not hmac.compare_digest(authorization, f"Bearer {secret}"):
        raise HTTPException(status_code=401, detail="Unauthorized")
    fn = _JOBS.get(job)
    if fn is None:
        raise HTTPException(status_code=404, detail="Unknown job")
    return {"job": job, "result": fn()}
