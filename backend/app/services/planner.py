"""Content Planner: read one Page, understand it, plan its posts, hand each post to Studio.

Everything is per connected account. Reading the platform is read-only and optional: the owner
can paste posts instead. The model proposes topics; the server assigns dates, checks for
duplicates and runs the same deterministic claim and promo checks the drafts get."""

import re
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import planner as ai
from app.ai.base import AIProvider, AIUnavailable
from app.ai.generation import GenerationError
from app.core.crypto import CryptoNotConfigured
from app.integrations.base import AccountInfo, AdapterError
from app.integrations.registry import get_adapter
from app.models import (
    BrandProfile,
    ContentPlan,
    PageAnalysis,
    PageSnapshot,
    PlanItem,
    PostVariant,
    SocialAccount,
    User,
    Workspace,
)
from app.services import analytics
from app.services import studio as studio_svc
from app.services.inbox import _token
from app.services.workspaces import audit

MAX_ITEMS = 28
MIN_POSTS_TO_ANALYSE = 3
SIMILAR_AT = 0.55
DEFAULT_TIMES = ("09:00", "12:30", "17:30")
PATTERNS = {
    1: (2,),
    2: (1, 3),
    3: (0, 2, 4),
    4: (0, 1, 3, 4),
    5: (0, 1, 2, 3, 4),
    6: (0, 1, 2, 3, 4, 5),
    7: tuple(range(7)),
}


class PlannerError(Exception):
    def __init__(self, message: str, status: int = 409) -> None:
        super().__init__(message)
        self.status = status


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def _tz(ws: Workspace):
    try:
        return ZoneInfo(ws.timezone or "UTC")
    except Exception:
        return UTC


def account_of(db: Session, ws: Workspace, account_id: str) -> SocialAccount:
    a = db.scalar(
        select(SocialAccount).where(
            SocialAccount.id == account_id, SocialAccount.workspace_id == ws.id
        )
    )
    if a is None or a.status not in ("connected", "fallback"):
        raise PlannerError("Choose a connected account.", 404)
    return a


# ------------------------------------------------------------------ similarity
def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9']+", text.lower()) if len(w) > 3}


def similarity(a: str, b: str) -> float:
    x, y = _words(a), _words(b)
    return len(x & y) / len(x | y) if x and y else 0.0


def closest(text: str, existing: list[str]) -> tuple[float, str]:
    best, hit = 0.0, ""
    for e in existing:
        s = similarity(text, e)
        if s > best:
            best, hit = s, e
    return best, hit


# ------------------------------------------------------------------ reading the Page
def snapshot_of(db: Session, ws: Workspace, acct: SocialAccount) -> PageSnapshot:
    s = db.scalar(select(PageSnapshot).where(PageSnapshot.social_account_id == acct.id))
    if s is None:
        s = PageSnapshot(workspace_id=ws.id, social_account_id=acct.id, posts=[], manual_posts=[])
        db.add(s)
        db.flush()
    return s


def read_page(db: Session, user: User, ws: Workspace, acct: SocialAccount) -> PageSnapshot:
    """Read the Page's About text and recent posts from the platform. Read-only."""
    snap = snapshot_of(db, ws, acct)
    adapter = get_adapter(acct.platform)
    reader = getattr(adapter, "fetch_page_content", None)
    snap.fetched_at = now_utc()
    if acct.mode != "api" or reader is None:
        snap.unavailable_reason = "unsupported"
        snap.detail = (
            "BrandPilot cannot read this account's existing posts. Paste a few of them instead."
            if reader is None
            else "This account is in manual mode. Paste a few posts instead."
        )
        db.commit()
        return snap
    try:
        token = _token(db, acct)
    except CryptoNotConfigured as exc:
        raise PlannerError(str(exc)) from exc
    if token is None:
        raise PlannerError("No stored credentials for this account. Reconnect it.")
    info = AccountInfo(acct.external_id, acct.handle, acct.display_name, acct.capabilities)
    try:
        res = reader(info, token)
    except AdapterError as exc:
        db.rollback()
        if exc.status_code == 401:
            acct.status, acct.status_detail = (
                "expired",
                "The token expired. Reconnect this account.",
            )
            db.commit()
            raise PlannerError("The connection expired. Reconnect this account.") from exc
        snap = snapshot_of(db, ws, acct)
        snap.unavailable_reason, snap.detail = "error", f"The platform refused the request: {exc}"
        snap.fetched_at = now_utc()
        db.commit()
        return snap
    snap.about, snap.description, snap.category = res.about, res.description, res.category
    snap.unavailable_reason, snap.detail = res.unavailable, res.detail
    if not res.unavailable:
        snap.posts = res.posts
        if not res.posts:
            snap.detail = (
                "Facebook returned no posts with text. Photo-only posts and shares are skipped "
                "because there is nothing to learn from; paste a few captions or describe the Page."
            )
    audit(
        db, user, ws.id, "planner.read_page", "social_account", acct.id, {"posts": len(res.posts)}
    )
    db.commit()
    return snap


