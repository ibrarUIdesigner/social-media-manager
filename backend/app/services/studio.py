"""Content Studio domain logic: generation, claim check, importance classification, drafts."""

import re
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import image_prompt as image_prompt_ai
from app.ai.base import AIProvider, AIResult, AIUnavailable
from app.ai.generation import PROMPT_VERSION, GenerationError, build_prompts, parse
from app.core.config import get_settings
from app.models import (
    AIModel,
    AIUsage,
    BrandProfile,
    ContentItem,
    PostVariant,
    SocialAccount,
    User,
    VerifiedFact,
    Workspace,
)
from app.services.workspaces import audit

PROMO_RE = re.compile(
    r"\b(pricing|prices?|rates?|discount|offer|hire (me|us)|book a (call|demo|consult\w*)|"
    r"limited spots|case study|testimonial|announc(e|es|ing|ement)|now available|"
    r"we'?re hiring|we are hiring|launch(ing|ed)? (my|our))\b|\$\s?\d",
    re.I,
)
SENSITIVE_RE = re.compile(
    r"\b(guarantee[sd]?|legal(ly)?|lawsuit|illegal|medical|financial advice|investment advice|"
    r"politic\w*|religio\w*|election)\b",
    re.I,
)
# Figures that read like results about the brand (years, clients, percentages, money).
NUMERIC_CLAIM_RE = re.compile(
    r"\b\d+(\.\d+)?\s?(%|x\b|\+?\s?(years?|clients?|projects?|customers|companies|users))|\$\s?\d",
    re.I,
)
RANK = {"routine": 0, "important": 1, "sensitive": 2}


def tokens_cost(
    inp: int | None, out: int | None, price_in: float | None = None, price_out: float | None = None
) -> float | None:
    """Cost from the model's own prices when the owner entered them, else the global prices.
    Unknown prices mean no cost is shown, never a guess."""
    s = get_settings()
    if price_in is None or price_out is None:
        price_in, price_out = s.ai_price_input_per_mtok, s.ai_price_output_per_mtok
        if not (price_in or price_out):
            return None
    if inp is None or out is None:
        return None
    return inp / 1e6 * price_in + out / 1e6 * price_out


def record_usage(
    db: Session,
    user: User,
    ws: Workspace,
    feature: str,
    provider: AIProvider,
    res: AIResult | None,
    prompt_version: str = "",
) -> None:
    used = (res.provider if res else None) or getattr(provider, "name", "unknown")
    price = db.scalar(
        select(AIModel).where(
            AIModel.provider == used, AIModel.model_id == (res.model if res else "")
        )
    )
    trail = res.attempts if res else (getattr(provider, "last_attempts", None) or [])
    db.add(
        AIUsage(
            workspace_id=ws.id,
            user_id=user.id,
            feature=feature,
            provider=used,
            model=res.model if res else "",
            prompt_version=prompt_version,
            fallback_from=", ".join(f"{a['provider']}:{a['kind']}" for a in trail)[:300],
            input_tokens=res.input_tokens if res else None,
            output_tokens=res.output_tokens if res else None,
            cost_usd=(
                tokens_cost(
                    res.input_tokens,
                    res.output_tokens,
                    price.price_in_per_mtok if price else None,
                    price.price_out_per_mtok if price else None,
                )
                if res
                else None
            ),
            ok=res is not None,
        )
    )
    db.commit()


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9']{3,}", text.lower()))


