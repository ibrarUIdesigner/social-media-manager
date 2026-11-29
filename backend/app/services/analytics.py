"""Analytics: metric sync, raw storage, normalized KPIs, rankings, best times.

Rules (AGENTS.md / PRD section 8):
- Raw platform metrics (post_metrics_raw, account_stats_raw) are stored exactly as returned.
  A metric the API did not return is a MetricGap with a reason; it is never stored as zero.
- Normalized KPIs are derived from the raw tables with a versioned, inspectable formula and
  a list of the inputs used. Different platform definitions (impressions vs reach vs views)
  are kept separate and never summed together.
- Best-time suggestions need a minimum sample size, otherwise we say what is missing.
"""

import logging
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.crypto import CryptoNotConfigured, decrypt
from app.integrations.base import AccountInfo, AdapterError, MetricsResult, TokenSet
from app.integrations.registry import get_adapter
from app.models import (
    AccountStatRaw,
    AccountToken,
    ContentItem,
    KpiSnapshot,
    Lead,
    MetricGap,
    PostMetricRaw,
    PostVariant,
    SocialAccount,
    Workspace,
)

log = logging.getLogger("brandpilot.analytics")

FORMULA_VERSION = "v1"
CHECKPOINTS = (timedelta(hours=1), timedelta(hours=24), timedelta(days=7), timedelta(days=30))
ENGAGEMENT_METRICS = (
    "likes",
    "comments",
    "shares",
    "saves",
    "reposts",
    "replies",
    "quotes",
    "bookmarks",
    "reactions",
)
MIN_BUCKET_POSTS = 5
MIN_TOTAL_POSTS = 15
SYNC_WINDOW_DAYS = 90
RANK_METRICS = (
    "engagement_rate_impressions",
    "engagement_rate_reach",
    "impressions",
    "reach",
    "views",
    "engagements",
    "likes",
    "comments",
    "shares",
    "saves",
    "link_clicks",
)

# What each platform means by a metric. Shown in the UI so numbers are never compared blindly.
DEFINITIONS: dict[str, dict[str, str]] = {
    "linkedin": {
        "_note": "Post and follower analytics need LinkedIn's separate analytics approval. "
        "Until granted, every LinkedIn metric is Unavailable (permission).",
    },
    "x": {
        "impressions": "Times the post was displayed. Repeat views are counted.",
        "followers": "Accounts following the profile.",
        "_note": "Reach and link clicks are not in X's public metrics. For threads only the "
        "opening post is measured. Availability depends on your X API tier.",
    },
    "facebook": {
        "impressions": "Retired by Meta for Page posts, so it is Unavailable. Views are a different measurement and are not used in its place.",
        "views": "Times the post was played or displayed (Meta's replacement for impressions). Not the same as reach.",
        "reach": "Unique people who viewed the post (Meta's unique viewers). Not the same as impressions.",
        "followers": "People following the Page.",
        "_note": "Reactions and comments need the pages_read_user_content permission. Meta retires insight metrics over time; any metric it refuses shows Unavailable.",
    },
    "instagram": {
        "reach": "Unique accounts that saw the media.",
        "views": "Times the media was played or displayed. Not the same as impressions or reach.",
        "followers": "Accounts following the profile.",
        "_note": "Instagram has no impressions for newer media, so impressions are Unavailable.",
    },
}