def add_manual_posts(
    db: Session, user: User, ws: Workspace, acct: SocialAccount, text: str
) -> PageSnapshot:
    """Posts pasted by the owner, separated by a blank line or a line of dashes."""
    parts = [p.strip() for p in re.split(r"\n\s*\n|\n-{3,}\n", text) if len(p.strip()) >= 20]
    if not parts:
        raise PlannerError(
            "Paste at least one post (20 characters or more). Separate posts with a blank line.",
            422,
        )
    snap = snapshot_of(db, ws, acct)
    snap.manual_posts = [{"message": p[:2000]} for p in parts[:40]]
    audit(
        db,
        user,
        ws.id,
        "planner.manual_posts",
        "social_account",
        acct.id,
        {"posts": len(snap.manual_posts)},
    )
    db.commit()
    return snap


def _own_posts(db: Session, ws: Workspace, acct: SocialAccount) -> list[PostVariant]:
    return list(
        db.scalars(
            select(PostVariant)
            .where(
                PostVariant.workspace_id == ws.id,
                PostVariant.platform == acct.platform,
                (PostVariant.social_account_id == acct.id)
                | PostVariant.social_account_id.is_(None),
            )
            .order_by(PostVariant.created_at.desc())
            .limit(60)
        )
    )


def material(
    db: Session, ws: Workspace, acct: SocialAccount
) -> tuple[ai.PageMaterial, list[str], dict]:
    """What we know about this Page, the texts to avoid repeating, and a sample summary."""
    snap = snapshot_of(db, ws, acct)
    api = sorted(snap.posts or [], key=lambda p: p.get("created_time", ""), reverse=True)
    api_texts = [p["message"] for p in api if p.get("message")]
    manual = [p["message"] for p in (snap.manual_posts or []) if p.get("message")]
    own = _own_posts(db, ws, acct)
    own_published = [v.body for v in own if v.status == "published"]
    voice: list[str] = []
    for t in api_texts + manual + own_published:
        if t and similarity(t, " ".join(voice[-1:])) < 0.95 and t not in voice:
            voice.append(t)
    avoid = list(voice) + [v.body for v in own if v.status != "published"]
    m = ai.PageMaterial(
        name=acct.display_name or acct.handle,
        platform=acct.platform,
        category=snap.category,
        about=snap.about,
        description=snap.description,
        owner_audience=acct.audience,
        owner_focus=acct.focus,
        owner_pillars=list(acct.pillars or []),
        posts=voice[:25],
    )
    sample = {
        "platform_posts": len(api_texts),
        "pasted_posts": len(manual),
        "brandpilot_posts": len(own_published),
        "posts_used": len(m.posts),
        "has_about": bool(snap.about or snap.description),
        "has_owner_profile": bool(acct.audience or acct.focus or acct.pillars),
        "read_at": snap.fetched_at.isoformat() if snap.fetched_at else None,
    }
    return m, avoid, sample


# ------------------------------------------------------------------ analysis
def latest_analysis(db: Session, acct: SocialAccount) -> PageAnalysis | None:
    return db.scalar(
        select(PageAnalysis)
        .where(PageAnalysis.social_account_id == acct.id)
        .order_by(PageAnalysis.created_at.desc())
        .limit(1)
    )


def _usage(db, user, ws, feature, provider, res, version):
    studio_svc.record_usage(db, user, ws, feature, provider, res, version)


def _read_note(db: Session, acct: SocialAccount) -> str:
    snap = db.scalar(select(PageSnapshot).where(PageSnapshot.social_account_id == acct.id))
    return (snap.detail or "").strip() if snap and snap.unavailable_reason else ""