def evaluate(
    db: Session,
    ws_id: str,
    *,
    body: str,
    cta: str,
    claims: list[dict],
    exclude_variant_id: str | None = None,
    platform: str = "",
) -> dict:
    """Claim check + classification. Returns fields to store on the variant.

    `claims` are stored-form dicts: {text, fact_id}. A claim is verified only if its fact_id
    is an active verified fact of this workspace."""
    active = {
        f.id: f.statement
        for f in db.scalars(
            select(VerifiedFact).where(
                VerifiedFact.workspace_id == ws_id, VerifiedFact.is_active.is_(True)
            )
        )
    }
    resolved = []
    flags: list[str] = []
    for c in claims:
        fid = c.get("fact_id")
        ok = bool(fid and fid in active)
        resolved.append(
            {
                "text": c["text"],
                "fact_id": fid if ok else None,
                "fact_statement": active.get(fid) if ok else None,
                "verified": ok,
            }
        )
        if not ok:
            flags.append(f"Unverified claim: “{c['text']}”")

    text = f"{body}\n{cta}"
    profile = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws_id))
    banned = [b for b in (profile.banned_topics if profile else []) if b.strip()]
    for b in banned:
        if re.search(rf"\b{re.escape(b)}\b", text, re.I):
            flags.append(f"Mentions banned topic: {b}")
    if SENSITIVE_RE.search(text):
        flags.append("Contains sensitive wording (legal, guarantee, political or similar)")
    all_verified = bool(resolved) and all(c["verified"] for c in resolved)
    if NUMERIC_CLAIM_RE.search(body) and not all_verified:
        flags.append("Contains figures that are not backed by a verified fact")

    sensitive = bool(flags)
    important = bool(resolved) or bool(PROMO_RE.search(text))
    importance = "sensitive" if sensitive else "important" if important else "routine"

    if platform:  # duplicate protection against earlier drafts on the same platform
        mine = _words(body)
        if mine:
            q = select(PostVariant).where(
                PostVariant.workspace_id == ws_id, PostVariant.platform == platform
            )
            for other in db.scalars(q.order_by(PostVariant.created_at.desc()).limit(200)):
                if other.id == exclude_variant_id:
                    continue
                theirs = _words(other.body)
                if theirs and len(mine & theirs) / len(mine | theirs) >= 0.8:
                    flags.append("Very similar to an earlier draft (duplicate protection)")
                    break

    return {
        "claims": resolved,
        "claims_verified": not any(not c["verified"] for c in resolved)
        and not (NUMERIC_CLAIM_RE.search(body) and not all_verified),
        "flags": flags,
        "importance": importance,
        "requires_approval": importance != "routine",
        "status": "needs_review" if importance == "sensitive" else "draft",
    }


def _stored_claims(raw: list[dict], refs: dict[str, VerifiedFact]) -> list[dict]:
    out = []
    for c in raw:
        f = refs.get(c.get("fact") or "")
        out.append({"text": c["text"], "fact_id": f.id if f else None})
    return out


def _meta(res: AIResult, mode: str, instruction: str, image_prompt: str = "") -> dict:
    return {
        "image_prompt": image_prompt,
        "provider": res.provider or get_settings().ai_provider,
        "model": res.model,
        "prompt_version": PROMPT_VERSION,
        "input_tokens": res.input_tokens,
        "output_tokens": res.output_tokens,
        "generated_at": datetime.now(UTC).isoformat(),
        "mode": mode,
        "instruction": instruction,
    }


def _call(
    db: Session,
    user: User,
    ws: Workspace,
    provider: AIProvider,
    feature: str,
    system: str,
    prompt: str,
) -> AIResult:
    try:
        res = provider.generate(system, prompt, max_tokens=3000)
    except AIUnavailable:
        record_usage(db, user, ws, feature, provider, None, PROMPT_VERSION)
        raise
    record_usage(db, user, ws, feature, provider, res, PROMPT_VERSION)
    return res


def account_label(a: SocialAccount) -> str:
    name = a.display_name or a.handle
    return f"{name} ({a.handle})" if a.handle and a.handle != name else name


def account_brief(a: SocialAccount) -> str:
    """Name plus whatever the owner wrote about the page. Only their own words, nothing guessed."""
    parts = [account_label(a)]
    if a.audience.strip():
        parts.append(f"audience: {a.audience.strip()}")
    if a.pillars:
        parts.append("topics: " + ", ".join(a.pillars))
    if a.focus.strip():
        parts.append(f"about this page: {a.focus.strip()}")
    return "; ".join(parts)