KPI_DEFS = {
    "followers_total": (
        "Total followers",
        "audience",
        "count",
        "Sum of the latest follower count reported by each connected account.",
    ),
    "followers_gained": (
        "Followers gained",
        "audience",
        "count",
        "For each account: latest follower count minus its earliest in the period, summed. "
        "Needs snapshots at least 20 hours apart.",
    ),
    "posts_published": (
        "Posts published",
        "activity",
        "count",
        "Count of posts published through BrandPilot in the period (your own history).",
    ),
    "impressions_total": (
        "Total impressions",
        "reach",
        "count",
        "Sum of each post's latest impressions. Only posts whose platform reported impressions.",
    ),
    "reach_total": (
        "Total reach",
        "reach",
        "count",
        "Sum of each post's latest reach (unique accounts). Only posts whose platform reported reach.",
    ),
    "views_total": (
        "Total views",
        "reach",
        "count",
        "Sum of each post's latest views (Instagram and Facebook). A different measurement from impressions.",
    ),
    "engagements_total": (
        "Total engagements",
        "engagement",
        "count",
        "Sum of the interaction counts each platform reports (likes, comments, shares, saves, "
        "reposts, replies, quotes, bookmarks, reactions). Interaction sets differ per platform.",
    ),
    "engagement_rate_impressions": (
        "Engagement rate (per impression)",
        "engagement",
        "percent",
        "Mean over posts of engagements / impressions x 100. Only posts with impressions > 0 and "
        "at least one interaction metric.",
    ),
    "engagement_rate_reach": (
        "Engagement rate (per reach)",
        "engagement",
        "percent",
        "Mean over posts of engagements / reach x 100. Only posts with reach > 0 and at least one "
        "interaction metric.",
    ),
    "metric_coverage": (
        "Posts with real metrics",
        "quality",
        "percent",
        "Share of published posts for which a platform returned impressions, reach or views.",
    ),
}


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


# ================================================================== sync
def _token(db: Session, acct: SocialAccount) -> TokenSet | None:
    row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == acct.id))
    if row is None:
        return None
    return TokenSet(
        access_token=decrypt(row.access_token_enc),
        refresh_token=decrypt(row.refresh_token_enc) if row.refresh_token_enc else None,
        expires_at=_aware(row.expires_at),
        scopes=list(row.scopes or []),
    )


def _upsert_gap(
    db: Session,
    ws_id: str,
    metric: str,
    reason: str,
    now: datetime,
    *,
    variant_id: str | None = None,
    account_id: str | None = None,
) -> None:
    q = select(MetricGap).where(
        MetricGap.workspace_id == ws_id,
        MetricGap.metric_name == metric,
        MetricGap.post_variant_id.is_(None)
        if variant_id is None
        else MetricGap.post_variant_id == variant_id,
        MetricGap.social_account_id.is_(None)
        if account_id is None
        else MetricGap.social_account_id == account_id,
    )
    g = db.scalar(q)
    if g is None:
        g = MetricGap(
            workspace_id=ws_id,
            post_variant_id=variant_id,
            social_account_id=account_id,
            metric_name=metric,
            reason=reason,
            checked_at=now,
        )
        db.add(g)
    else:
        g.reason, g.checked_at = reason, now


def _clear_gap(
    db: Session, ws_id: str, metric: str, *, variant_id: str | None, account_id: str | None
) -> None:
    q = select(MetricGap).where(MetricGap.workspace_id == ws_id, MetricGap.metric_name == metric)
    q = (
        q.where(MetricGap.post_variant_id == variant_id)
        if variant_id
        else q.where(MetricGap.post_variant_id.is_(None))
    )
    q = (
        q.where(MetricGap.social_account_id == account_id)
        if account_id
        else q.where(MetricGap.social_account_id.is_(None))
    )
    for g in db.scalars(q):
        db.delete(g)


def _last_capture(db: Session, v: PostVariant) -> datetime | None:
    raw = db.scalar(
        select(PostMetricRaw.captured_at)
        .where(PostMetricRaw.post_variant_id == v.id)
        .order_by(PostMetricRaw.captured_at.desc())
        .limit(1)
    )
    gap = db.scalar(
        select(MetricGap.checked_at)
        .where(MetricGap.post_variant_id == v.id)
        .order_by(MetricGap.checked_at.desc())
        .limit(1)
    )
    times = [t for t in (_aware(raw), _aware(gap)) if t]
    return max(times) if times else None


def post_needs_capture(db: Session, v: PostVariant, now: datetime, force: bool) -> bool:
    last = _last_capture(db, v)
    if force:
        return last is None or now - last >= timedelta(minutes=10)
    pub = _aware(v.published_at)
    if pub is None:
        return False
    due = [pub + c for c in CHECKPOINTS if pub + c <= now]
    return bool(due) and (last is None or last < max(due))


