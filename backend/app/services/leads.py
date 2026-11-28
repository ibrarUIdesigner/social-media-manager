"""Lead pipeline, attribution and business KPIs.

Honesty rules:
- A lead is only ever created by the user (from an inbox item or by hand). Detected enquiries
  in the inbox are rule-based guesses and are never counted as leads.
- Attribution records where the FIRST interaction BrandPilot saw came from. It is a first-touch
  association, never proof that a post caused the sale. Leads with no source stay "unknown".
- Money is whatever the user typed. Nothing is estimated. Revenue shows how many won leads
  have a value, and is unavailable when currencies are mixed.
"""

from collections import defaultdict
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    ContentItem,
    InboxItem,
    Lead,
    LeadEvent,
    PostVariant,
    User,
    Workspace,
)
from app.services.workspaces import audit

STAGES = ("new", "contacted", "qualified", "proposal", "won", "lost")
OPEN_STAGES = ("new", "contacted", "qualified", "proposal")
QUALIFIED_STAGES = ("qualified", "proposal", "won")
CHANNELS = ("post", "dm", "mention", "referral", "search", "other")
ATTRIBUTION_CAVEAT = (
    "Source is where the first interaction was recorded or reported. It shows association, "
    "not proof that a post caused the sale."
)


class LeadError(Exception):
    """Safe to show to the user."""


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def _event(
    db: Session,
    lead: Lead,
    user: User | None,
    kind: str,
    note: str = "",
    from_stage: str = "",
    to_stage: str = "",
) -> None:
    db.add(
        LeadEvent(
            lead_id=lead.id,
            workspace_id=lead.workspace_id,
            kind=kind,
            note=note,
            from_stage=from_stage,
            to_stage=to_stage,
            actor_id=user.id if user else None,
        )
    )


def _check_variant(db: Session, ws_id: str, variant_id: str | None) -> None:
    if variant_id and not db.scalar(
        select(PostVariant.id).where(
            PostVariant.id == variant_id, PostVariant.workspace_id == ws_id
        )
    ):
        raise LeadError("That post does not belong to this workspace.")


# ================================================================== create / update
def create_lead(
    db: Session,
    user: User,
    ws: Workspace,
    *,
    name: str,
    handle: str = "",
    platform: str = "",
    company: str = "",
    service_interest: str = "",
    notes: str = "",
    attribution_channel: str = "",
    attribution_note: str = "",
    source_post_variant_id: str | None = None,
    next_follow_up_at: datetime | None = None,
) -> Lead:
    """A lead entered by hand. Its source is self-reported by the user."""
    if not name.strip():
        raise LeadError("A lead needs a name.")
    if attribution_channel and attribution_channel not in CHANNELS:
        raise LeadError("Unknown source channel.")
    _check_variant(db, ws.id, source_post_variant_id)
    known = bool(attribution_channel or source_post_variant_id)
    lead = Lead(
        workspace_id=ws.id,
        name=name.strip(),
        handle=handle.strip(),
        platform=platform,
        company=company.strip(),
        service_interest=service_interest.strip(),
        notes=notes,
        attribution_kind="self_reported" if known else "unknown",
        attribution_channel=attribution_channel or ("post" if source_post_variant_id else ""),
        attribution_note=attribution_note,
        source_post_variant_id=source_post_variant_id,
        next_follow_up_at=next_follow_up_at,
        first_touch_at=now_utc(),
    )
    db.add(lead)
    db.flush()
    _event(db, lead, user, "created", "Added by hand")
    audit(db, user, ws.id, "lead.create", "lead", lead.id, {"source": "manual"})
    db.commit()
    return lead