def generate_content(
    db: Session,
    user: User,
    ws: Workspace,
    provider: AIProvider,
    *,
    mode: str,
    brief: str,
    pillar: str,
    audience: str,
    platforms: list[str],
    instruction: str = "",
    accounts: dict[str, SocialAccount] | None = None,
) -> tuple[ContentItem, list[str]]:
    accounts = accounts or {}
    system, prompt, refs = build_prompts(
        db,
        ws.id,
        mode=mode,
        brief=brief,
        pillar=pillar,
        audience=audience,
        platforms=platforms,
        instruction=instruction,
        pages={p: account_brief(a) for p, a in accounts.items()},
    )
    res = _call(db, user, ws, provider, f"studio.{mode}", system, prompt)
    gen = parse(res.text, platforms)  # GenerationError propagates; nothing is saved

    item = ContentItem(
        workspace_id=ws.id,
        title=gen.title,
        pillar=pillar,
        target_audience=audience,
        brief=brief,
        mode=mode,
        created_by="ai",
    )
    db.add(item)
    db.flush()
    top = "routine"
    for p in platforms:
        rv = gen.variants.get(p)
        if rv is None:
            continue
        ev = evaluate(
            db, ws.id, body=rv.text, cta=rv.cta, claims=_stored_claims(rv.claims, refs), platform=p
        )
        v = PostVariant(
            content_item_id=item.id,
            workspace_id=ws.id,
            platform=p,
            body=rv.text,
            hashtags=rv.hashtags,
            cta=rv.cta,
            media_suggestion=rv.media_suggestion,
            social_account_id=accounts[p].id if p in accounts else None,
            ai_metadata=_meta(res, mode, instruction, rv.image_prompt),
            **ev,
        )
        db.add(v)
        db.flush()  # so the next variant's duplicate check sees this one
        if RANK[ev["importance"]] > RANK[top]:
            top = ev["importance"]
    item.importance = top
    audit(
        db,
        user,
        ws.id,
        "content.generate",
        "content_item",
        item.id,
        {"mode": mode, "platforms": platforms},
    )
    db.commit()
    db.refresh(item)
    return item, gen.missing


def _page_for(db: Session, v: PostVariant) -> dict[str, str]:
    a = db.get(SocialAccount, v.social_account_id) if v.social_account_id else None
    return {v.platform: account_brief(a)} if a else {}


def regenerate_variant(
    db: Session,
    user: User,
    ws: Workspace,
    provider: AIProvider,
    v: PostVariant,
    instruction: str,
) -> PostVariant:
    item = db.get(ContentItem, v.content_item_id)
    system, prompt, refs = build_prompts(
        db,
        ws.id,
        mode=item.mode,
        brief=item.brief,
        pillar=item.pillar,
        audience=item.target_audience,
        platforms=[v.platform],
        instruction=instruction,
        pages=_page_for(db, v),
    )
    res = _call(db, user, ws, provider, "studio.regenerate", system, prompt)
    gen = parse(res.text, [v.platform])
    rv = gen.variants[v.platform]
    ev = evaluate(
        db,
        ws.id,
        body=rv.text,
        cta=rv.cta,
        claims=_stored_claims(rv.claims, refs),
        exclude_variant_id=v.id,
        platform=v.platform,
    )
    v.body, v.hashtags, v.cta, v.media_suggestion = (
        rv.text,
        rv.hashtags,
        rv.cta,
        rv.media_suggestion,
    )
    v.ai_metadata = _meta(res, item.mode, instruction, rv.image_prompt)
    v.auto_queue = False  # new text must be opted in to auto-publish again
    for k, val in ev.items():
        setattr(v, k, val)
    refresh_item_importance(db, item)
    audit(db, user, ws.id, "content.regenerate", "post_variant", v.id)
    db.commit()
    return v