def _store_post(db: Session, ws_id: str, v: PostVariant, res: MetricsResult, now: datetime) -> int:
    for name, value in res.available.items():
        db.add(
            PostMetricRaw(
                workspace_id=ws_id,
                post_variant_id=v.id,
                captured_at=now,
                metric_name=name,
                value=value,
            )
        )
        _clear_gap(db, ws_id, name, variant_id=v.id, account_id=None)
    for name, reason in res.unavailable.items():
        if name not in res.available:
            _upsert_gap(db, ws_id, name, reason, now, variant_id=v.id)
    return len(res.unavailable)


def _store_account(
    db: Session, ws_id: str, acct: SocialAccount, res: MetricsResult, now: datetime
) -> int:
    for name, value in res.available.items():
        db.add(
            AccountStatRaw(
                workspace_id=ws_id,
                social_account_id=acct.id,
                captured_at=now,
                metric_name=name,
                value=value,
            )
        )
        _clear_gap(db, ws_id, name, variant_id=None, account_id=acct.id)
    for name, reason in res.unavailable.items():
        if name not in res.available:
            _upsert_gap(db, ws_id, name, reason, now, account_id=acct.id)
    return len(res.unavailable)


def sync_workspace(
    db: Session, ws: Workspace, now: datetime | None = None, force: bool = False
) -> dict:
    """Capture account stats and post metrics. Safe to repeat: each capture is a new snapshot."""
    now = now or now_utc()
    summary = {"accounts_synced": 0, "posts_synced": 0, "gaps": 0, "errors": [], "skipped": []}
    accounts = db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id,
            SocialAccount.mode == "api",
            SocialAccount.status == "connected",
        )
    ).all()
    for acct in accounts:
        label = f"{acct.platform} {acct.handle}".strip()
        if acct.next_allowed_at and _aware(acct.next_allowed_at) > now:
            summary["skipped"].append(f"{label}: waiting out a rate limit")
            continue
        try:
            token = _token(db, acct)
        except CryptoNotConfigured as exc:
            summary["errors"].append(f"{label}: {exc}")
            continue
        if token is None:
            summary["errors"].append(f"{label}: no stored credentials; reconnect")
            continue
        adapter = get_adapter(acct.platform)
        info = AccountInfo(acct.external_id, acct.handle, acct.display_name, acct.capabilities)
        try:
            last_stat = db.scalar(
                select(AccountStatRaw.captured_at)
                .where(AccountStatRaw.social_account_id == acct.id)
                .order_by(AccountStatRaw.captured_at.desc())
                .limit(1)
            )
            last_gap = db.scalar(
                select(MetricGap.checked_at)
                .where(MetricGap.social_account_id == acct.id)
                .order_by(MetricGap.checked_at.desc())
                .limit(1)
            )
            seen = [t for t in (_aware(last_stat), _aware(last_gap)) if t]
            last = max(seen) if seen else None
            if force or last is None or now - last >= timedelta(hours=20):
                summary["gaps"] += _store_account(
                    db, ws.id, acct, adapter.fetch_account_stats(info, token), now
                )
            posts = db.scalars(
                select(PostVariant).where(
                    PostVariant.workspace_id == ws.id,
                    PostVariant.social_account_id == acct.id,
                    PostVariant.status == "published",
                    PostVariant.platform_post_id.is_not(None),
                    PostVariant.published_at >= now - timedelta(days=SYNC_WINDOW_DAYS),
                )
            ).all()
            for v in posts:
                if v.platform_post_id.startswith("manual:") or not post_needs_capture(
                    db, v, now, force
                ):
                    continue
                summary["gaps"] += _store_post(
                    db, ws.id, v, adapter.fetch_post_metrics(info, token, v.platform_post_id), now
                )
                summary["posts_synced"] += 1
            summary["accounts_synced"] += 1
            db.commit()
        except AdapterError as exc:
            db.rollback()
            if exc.status_code == 401:
                acct.status, acct.status_detail = (
                    "expired",
                    "The platform rejected the token. Reconnect.",
                )
            elif exc.status_code == 429:
                acct.next_allowed_at = now + timedelta(seconds=exc.retry_after or 900)
            summary["errors"].append(f"{label}: {exc}")
            db.commit()
    snapshot_kpis(db, ws, now)
    return summary