def analyse(
    db: Session, user: User, ws: Workspace, provider: AIProvider, acct: SocialAccount
) -> PageAnalysis:
    # A connected Page that was never read is read first, so the owner does not have to know to.
    read_failed = ""
    if acct.mode == "api":
        snap = db.scalar(select(PageSnapshot).where(PageSnapshot.social_account_id == acct.id))
        if snap is None or snap.fetched_at is None:
            try:
                read_page(db, user, ws, acct)
            except PlannerError as exc:  # pasted posts or a profile can still be enough
                read_failed = str(exc)
    m, _, sample = material(db, ws, acct)
    if len(m.posts) < MIN_POSTS_TO_ANALYSE and not (
        m.about or m.description or acct.focus or acct.audience
    ):
        raise PlannerError(
            "There is not enough to analyse yet"
            + (f" ({read_failed or _read_note(db, acct)})" if read_failed or _read_note(db, acct) else "")
            + ". Read the Page, paste a few of its posts, or describe the Page in its profile."
        )
    system, prompt = ai.build_analysis_prompts(db, ws.id, m)
    try:
        res = provider.generate(system, prompt, max_tokens=2200)
    except AIUnavailable:
        _usage(db, user, ws, "planner.analyse", provider, None, ai.ANALYSIS_VERSION)
        raise
    _usage(db, user, ws, "planner.analyse", provider, res, ai.ANALYSIS_VERSION)
    result = ai.parse_analysis(res.text)
    n = len(m.posts)
    if n < 8:  # a thin sample can never earn high confidence
        cap = "low" if n < MIN_POSTS_TO_ANALYSE else "medium"
        if ai.CONFIDENCE.index(result["confidence"]) > ai.CONFIDENCE.index(cap):
            result["confidence"] = cap
        result["caveats"] = [f"Based on only {n} post{'s' if n != 1 else ''}."] + result["caveats"]
    row = PageAnalysis(
        workspace_id=ws.id, social_account_id=acct.id, result=result, sample=sample, model=res.model
    )
    db.add(row)
    audit(db, user, ws.id, "planner.analyse", "social_account", acct.id, {"posts_used": n})
    db.commit()
    return row


def apply_to_profile(
    db: Session, user: User, ws: Workspace, acct: SocialAccount, a: PageAnalysis
) -> SocialAccount:
    r = a.result
    if r.get("audience"):
        acct.audience = r["audience"]
    if r.get("suggested_pillars"):
        acct.pillars = list(r["suggested_pillars"])
    about = " ".join(x for x in (r.get("niche"), r.get("purpose")) if x)
    if about:
        acct.focus = about
    audit(db, user, ws.id, "planner.apply_profile", "social_account", acct.id)
    db.commit()
    return acct


# ------------------------------------------------------------------ plan
def make_slots(
    ws: Workspace, start: date, weeks: int, per_week: int, hint_hour: int | None, now: datetime
):
    """Server-assigned dates and times. Returns [(utc datetime, label, note)]."""
    tz = _tz(ws)
    days = PATTERNS[max(1, min(7, per_week))]
    out = []
    n = 0
    for offset in range(weeks * 7):
        d = start + timedelta(days=offset)
        if d.weekday() not in days:
            continue
        if hint_hour is not None:
            hh, mm, note = (
                hint_hour,
                0,
                "Inside your strongest 3-hour window so far (an association, not proof)",
            )
        else:
            t = DEFAULT_TIMES[n % len(DEFAULT_TIMES)]
            hh, mm, note = int(t[:2]), int(t[3:]), "Default time, not based on your data yet"
        local = datetime(d.year, d.month, d.day, hh, mm, tzinfo=tz)
        n += 1
        if local.astimezone(UTC) <= now + timedelta(minutes=15):
            continue
        out.append((local.astimezone(UTC), local.strftime("%a %d %b, %H:%M"), note))
    return out[:MAX_ITEMS]


def active_plan(db: Session, acct: SocialAccount) -> ContentPlan | None:
    return db.scalar(
        select(ContentPlan)
        .where(ContentPlan.social_account_id == acct.id, ContentPlan.status == "active")
        .order_by(ContentPlan.created_at.desc())
        .limit(1)
    )


def _flags(db: Session, ws: Workspace, acct: SocialAccount, text: str) -> list[str]:
    ev = studio_svc.evaluate(db, ws.id, body=text, cta="", claims=[], platform=acct.platform)
    return list(ev.get("flags", []))


def _measured(db: Session, ws: Workspace, acct: SocialAccount) -> list[str]:
    rows = analytics.post_rows(db, ws, 90, acct.platform, "engagement_rate_impressions")
    return [
        f"{r['title']} (engagement rate {r['derived']['engagement_rate_impressions']:.2f}%)"
        for r in rows
        if r["rank"] is not None and r["derived"]["engagement_rate_impressions"] is not None
    ][:3]


