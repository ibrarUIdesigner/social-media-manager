"""AI strategist service: builds the measured-data bundle, calls the AI, validates, stores."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.base import AIProvider, AIUnavailable
from app.ai.context import build_system_prompt
from app.ai.strategist import (
    MIN_MEASURED_POSTS,
    PROMPT_VERSION,
    SYSTEM,
    build_prompt,
    parse,
    validate,
)
from app.core.config import get_settings
from app.models import InboxItem, StrategyReport, User, Workspace
from app.services import analytics
from app.services import leads as lead_svc
from app.services.studio import record_usage
from app.services.workspaces import audit


class StrategyError(Exception):
    """Safe to show to the user."""


def _put(bundle: dict, mid: str, label: str, value, note: str = "", coverage: str | None = None):
    bundle[mid] = {"label": label, "value": value, "note": note, "coverage": coverage}


def build_bundle(db: Session, ws: Workspace, days: int) -> tuple[dict[str, dict], int]:
    """Every measured value the strategist may cite. Returns (bundle, measured_post_count)."""
    b: dict[str, dict] = {}
    rows = analytics.post_rows(db, ws, days, None, "engagement_rate_impressions")
    measured = [r for r in rows if r["derived"]["engagements"] is not None]
    _put(b, "posts.published", f"Posts published (last {days} days)", len(rows))
    _put(b, "posts.measured", "Posts with engagement metrics", len(measured))

    for k in analytics.compute_kpis(db, ws, days):
        cov = k.get("coverage")
        _put(
            b,
            f"kpi.{k['name']}",
            k["label"],
            k["value"],
            k.get("reason") or "",
            f"{cov['with']} of {cov['total']} posts" if cov else None,
        )

    for p in analytics.platform_comparison(db, ws, days):
        pl = p["platform"]
        _put(b, f"platform.{pl}.posts", f"{pl}: posts published", p["posts_published"])
        for m in ("impressions", "reach", "engagements"):
            agg = p[m]
            _put(
                b,
                f"platform.{pl}.{m}",
                f"{pl}: total {m}",
                agg["value"],
                "not returned by the platform",
                f"{agg['posts_with']} of {agg['posts_total']} posts",
            )
        _put(
            b,
            f"platform.{pl}.engagement_rate_impressions",
            f"{pl}: engagement rate per impression (%)",
            p["engagement_rate_impressions"],
            "needs impressions and engagement data",
        )

    ranked = [r for r in rows if r["rank"] is not None][:3]
    for r in ranked:
        _put(
            b,
            f"post.{r['variant_id']}.engagement_rate_impressions",
            f"Top post '{r['title']}' ({r['platform']}): engagement rate per impression (%)",
            r["derived"]["engagement_rate_impressions"],
            "not available",
        )

    bt = analytics.best_times(db, ws)
    _put(
        b,
        "best_times.status",
        "Best-time analysis",
        "enough data" if bt.get("sufficient") else None,
        bt.get("reason") or "not enough posts",
    )
    if bt.get("sufficient") and bt.get("hours"):
        top = max(bt["hours"], key=lambda h: h["avg_engagement_rate"])
        _put(
            b,
            "best_times.top_hour",
            "Posting hour with highest average engagement rate",
            top["label"],
        )

    for k in lead_svc.business_kpis(db, ws, days):
        _put(
            b, f"business.{k['name']}", k["label"], k["value"], k.get("reason") or "", k["coverage"]
        )
    for name, r in lead_svc.funnel(db, ws, max(days, 30))["rates"].items():
        _put(
            b,
            f"funnel.{name}",
            f"Funnel: {name.replace('_', ' ')}",
            r["value"],
            r["reason"] or "",
            f"{r['n']} of {r['of']}",
        )

    inbox = db.scalar(
        select(func.count())
        .select_from(InboxItem)
        .where(
            InboxItem.workspace_id == ws.id,
            InboxItem.created_at >= analytics.now_utc() - timedelta(days=days),
        )
    )
    _put(b, "inbox.messages", f"Messages received (last {days} days)", inbox)
    return b, len(measured)


def missing_from(bundle: dict[str, dict]) -> list[dict]:
    return [
        {"id": mid, "label": m["label"], "reason": m["note"] or "unavailable"}
        for mid, m in bundle.items()
        if m["value"] is None
    ]


def generate(
    db: Session, user: User, ws: Workspace, provider: AIProvider, days: int = 30
) -> StrategyReport:
    bundle, measured = build_bundle(db, ws, days)
    if measured < MIN_MEASURED_POSTS:
        raise StrategyError(
            f"Not enough measured posts yet ({measured} of {MIN_MEASURED_POSTS} needed in the "
            f"last {days} days). Publish and sync more posts first."
        )
    brand, _ = build_system_prompt(db, ws.id)
    prompt = build_prompt(bundle, brand)
    try:
        res = provider.generate(SYSTEM, prompt, max_tokens=1800)
    except AIUnavailable:
        record_usage(db, user, ws, "strategist", provider, None, PROMPT_VERSION)
        raise
    record_usage(db, user, ws, "strategist", provider, res, PROMPT_VERSION)
    summary, recs, dropped = validate(parse(res.text), bundle, measured)
    missing = missing_from(bundle)
    row = StrategyReport(
        workspace_id=ws.id,
        user_id=user.id,
        period_days=days,
        summary=summary,
        recommendations=recs,
        missing_data=missing,
        sample={
            "measured_posts": measured,
            "days": days,
            "metrics_given": len(bundle) - len(missing),
            "metrics_missing": len(missing),
            "recommendations_dropped": dropped,
        },
        ai_metadata={
            "provider": get_settings().ai_provider,
            "model": res.model,
            "prompt_version": PROMPT_VERSION,
            "input_tokens": res.input_tokens,
            "output_tokens": res.output_tokens,
            "generated_at": datetime.now(UTC).isoformat(),
        },
    )
    db.add(row)
    db.flush()
    audit(db, user, ws.id, "strategy.generate", "strategy_report", row.id, {"days": days})
    db.commit()
    return row