# ================================================================== reading raw data
def _posts(
    db: Session,
    ws: Workspace,
    days: int,
    now: datetime,
    platform: str | None = None,
    account_id: str | None = None,
) -> list[tuple[PostVariant, ContentItem]]:
    q = (
        select(PostVariant, ContentItem)
        .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
        .where(
            PostVariant.workspace_id == ws.id,
            PostVariant.status == "published",
            PostVariant.published_at >= now - timedelta(days=days),
            PostVariant.published_at <= now,
        )
        .order_by(PostVariant.published_at.desc())
    )
    if platform:
        q = q.where(PostVariant.platform == platform)
    if account_id:
        q = q.where(PostVariant.social_account_id == account_id)
    return [
        (v, i)
        for v, i in db.execute(q).all()
        if not (v.platform_post_id or "").startswith("manual:")
    ]


def _latest(
    db: Session, variant_ids: list[str]
) -> tuple[dict[str, dict[str, float]], dict[str, datetime]]:
    latest: dict[str, dict[str, float]] = defaultdict(dict)
    when: dict[str, datetime] = {}
    if not variant_ids:
        return latest, when
    rows = db.scalars(
        select(PostMetricRaw)
        .where(PostMetricRaw.post_variant_id.in_(variant_ids))
        .order_by(PostMetricRaw.captured_at)
    )
    for r in rows:
        latest[r.post_variant_id][r.metric_name] = r.value  # later captures overwrite earlier
        when[r.post_variant_id] = _aware(r.captured_at)
    return latest, when


def _gaps(db: Session, variant_ids: list[str]) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = defaultdict(dict)
    if variant_ids:
        for g in db.scalars(select(MetricGap).where(MetricGap.post_variant_id.in_(variant_ids))):
            out[g.post_variant_id][g.metric_name] = g.reason
    return out


def engagements_of(m: dict[str, float]) -> float | None:
    got = [m[k] for k in ENGAGEMENT_METRICS if k in m]
    return sum(got) if got else None


def rate_of(m: dict[str, float], denominator: str) -> float | None:
    eng, den = engagements_of(m), m.get(denominator)
    if eng is None or not den or den <= 0:
        return None
    return eng / den * 100


# ================================================================== KPIs
def _kpi(name: str, value, *, inputs=None, coverage=None, reason=None) -> dict:
    label, group, unit, formula = KPI_DEFS[name]
    return {
        "name": name,
        "label": label,
        "group": group,
        "unit": unit,
        "value": value,
        "formula": formula,
        "formula_version": FORMULA_VERSION,
        "inputs": inputs or {},
        "coverage": coverage,
        "reason": reason if value is None else None,
    }


def _latest_account_stat(db: Session, acct_id: str, metric: str) -> AccountStatRaw | None:
    return db.scalar(
        select(AccountStatRaw)
        .where(AccountStatRaw.social_account_id == acct_id, AccountStatRaw.metric_name == metric)
        .order_by(AccountStatRaw.captured_at.desc())
        .limit(1)
    )