def visual_identity(db: Session, ws_id: str, v: PostVariant) -> image_prompt_ai.Identity:
    """Brand look for image briefs. The Page's own colours and notes override the brand's."""
    profile = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws_id))
    page = db.get(SocialAccount, v.social_account_id) if v.social_account_id else None
    ident = image_prompt_ai.Identity()
    if profile:
        ident.brand_name = profile.display_name
        ident.headline = profile.headline
        ident.tone = profile.tone
        ident.audience = profile.audience or ""
        ident.colors = list(profile.brand_colors or [])
        ident.colors_from = "brand" if ident.colors else ""
        ident.visual_style = (profile.visual_style or "").strip()
    if page:
        ident.page_name = account_label(page)
        ident.page_about = (page.focus or "").strip()
        if page.audience.strip():
            ident.audience = page.audience.strip()
        if page.brand_colors:
            ident.colors, ident.colors_from = list(page.brand_colors), "page"
        if page.visual_style.strip():
            ident.visual_style = (
                f"{ident.visual_style} Page-specific: {page.visual_style.strip()}"
                if ident.visual_style
                else page.visual_style.strip()
            )
    return ident


def generate_image_prompt(
    db: Session,
    user: User,
    ws: Workspace,
    provider: AIProvider,
    v: PostVariant,
    instruction: str,
    *,
    body: str | None = None,
    cta: str | None = None,
    hashtags: list[str] | None = None,
    include_text: bool = True,
) -> PostVariant:
    """Write (or rewrite) only the image prompt; text, review state and schedule are untouched.

    The editor's current, possibly unsaved, text can be passed so the prompt matches what the
    owner sees. It is used for this call only and never saved.
    """
    item = db.get(ContentItem, v.content_item_id)
    system, prompt = image_prompt_ai.build_prompts(
        db,
        ws.id,
        platform=v.platform,
        body=body if body and body.strip() else v.body,
        media_hint=v.media_suggestion,
        instruction=instruction,
        title=item.title,
        topic=item.brief,
        pillar=item.pillar,
        audience=item.target_audience,
        cta=v.cta if cta is None else cta,
        hashtags=v.hashtags if hashtags is None else hashtags,
        include_text=include_text,
        identity=visual_identity(db, ws.id, v),
    )
    try:
        res = provider.generate(system, prompt, max_tokens=900)
    except AIUnavailable:
        record_usage(
            db, user, ws, "studio.image_prompt", provider, None, image_prompt_ai.PROMPT_VERSION
        )
        raise
    record_usage(db, user, ws, "studio.image_prompt", provider, res, image_prompt_ai.PROMPT_VERSION)
    text = image_prompt_ai.parse(res.text)
    v.ai_metadata = {**(v.ai_metadata or {}), "image_prompt": text}
    audit(db, user, ws.id, "content.image_prompt", "post_variant", v.id)
    db.commit()
    return v


def refresh_item_importance(db: Session, item: ContentItem) -> None:
    db.flush()
    vs = db.scalars(select(PostVariant).where(PostVariant.content_item_id == item.id)).all()
    item.importance = max((x.importance for x in vs), key=lambda i: RANK[i], default="routine")


def edit_variant(
    db: Session,
    user: User,
    ws: Workspace,
    v: PostVariant,
    *,
    body: str,
    hashtags: list[str],
    cta: str,
    media_suggestion: str,
) -> PostVariant:
    if v.status in ("publishing", "published"):
        raise ValueError("This post is publishing or already published and cannot be edited.")
    if v.status == "scheduled" or v.scheduled_for:
        # Changed content must be re-approved and re-scheduled.
        v.scheduled_for = None
        v.next_attempt_at = None
    v.body, v.hashtags, v.cta, v.media_suggestion = body, hashtags, cta, media_suggestion
    v.auto_queue = False  # changed text must be opted in to auto-publish again
    stored = [{"text": c["text"], "fact_id": c.get("fact_id")} for c in v.claims]
    ev = evaluate(
        db, ws.id, body=body, cta=cta, claims=stored, exclude_variant_id=v.id, platform=v.platform
    )
    for k, val in ev.items():
        setattr(v, k, val)  # any edit re-opens review; editing never auto-approves
    refresh_item_importance(db, db.get(ContentItem, v.content_item_id))
    audit(db, user, ws.id, "content.edit", "post_variant", v.id)
    db.commit()
    return v


__all__ = [
    "GenerationError",
    "evaluate",
    "generate_content",
    "regenerate_variant",
    "generate_image_prompt",
    "edit_variant",
    "record_usage",
]