def lead_from_item(db: Session, user: User, ws: Workspace, item: InboxItem) -> tuple[Lead, bool]:
    """Turn an inbox item into a lead. If the same person is already a lead, the item is linked
    to that lead instead of creating a duplicate. Returns (lead, created)."""
    if item.lead_id:
        existing = db.get(Lead, item.lead_id)
        if existing:
            return existing, False
    dup = None
    if item.author_handle:
        dup = db.scalar(
            select(Lead).where(
                Lead.workspace_id == ws.id,
                Lead.platform == item.platform,
                Lead.handle == item.author_handle,
            )
        )
    if dup:
        item.lead_id = dup.id
        _event(db, dup, user, "note", f"Another {item.kind} from this person: {item.body[:140]}")
        audit(db, user, ws.id, "lead.link", "lead", dup.id, {"item": item.id})
        db.commit()
        return dup, False
    if item.source == "platform":
        # Recorded by BrandPilot: it saw this interaction arrive through the platform API.
        kind = "recorded"
        channel = (
            "post" if item.post_variant_id else ("dm" if item.kind == "message" else "mention")
        )
    else:
        kind = "self_reported"
        channel = "post" if item.post_variant_id else ("dm" if item.kind == "message" else "other")
    lead = Lead(
        workspace_id=ws.id,
        name=item.author_name or item.author_handle or "Unknown",
        handle=item.author_handle,
        platform=item.platform,
        attribution_kind=kind,
        attribution_channel=channel,
        source_inbox_item_id=item.id,
        source_post_variant_id=item.post_variant_id,
        first_touch_at=_aware(item.platform_created_at) or _aware(item.created_at) or now_utc(),
        notes=f"First message: {item.body[:500]}",
    )
    db.add(lead)
    db.flush()
    item.lead_id = lead.id
    _event(db, lead, user, "created", f"From a {item.kind} on {item.platform}")
    audit(db, user, ws.id, "lead.create", "lead", lead.id, {"source": "inbox", "item": item.id})
    db.commit()
    return lead, True


def update_lead(db: Session, user: User, ws: Workspace, lead: Lead, **fields) -> Lead:
    """Edit details. `fields` holds only what the caller sent (None clears nullable fields)."""
    if "attribution_channel" in fields and fields["attribution_channel"] not in (*CHANNELS, ""):
        raise LeadError("Unknown source channel.")
    if "source_post_variant_id" in fields:
        _check_variant(db, ws.id, fields["source_post_variant_id"])
    simple = (
        "name",
        "handle",
        "company",
        "service_interest",
        "notes",
        "currency",
        "attribution_note",
    )
    for k in simple:
        if k in fields and fields[k] is not None:
            setattr(lead, k, fields[k])
    if "value_amount" in fields:
        v = fields["value_amount"]
        if v is not None and v < 0:
            raise LeadError("A value cannot be negative.")
        if v != lead.value_amount:
            _event(
                db, lead, user, "value", f"Value set to {v}" if v is not None else "Value cleared"
            )
        lead.value_amount = v
    if "next_follow_up_at" in fields and fields["next_follow_up_at"] != lead.next_follow_up_at:
        lead.next_follow_up_at = fields["next_follow_up_at"]
        when = fields["next_follow_up_at"]
        _event(
            db, lead, user, "follow_up", f"Follow-up {when.date()}" if when else "Follow-up cleared"
        )
    if "attribution_channel" in fields or "source_post_variant_id" in fields:
        # The user is stating how the lead found them; that is self-reported, not recorded.
        if lead.attribution_kind != "recorded":
            lead.attribution_kind = "self_reported"
        if "attribution_channel" in fields:
            lead.attribution_channel = fields["attribution_channel"]
        if "source_post_variant_id" in fields:
            lead.source_post_variant_id = fields["source_post_variant_id"]
            if fields["source_post_variant_id"] and not lead.attribution_channel:
                lead.attribution_channel = "post"
        if not lead.attribution_channel and not lead.source_post_variant_id:
            lead.attribution_kind = "unknown"
    audit(db, user, ws.id, "lead.update", "lead", lead.id, {"fields": sorted(fields)})
    db.commit()
    return lead


def move_stage(
    db: Session,
    user: User,
    ws: Workspace,
    lead: Lead,
    stage: str,
    note: str = "",
    lost_reason: str = "",
    value_amount: float | None = None,
    now: datetime | None = None,
) -> Lead:
    if stage not in STAGES:
        raise LeadError("Unknown stage.")
    if stage == lead.stage:
        raise LeadError("The lead is already in that stage.")
    if stage == "lost" and not lost_reason.strip():
        raise LeadError("Say why the lead was lost so you can learn from it.")
    if value_amount is not None and value_amount < 0:
        raise LeadError("A value cannot be negative.")
    now = now or now_utc()
    old = lead.stage
    lead.stage = stage
    if stage in ("won", "lost"):
        lead.closed_at = now
        lead.next_follow_up_at = None
    else:
        lead.closed_at = None
    lead.lost_reason = lost_reason.strip() if stage == "lost" else ""
    if value_amount is not None:
        lead.value_amount = value_amount
    _event(db, lead, user, "stage", note or lost_reason, old, stage)
    audit(db, user, ws.id, "lead.stage", "lead", lead.id, {"from": old, "to": stage})
    db.commit()
    return lead