def compute_kpis(
    db: Session, ws: Workspace, days: int = 30, now: datetime | None = None
) -> list[dict]:
    now = now or now_utc()
    accounts = db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id,
            SocialAccount.mode == "api",
            SocialAccount.status != "disconnected",
        )
    ).all()
    out: list[dict] = []

    # --- followers
    have, missing = [], []
    for a in accounts:
        s = _latest_account_stat(db, a.id, "followers")
        if s:
            have.append(
                {
                    "platform": a.platform,
                    "account": a.handle,
                    "followers": s.value,
                    "captured_at": _aware(s.captured_at).isoformat(),
                }
            )
        else:
            g = db.scalar(
                select(MetricGap).where(
                    MetricGap.social_account_id == a.id, MetricGap.metric_name == "followers"
                )
            )
            missing.append(
                {
                    "platform": a.platform,
                    "account": a.handle,
                    "reason": g.reason if g else "not_yet_synced",
                }
            )
    reason = (
        "No connected account has reported followers yet."
        if accounts
        else "No social account is connected."
    )
    out.append(
        _kpi(
            "followers_total",
            sum(h["followers"] for h in have) if have else None,
            inputs={"accounts": have, "missing": missing},
            reason=reason + " Run a sync, or see the reasons per account.",
        )
    )

    gained, gained_in = 0.0, []
    since = now - timedelta(days=days)
    for a in accounts:
        rows = db.scalars(
            select(AccountStatRaw)
            .where(
                AccountStatRaw.social_account_id == a.id,
                AccountStatRaw.metric_name == "followers",
                AccountStatRaw.captured_at >= since,
            )
            .order_by(AccountStatRaw.captured_at)
        ).all()
        if len(rows) >= 2 and _aware(rows[-1].captured_at) - _aware(
            rows[0].captured_at
        ) >= timedelta(hours=20):
            d = rows[-1].value - rows[0].value
            gained += d
            gained_in.append(
                {
                    "platform": a.platform,
                    "account": a.handle,
                    "from": rows[0].value,
                    "to": rows[-1].value,
                    "change": d,
                }
            )
    out.append(
        _kpi(
            "followers_gained",
            gained if gained_in else None,
            inputs={"accounts": gained_in},
            reason="Needs follower snapshots at least 20 hours apart. Sync again tomorrow to build history.",
        )
    )

    # --- posts and per-post metrics
    posts = _posts(db, ws, days, now)
    ids = [v.id for v, _ in posts]
    latest, _when = _latest(db, ids)
    out.append(_kpi("posts_published", float(len(posts)), inputs={"period_days": days}))

    def total(metric: str, name: str) -> None:
        vals = [(v, latest[v.id][metric]) for v, _ in posts if metric in latest.get(v.id, {})]
        out.append(
            _kpi(
                name,
                sum(x for _, x in vals) if vals else None,
                inputs={
                    "posts": [
                        {"platform": v.platform, "id": v.platform_post_id, metric: x}
                        for v, x in vals
                    ]
                },
                coverage={"with": len(vals), "total": len(posts)},
                reason="No published post has this metric from its platform yet (see per-post reasons)."
                if posts
                else "No posts were published in this period.",
            )
        )

    total("impressions", "impressions_total")
    total("reach", "reach_total")
    total("views", "views_total")

    eng = [(v, engagements_of(latest.get(v.id, {}))) for v, _ in posts]
    eng = [(v, e) for v, e in eng if e is not None]
    out.append(
        _kpi(
            "engagements_total",
            sum(e for _, e in eng) if eng else None,
            inputs={
                "posts": [
                    {"platform": v.platform, "id": v.platform_post_id, "engagements": e}
                    for v, e in eng
                ]
            },
            coverage={"with": len(eng), "total": len(posts)},
            reason="No post has interaction metrics yet.",
        )
    )
    for den, name in (
        ("impressions", "engagement_rate_impressions"),
        ("reach", "engagement_rate_reach"),
    ):
        rates = [(v, rate_of(latest.get(v.id, {}), den)) for v, _ in posts]
        rates = [(v, r) for v, r in rates if r is not None]
        out.append(
            _kpi(
                name,
                sum(r for _, r in rates) / len(rates) if rates else None,
                inputs={
                    "posts": [
                        {
                            "platform": v.platform,
                            "id": v.platform_post_id,
                            "rate_percent": round(r, 3),
                        }
                        for v, r in rates
                    ]
                },
                coverage={"with": len(rates), "total": len(posts)},
                reason=f"Needs posts with {den} and an interaction metric.",
            )
        )
    cov = [
        v
        for v, _ in posts
        if any(k in latest.get(v.id, {}) for k in ("impressions", "reach", "views"))
    ]
    out.append(
        _kpi(
            "metric_coverage",
            len(cov) / len(posts) * 100 if posts else None,
            inputs={"with_metrics": len(cov), "published": len(posts)},
            coverage={"with": len(cov), "total": len(posts)},
            reason="No posts were published in this period.",
        )
    )
    return out