def generate_plan(
    db: Session,
    user: User,
    ws: Workspace,
    provider: AIProvider,
    acct: SocialAccount,
    *,
    period: str,
    start: date,
    per_week: int,
    focus: str,
) -> ContentPlan:
    analysis = latest_analysis(db, acct)
    if analysis is None:
        raise PlannerError("Analyse this Page first so the plan can fit it.")
    now = now_utc()
    bt = analytics.best_times(db, ws)
    hint = None
    if bt.get("sufficient") and bt.get("hours"):
        try:
            hint = int(bt["hours"][0]["label"][:2])
        except (ValueError, KeyError, IndexError):
            hint = None
    weeks = 1 if period == "week" else 4
    slots = make_slots(ws, start, weeks, per_week, hint, now)
    if not slots:
        raise PlannerError("That start date leaves no future slots. Pick a later start.", 422)
    m, avoid, _ = material(db, ws, acct)
    prof = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws.id))
    pillars = (
        list(acct.pillars or [])
        or list(analysis.result.get("suggested_pillars") or [])
        or list(prof.pillars if prof else [])
    )
    sl = [ai.Slot(i, s[1]) for i, s in enumerate(slots)]
    system, prompt = ai.build_plan_prompts(
        db,
        ws.id,
        page=m.name,
        platform=acct.platform,
        analysis=analysis.result,
        slots=sl,
        avoid=avoid[:40],
        focus=focus,
        pillars=pillars,
        measured=_measured(db, ws, acct),
    )
    try:
        res = provider.generate(system, prompt, max_tokens=4500)
    except AIUnavailable:
        _usage(db, user, ws, "planner.plan", provider, None, ai.PLAN_VERSION)
        raise
    _usage(db, user, ws, "planner.plan", provider, res, ai.PLAN_VERSION)
    raw = ai.parse_plan(res.text, set(range(len(slots))))

    for old in db.scalars(
        select(ContentPlan).where(
            ContentPlan.social_account_id == acct.id, ContentPlan.status == "active"
        )
    ):
        old.status = "archived"
    plan = ContentPlan(
        workspace_id=ws.id,
        social_account_id=acct.id,
        analysis_id=analysis.id,
        period=period,
        start_date=start.isoformat(),
        posts_per_week=per_week,
        focus=focus,
        model=res.model,
    )
    db.add(plan)
    db.flush()
    seen = list(avoid)
    for r in raw:
        when, _label, note = slots[r.slot]
        text = f"{r.title}. {r.caption or r.brief}"
        score, hit = closest(text, seen)
        db.add(
            PlanItem(
                plan_id=plan.id,
                workspace_id=ws.id,
                social_account_id=acct.id,
                position=r.slot,
                scheduled_for=when,
                time_note=note,
                pillar=r.pillar,
                format=r.format,
                title=r.title,
                brief=r.brief,
                caption=r.caption,
                description=r.description,
                rationale=r.rationale,
                flags=_flags(db, ws, acct, r.caption or r.brief),
                similar_to=hit[:200] if score >= SIMILAR_AT else "",
            )
        )
        seen.append(text)
    audit(
        db,
        user,
        ws.id,
        "planner.plan",
        "content_plan",
        plan.id,
        {"items": len(raw), "period": period},
    )
    db.commit()
    db.refresh(plan)
    return plan


def item_of(db: Session, ws: Workspace, item_id: str) -> PlanItem:
    it = db.scalar(select(PlanItem).where(PlanItem.id == item_id, PlanItem.workspace_id == ws.id))
    if it is None:
        raise PlannerError("Plan item not found.", 404)
    return it


def edit_item(db: Session, user: User, ws: Workspace, it: PlanItem, fields: dict) -> PlanItem:
    if it.status == "drafted":
        raise PlannerError("This idea already became a draft. Edit the draft in Studio.")
    for k in ("title", "brief", "caption", "description", "pillar"):
        if fields.get(k) is not None:
            setattr(it, k, str(fields[k]).strip())
    if fields.get("format") in ai.FORMATS:
        it.format = fields["format"]
    if fields.get("scheduled_for") is not None:
        when = _aware(fields["scheduled_for"])
        if when <= now_utc():
            raise PlannerError("Pick a time in the future.", 422)
        it.scheduled_for = when
        it.time_note = "Set by you"
    if not it.title:
        raise PlannerError("A title is required.", 422)
    acct = db_account(db, it)
    it.flags = _flags(db, ws, acct, it.caption or it.brief)
    if it.status == "approved":
        it.status = "suggested"  # a changed idea must be approved again
    audit(db, user, ws.id, "planner.edit_item", "plan_item", it.id)
    db.commit()
    return it


def db_account(db: Session, it: PlanItem) -> SocialAccount:
    return db.get(SocialAccount, it.social_account_id)