def add_note(db: Session, user: User, ws: Workspace, lead: Lead, note: str) -> Lead:
    if not note.strip():
        raise LeadError("The note is empty.")
    _event(db, lead, user, "note", note.strip())
    lead.updated_at = now_utc()
    audit(db, user, ws.id, "lead.note", "lead", lead.id)
    db.commit()
    return lead


# ================================================================== reporting
def follow_ups_due(db: Session, ws: Workspace, now: datetime | None = None) -> list[Lead]:
    now = now or now_utc()
    return list(
        db.scalars(
            select(Lead)
            .where(
                Lead.workspace_id == ws.id,
                Lead.stage.in_(OPEN_STAGES),
                Lead.next_follow_up_at.is_not(None),
                Lead.next_follow_up_at <= now,
            )
            .order_by(Lead.next_follow_up_at)
        )
    )


def _has_activity(db: Session, ws: Workspace) -> bool:
    """Business KPIs are only meaningful once the user is tracking something."""
    leads = db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == ws.id))
    items = db.scalar(
        select(func.count()).select_from(InboxItem).where(InboxItem.workspace_id == ws.id)
    )
    return bool(leads or items)


def business_kpis(
    db: Session, ws: Workspace, days: int = 30, now: datetime | None = None
) -> list[dict]:
    """The four north-star numbers, each with formula and coverage. Unavailable (None) with a
    reason until the user has an inbox or any lead, so absence of tracking is never a zero."""
    now = now or now_utc()
    start = now - timedelta(days=days)
    reason_idle = "Nothing recorded yet. Sync the inbox or add a lead to start tracking."
    active = _has_activity(db, ws)

    created = db.scalars(
        select(Lead).where(Lead.workspace_id == ws.id, Lead.created_at >= start)
    ).all()
    won = db.scalars(
        select(Lead).where(
            Lead.workspace_id == ws.id,
            Lead.stage == "won",
            Lead.closed_at >= start,
            Lead.closed_at <= now,
        )
    ).all()
    qualified = [lead for lead in created if lead.stage in QUALIFIED_STAGES]
    rule_enquiries = (
        db.scalar(
            select(func.count())
            .select_from(InboxItem)
            .where(
                InboxItem.workspace_id == ws.id,
                InboxItem.created_at >= start,
                InboxItem.intent == "lead_signal",
                InboxItem.status != "ignored",
                InboxItem.lead_id.is_(None),  # already turned into a lead: counted as a lead
            )
        )
        or 0
    )

    def kpi(name, label, value, formula, reason=None, coverage=None, unit="count", extra=None):
        return {
            "name": name,
            "label": label,
            "value": value,
            "unit": unit,
            "formula": formula,
            "reason": None if value is not None else reason,
            "coverage": coverage,
            **(extra or {}),
        }

    out = [
        kpi(
            "new_enquiries",
            "New enquiries",
            len(created) if active else None,
            "Leads you created (from the inbox or by hand) in the period. "
            "Messages the rules flagged as possible enquiries are shown separately.",
            reason_idle,
            f"{rule_enquiries} more message(s) look like enquiries but are not leads yet"
            if active and rule_enquiries
            else None,
        ),
        kpi(
            "qualified_leads",
            "Qualified leads",
            len(qualified) if active else None,
            "Leads created in the period that are now Qualified, Proposal or Won.",
            reason_idle,
            f"{len(qualified)} of {len(created)} new leads" if created else None,
        ),
        kpi(
            "clients_acquired",
            "Clients acquired",
            len(won) if active else None,
            "Leads moved to Won in the period.",
            reason_idle,
        ),
    ]
    # Revenue: only won leads that have a recorded source, and only values you entered.
    attributed = [lead for lead in won if lead.attribution_kind != "unknown"]
    valued = [lead for lead in attributed if lead.value_amount is not None]
    currencies = {lead.currency for lead in valued}
    rev_reason = None
    rev_value: float | None = None
    rev_unit = "currency"
    if not active or not won:
        rev_reason = "No won leads yet." if active else reason_idle
    elif not attributed:
        rev_reason = "Won leads have no recorded source, so none can be attributed."
    elif not valued:
        rev_reason = "Won leads have no value entered. Add the deal value to each one."
    elif len(currencies) > 1:
        rev_reason = "Won leads use different currencies. They are not converted or added."
    else:
        rev_value = round(sum(lead.value_amount for lead in valued), 2)  # type: ignore[misc]
        rev_unit = next(iter(currencies))
    cov = None
    if won:
        cov = f"{len(valued)} of {len(won)} won leads count (source and value both recorded)"
    out.append(
        kpi(
            "revenue_attributed",
            "Revenue attributed",
            rev_value,
            "Sum of the value you entered on won leads that have a recorded or self-reported "
            "source. Nothing is estimated or converted.",
            rev_reason,
            cov,
            rev_unit,
        )
    )
    return out