def snapshot_kpis(db: Session, ws: Workspace, now: datetime) -> None:
    """Persist today's normalized KPIs (30-day window) so trends are kept as history."""
    day = now.strftime("%Y-%m-%d")
    for k in compute_kpis(db, ws, 30, now):
        if k["value"] is None:
            continue
        row = db.scalar(
            select(KpiSnapshot).where(
                KpiSnapshot.workspace_id == ws.id,
                KpiSnapshot.kpi_name == k["name"],
                KpiSnapshot.period_days == 30,
                KpiSnapshot.snapshot_date == day,
            )
        )
        if row is None:
            row = KpiSnapshot(
                workspace_id=ws.id,
                kpi_name=k["name"],
                period_days=30,
                snapshot_date=day,
                period_start=now - timedelta(days=30),
                period_end=now,
            )
            db.add(row)
        row.value, row.inputs, row.formula_version, row.period_end = (
            k["value"],
            k["inputs"],
            FORMULA_VERSION,
            now,
        )
    db.commit()


# ================================================================== tables, series, comparison
MIN_FOR_COMPARISON = 5  # measured posts needed before posts are compared with each other
STANDOUT_RATIO = 2.0  # at least twice the median of the posts being compared


def post_url(platform: str, post_id: str | None) -> str | None:
    """A link to the post where the platform's id format allows one without another API call."""
    pid = (post_id or "").strip()
    if not pid or pid.startswith("manual:"):
        return None
    if platform == "facebook":
        return f"https://www.facebook.com/{pid}"
    if platform == "x":
        return f"https://x.com/i/web/status/{pid}"
    if platform == "linkedin" and pid.startswith("urn:li:"):
        return f"https://www.linkedin.com/feed/update/{pid}"
    return None