def regenerate_item(
    db: Session, user: User, ws: Workspace, provider: AIProvider, it: PlanItem, instruction: str
) -> PlanItem:
    if it.status == "drafted":
        raise PlannerError("This idea already became a draft.")
    acct = db_account(db, it)
    analysis = (
        db.get(PageAnalysis, it.plan.analysis_id)
        if it.plan.analysis_id
        else latest_analysis(db, acct)
    )
    if analysis is None:
        raise PlannerError("Analyse this Page first.")
    m, avoid, _ = material(db, ws, acct)
    others = [f"{x.title}. {x.caption or x.brief}" for x in it.plan.items if x.id != it.id]
    local = it.scheduled_for.astimezone(_tz(ws)).strftime("%a %d %b, %H:%M")
    system, prompt = ai.build_plan_prompts(
        db,
        ws.id,
        page=m.name,
        platform=acct.platform,
        analysis=analysis.result,
        slots=[ai.Slot(0, local)],
        avoid=(avoid + others + [f"{it.title}. {it.brief}"])[:50],
        focus=it.plan.focus,
        pillars=list(acct.pillars or analysis.result.get("suggested_pillars") or []),
        measured=_measured(db, ws, acct),
        only_slot=ai.Slot(0, local),
        instruction=instruction,
    )
    try:
        res = provider.generate(system, prompt, max_tokens=1500)
    except AIUnavailable:
        _usage(db, user, ws, "planner.regenerate", provider, None, ai.PLAN_VERSION)
        raise
    _usage(db, user, ws, "planner.regenerate", provider, res, ai.PLAN_VERSION)
    r = ai.parse_plan(res.text, {0})[0]
    it.pillar, it.format, it.title, it.brief = r.pillar, r.format, r.title, r.brief
    it.caption, it.description, it.rationale = r.caption, r.description, r.rationale
    score, hit = closest(f"{r.title}. {r.caption or r.brief}", avoid + others)
    it.similar_to = hit[:200] if score >= SIMILAR_AT else ""
    it.flags = _flags(db, ws, acct, r.caption or r.brief)
    it.status = "suggested"
    audit(db, user, ws.id, "planner.regenerate_item", "plan_item", it.id)
    db.commit()
    return it


def set_status(db: Session, user: User, ws: Workspace, it: PlanItem, status: str) -> PlanItem:
    if it.status == "drafted":
        raise PlannerError("This idea already became a draft.")
    if status not in ("suggested", "approved", "skipped"):
        raise PlannerError("Unknown status.", 422)
    it.status = status
    audit(db, user, ws.id, f"planner.{status}", "plan_item", it.id)
    db.commit()
    return it


def create_draft(
    db: Session, user: User, ws: Workspace, provider: AIProvider, it: PlanItem
) -> PlanItem:
    """Turn an approved idea into a real draft through the normal generator, so it gets the
    platform rules, the Page's profile and the full claim check against verified facts."""
    if it.status == "drafted":
        raise PlannerError("A draft already exists for this idea.")
    if it.status != "approved":
        raise PlannerError("Approve the idea first. Approving only means it is worth drafting.")
    acct = db_account(db, it)
    if acct.status not in ("connected", "fallback"):
        raise PlannerError("This account is not connected.")
    prof = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws.id))
    analysis = latest_analysis(db, acct)
    tone = (analysis.result.get("style", {}).get("tone") if analysis else "") or ""
    brief = f"{it.title}\n\nAngle: {it.brief}" + (
        f"\nOpening idea: {it.caption}" if it.caption else ""
    )
    instruction = f"Post format: {it.format.replace('_', ' ')}." + (
        f" Match the Page's voice: {tone}." if tone else ""
    )
    item, missing = studio_svc.generate_content(
        db,
        user,
        ws,
        provider,
        mode="generate",
        brief=brief,
        pillar=it.pillar,
        audience=acct.audience or (prof.audience if prof else ""),
        platforms=[acct.platform],
        instruction=instruction,
        accounts={acct.platform: acct},
    )
    if missing:
        raise GenerationError("The AI did not return a draft. Try again.")
    it.content_item_id = item.id
    it.status = "drafted"
    audit(db, user, ws.id, "planner.draft", "plan_item", it.id)
    db.commit()
    return it


def delete_plan(db: Session, user: User, ws: Workspace, plan: ContentPlan) -> None:
    if any(i.status == "drafted" for i in plan.items):
        plan.status = "archived"  # drafts exist; keep the link, just hide the plan
    else:
        db.delete(plan)
    audit(db, user, ws.id, "planner.delete_plan", "content_plan", plan.id)
    db.commit()