def funnel(db: Session, ws: Workspace, days: int = 90, now: datetime | None = None) -> dict:
    now = now or now_utc()
    start = now - timedelta(days=days)
    leads = db.scalars(
        select(Lead).where(Lead.workspace_id == ws.id, Lead.created_at >= start)
    ).all()
    counts = {s: 0 for s in STAGES}
    for lead in leads:
        counts[lead.stage] += 1
    total = len(leads)

    def rate(n: int, d: int, what: str) -> dict:
        if d == 0:
            return {"value": None, "reason": f"No {what} yet.", "n": n, "of": d}
        return {"value": round(n / d, 4), "reason": None, "n": n, "of": d}

    won = counts["won"]
    closed = won + counts["lost"]
    qualified = sum(counts[s] for s in QUALIFIED_STAGES)
    return {
        "days": days,
        "counts": counts,
        "total": total,
        "rates": {
            "lead_to_qualified": rate(qualified, total, "leads"),
            "lead_to_client": rate(won, total, "leads"),
            "win_rate_of_closed": rate(won, closed, "closed leads"),
        },
    }


def attribution_report(
    db: Session, ws: Workspace, days: int = 180, now: datetime | None = None
) -> dict:
    now = now or now_utc()
    start = now - timedelta(days=days)
    leads = db.scalars(
        select(Lead).where(Lead.workspace_id == ws.id, Lead.created_at >= start)
    ).all()
    by_platform: dict[str, dict] = defaultdict(
        lambda: {"leads": 0, "won": 0, "value": 0.0, "valued": 0}
    )
    by_channel: dict[str, dict] = defaultdict(lambda: {"leads": 0, "won": 0})
    by_post: dict[str, dict] = {}
    by_pillar: dict[str, dict] = defaultdict(lambda: {"leads": 0, "won": 0})
    unknown = 0
    for lead in leads:
        if lead.attribution_kind == "unknown":
            unknown += 1
            continue
        p = by_platform[lead.platform or "other"]
        p["leads"] += 1
        c = by_channel[lead.attribution_channel or "other"]
        c["leads"] += 1
        if lead.stage == "won":
            p["won"] += 1
            c["won"] += 1
            if lead.value_amount is not None:
                p["value"] += lead.value_amount
                p["valued"] += 1
        if lead.source_post_variant_id:
            row = by_post.setdefault(
                lead.source_post_variant_id,
                {"variant_id": lead.source_post_variant_id, "leads": 0, "won": 0},
            )
            row["leads"] += 1
            row["won"] += 1 if lead.stage == "won" else 0
    if by_post:
        meta = db.execute(
            select(PostVariant.id, PostVariant.platform, ContentItem.title, ContentItem.pillar)
            .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
            .where(PostVariant.id.in_(list(by_post)))
        ).all()
        for vid, platform, title, pillar in meta:
            by_post[vid].update({"platform": platform, "title": title, "pillar": pillar})
            if pillar:
                q = by_pillar[pillar]
                q["leads"] += by_post[vid]["leads"]
                q["won"] += by_post[vid]["won"]
    return {
        "days": days,
        "total_leads": len(leads),
        "unknown_source": unknown,
        "platforms": [
            {
                "platform": k,
                "leads": v["leads"],
                "won": v["won"],
                "won_value": round(v["value"], 2) if v["valued"] else None,
                "won_with_value": v["valued"],
            }
            for k, v in sorted(by_platform.items(), key=lambda kv: -kv[1]["leads"])
        ],
        "channels": [
            {"channel": k, **v}
            for k, v in sorted(by_channel.items(), key=lambda kv: -kv[1]["leads"])
        ],
        "posts": sorted(by_post.values(), key=lambda r: (-r["leads"], r["variant_id"]))[:10],
        "pillars": [
            {"pillar": k, **v} for k, v in sorted(by_pillar.items(), key=lambda kv: -kv[1]["leads"])
        ],
        "caveat": ATTRIBUTION_CAVEAT,
        "note": "Only leads with a recorded or self-reported source appear above. "
        f"{unknown} lead(s) have an unknown source."
        if leads
        else "No leads in this period.",
    }