def post_rows(
    db: Session,
    ws: Workspace,
    days: int,
    platform: str | None,
    sort: str,
    now: datetime | None = None,
    account_id: str | None = None,
) -> list[dict]:
    now = now or now_utc()
    posts = _posts(db, ws, days, now, platform, account_id)
    accounts = {
        a.id: (a.display_name or a.handle)
        for a in db.scalars(select(SocialAccount).where(SocialAccount.workspace_id == ws.id))
    }
    ids = [v.id for v, _ in posts]
    latest, when = _latest(db, ids)
    gaps = _gaps(db, ids)
    # Leads whose first recorded or reported source was this post (association, not cause).
    # Unavailable (None) until the workspace has any lead at all.
    tracking = db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == ws.id))
    lead_counts = dict(
        db.execute(
            select(Lead.source_post_variant_id, func.count())
            .where(Lead.workspace_id == ws.id, Lead.source_post_variant_id.is_not(None))
            .group_by(Lead.source_post_variant_id)
        ).all()
    )
    rows = []
    for v, item in posts:
        m = latest.get(v.id, {})
        derived = {
            "engagements": engagements_of(m),
            "engagement_rate_impressions": rate_of(m, "impressions"),
            "engagement_rate_reach": rate_of(m, "reach"),
        }
        rows.append(
            {
                "variant_id": v.id,
                "item_id": item.id,
                "title": item.title,
                "platform": v.platform,
                "account_id": v.social_account_id,
                "account_name": accounts.get(v.social_account_id or "", ""),
                "excerpt": " ".join((v.body or "").split())[:180],
                "url": post_url(v.platform, v.platform_post_id),
                "published_at": _aware(v.published_at),
                "platform_post_id": v.platform_post_id,
                "metrics": m,
                "derived": derived,
                "unavailable": {k: r for k, r in gaps.get(v.id, {}).items() if k not in m},
                "captured_at": when.get(v.id),
                "leads": lead_counts.get(v.id, 0) if tracking else None,
            }
        )

    def key(r: dict) -> float | None:
        return r["derived"].get(sort) if sort in r["derived"] else r["metrics"].get(sort)

    rows.sort(key=lambda r: (key(r) is None, -(key(r) or 0)))
    # How each post compares with the typical post in this same list (an association in your own
    # numbers, never a prediction). Needs enough measured posts to mean anything.
    vals = sorted(k for r in rows if (k := key(r)) is not None)
    median = (vals[len(vals) // 2] + vals[(len(vals) - 1) // 2]) / 2 if vals else None
    enough = len(vals) >= MIN_FOR_COMPARISON and bool(median)
    for r in rows:
        k = key(r)
        r["vs_median"] = round(k / median, 2) if enough and k is not None else None
        r["standout"] = bool(r["vs_median"] and r["vs_median"] >= STANDOUT_RATIO)
    rank = 0
    for r in rows:
        if key(r) is not None:
            rank += 1
            r["rank"] = rank
        else:
            r["rank"] = None
    return rows


def followers_series(
    db: Session, ws: Workspace, days: int, now: datetime | None = None
) -> list[dict]:
    now = now or now_utc()
    accts = {
        a.id: a
        for a in db.scalars(select(SocialAccount).where(SocialAccount.workspace_id == ws.id))
    }
    rows = db.scalars(
        select(AccountStatRaw)
        .where(
            AccountStatRaw.workspace_id == ws.id,
            AccountStatRaw.metric_name == "followers",
            AccountStatRaw.captured_at >= now - timedelta(days=days),
        )
        .order_by(AccountStatRaw.captured_at)
    ).all()
    by_day: dict[tuple[str, str], dict] = {}
    for r in rows:  # last capture of each day wins
        a = accts.get(r.social_account_id)
        if a is None:
            continue
        d = _aware(r.captured_at).strftime("%Y-%m-%d")
        by_day[(r.social_account_id, d)] = {
            "date": d,
            "platform": a.platform,
            "account": a.handle,
            "value": r.value,
        }
    return sorted(by_day.values(), key=lambda x: (x["date"], x["platform"]))


def posts_series(db: Session, ws: Workspace, days: int, now: datetime | None = None) -> list[dict]:
    """Per publish day, from each post's latest metrics. Metrics are never merged across
    definitions; impressions and reach are separate columns, null when no post reported them."""
    now = now or now_utc()
    posts = _posts(db, ws, days, now)
    latest, _ = _latest(db, [v.id for v, _ in posts])
    days_map: dict[str, dict] = {}
    for v, _ in posts:
        d = _aware(v.published_at).strftime("%Y-%m-%d")
        row = days_map.setdefault(
            d, {"date": d, "posts": 0, "impressions": None, "reach": None, "engagements": None}
        )
        row["posts"] += 1
        m = latest.get(v.id, {})
        for k, val in (
            ("impressions", m.get("impressions")),
            ("reach", m.get("reach")),
            ("engagements", engagements_of(m)),
        ):
            if val is not None:
                row[k] = (row[k] or 0) + val
    return sorted(days_map.values(), key=lambda r: r["date"])


def platform_comparison(
    db: Session, ws: Workspace, days: int, now: datetime | None = None
) -> list[dict]:
    now = now or now_utc()
    posts = _posts(db, ws, days, now)
    latest, _ = _latest(db, [v.id for v, _ in posts])
    accounts = db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id,
            SocialAccount.mode == "api",
            SocialAccount.status != "disconnected",
        )
    ).all()
    out = []
    for p in ("linkedin", "x", "facebook", "instagram"):
        mine = [v for v, _ in posts if v.platform == p]
        accts = [a for a in accounts if a.platform == p]
        followers = [s.value for a in accts if (s := _latest_account_stat(db, a.id, "followers"))]

        def agg(metric: str, vs=mine) -> dict:
            vals = [latest[v.id][metric] for v in vs if metric in latest.get(v.id, {})]
            return {
                "value": sum(vals) if vals else None,
                "posts_with": len(vals),
                "posts_total": len(vs),
            }

        rates = [r for v in mine if (r := rate_of(latest.get(v.id, {}), "impressions")) is not None]
        rates_r = [r for v in mine if (r := rate_of(latest.get(v.id, {}), "reach")) is not None]
        out.append(
            {
                "platform": p,
                "connected_accounts": len(accts),
                "posts_published": len(mine),
                "followers": sum(followers) if followers else None,
                "impressions": agg("impressions"),
                "reach": agg("reach"),
                "views": agg("views"),
                "engagements": {
                    "value": sum(
                        e for v in mine if (e := engagements_of(latest.get(v.id, {}))) is not None
                    )
                    if any(engagements_of(latest.get(v.id, {})) is not None for v in mine)
                    else None,
                    "posts_with": sum(
                        1 for v in mine if engagements_of(latest.get(v.id, {})) is not None
                    ),
                    "posts_total": len(mine),
                },
                "engagement_rate_impressions": sum(rates) / len(rates) if rates else None,
                "engagement_rate_reach": sum(rates_r) / len(rates_r) if rates_r else None,
                "definitions": DEFINITIONS[p],
            }
        )
    return out


def best_times(db: Session, ws: Workspace, days: int = 90, now: datetime | None = None) -> dict:
    """Association between posting time and engagement rate. Needs enough posts; otherwise we
    report what is missing. This is correlation, not proof that timing caused the result."""
    now = now or now_utc()
    posts = _posts(db, ws, days, now)
    latest, _ = _latest(db, [v.id for v, _ in posts])
    try:
        tz = ZoneInfo(ws.timezone or "UTC")
    except Exception:
        tz = UTC
    samples = []
    for v, _ in posts:
        r = rate_of(latest.get(v.id, {}), "impressions")
        if r is None:
            r = rate_of(latest.get(v.id, {}), "reach")
        if r is not None:
            samples.append((_aware(v.published_at).astimezone(tz), r))
    base = {
        "samples": len(samples),
        "min_total": MIN_TOTAL_POSTS,
        "min_per_bucket": MIN_BUCKET_POSTS,
        "metric": "engagement rate (per impression, or per reach where impressions are unavailable)",
        "caveat": "Based on past association only. It does not prove that the time caused the result.",
    }
    if len(samples) < MIN_TOTAL_POSTS:
        return {
            **base,
            "sufficient": False,
            "hours": [],
            "days": [],
            "reason": f"Needs at least {MIN_TOTAL_POSTS} posts with engagement data; you have {len(samples)}.",
        }
    hours: dict[int, list[float]] = defaultdict(list)
    weekdays: dict[int, list[float]] = defaultdict(list)
    for t, r in samples:
        hours[t.hour // 3 * 3].append(r)
        weekdays[t.weekday()].append(r)

    def top(b: dict[int, list[float]], label) -> list[dict]:
        rows = [
            {"label": label(k), "posts": len(v), "avg_engagement_rate": sum(v) / len(v)}
            for k, v in b.items()
            if len(v) >= MIN_BUCKET_POSTS
        ]
        return sorted(rows, key=lambda x: -x["avg_engagement_rate"])[:3]

    names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    h, d = top(hours, lambda k: f"{k:02d}:00-{k + 3:02d}:00"), top(weekdays, lambda k: names[k])
    return {
        **base,
        "sufficient": bool(h or d),
        "hours": h,
        "days": d,
        "reason": None if (h or d) else f"No time slot has {MIN_BUCKET_POSTS} or more posts yet.",
    }


def last_synced(db: Session, ws: Workspace) -> datetime | None:
    a = db.scalar(
        select(AccountStatRaw.captured_at)
        .where(AccountStatRaw.workspace_id == ws.id)
        .order_by(AccountStatRaw.captured_at.desc())
        .limit(1)
    )
    b = db.scalar(
        select(PostMetricRaw.captured_at)
        .where(PostMetricRaw.workspace_id == ws.id)
        .order_by(PostMetricRaw.captured_at.desc())
        .limit(1)
    )
    c = db.scalar(
        select(MetricGap.checked_at)
        .where(MetricGap.workspace_id == ws.id)
        .order_by(MetricGap.checked_at.desc())
        .limit(1)
    )
    times = [t for t in (_aware(a), _aware(b), _aware(c)) if t]
    return max(times) if times else None
