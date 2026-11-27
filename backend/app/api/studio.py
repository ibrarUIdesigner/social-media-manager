from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai import get_ai_provider
from app.ai.base import AIUnavailable
from app.ai.platforms import RULES, validate
from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.config import get_settings
from app.core.db import get_db
from app.models import AIUsage, ContentItem, PostVariant, User, Workspace
from app.schemas.studio import (
    ContentItemOut,
    GenerateIn,
    RegenerateIn,
    UsageFeatureOut,
    UsageOut,
    VariantOut,
    VariantPatch,
)
from app.services import studio
from app.services.workspaces import audit

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_protect)], tags=["studio"])


def variant_out(v: PostVariant) -> VariantOut:
    return VariantOut(
        id=v.id,
        platform=v.platform,
        body=v.body,
        hashtags=v.hashtags,
        cta=v.cta,
        media_suggestion=v.media_suggestion,
        status=v.status,
        importance=v.importance,
        requires_approval=v.requires_approval,
        claims=v.claims,
        claims_verified=v.claims_verified,
        flags=v.flags,
        # Media attachment arrives with the media library; until then none is attached.
        problems=validate(v.platform, v.body, v.hashtags, media_attached=False),
        ai_metadata=v.ai_metadata,
        scheduled_for=v.scheduled_for,
        updated_at=v.updated_at,
    )


def item_out(i: ContentItem, missing: list[str] | None = None) -> ContentItemOut:
    return ContentItemOut(
        id=i.id,
        title=i.title,
        pillar=i.pillar,
        target_audience=i.target_audience,
        brief=i.brief,
        mode=i.mode,
        importance=i.importance,
        created_at=i.created_at,
        variants=[variant_out(v) for v in i.variants],
        missing_platforms=missing or [],
    )


@router.get("/studio/platform-rules")
def platform_rules(_: User = Depends(current_user)) -> dict:
    return RULES


@router.post("/studio/generate", response_model=ContentItemOut, status_code=201)
def generate(
    body: GenerateIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    platforms = list(dict.fromkeys(body.platforms))
    if any(p not in RULES for p in platforms):
        raise HTTPException(422, "Unknown platform")
    try:
        provider = get_ai_provider()
        item, missing = studio.generate_content(
            db,
            user,
            ws,
            provider,
            mode=body.mode,
            brief=body.brief,
            pillar=body.pillar,
            audience=body.audience,
            platforms=platforms,
            instruction=body.instruction,
        )
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except studio.GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return item_out(item, missing)


@router.get("/content", response_model=list[ContentItemOut])
def list_content(
    status: str | None = Query(default=None),
    platform: str | None = Query(default=None),
    pillar: str | None = Query(default=None),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    q = select(ContentItem).where(ContentItem.workspace_id == ws.id)
    if pillar:
        q = q.where(ContentItem.pillar == pillar)
    if status or platform:
        sub = select(PostVariant.content_item_id).where(PostVariant.workspace_id == ws.id)
        if status:
            sub = sub.where(PostVariant.status == status)
        if platform:
            sub = sub.where(PostVariant.platform == platform)
        q = q.where(ContentItem.id.in_(sub))
    items = db.scalars(q.order_by(ContentItem.created_at.desc()).limit(100)).all()
    return [item_out(i) for i in items]


def _item(db: Session, ws: Workspace, item_id: str) -> ContentItem:
    i = db.scalar(
        select(ContentItem).where(ContentItem.id == item_id, ContentItem.workspace_id == ws.id)
    )
    if not i:
        raise HTTPException(404, "Content not found")
    return i


def _variant(db: Session, ws: Workspace, vid: str) -> PostVariant:
    v = db.scalar(
        select(PostVariant).where(PostVariant.id == vid, PostVariant.workspace_id == ws.id)
    )
    if not v:
        raise HTTPException(404, "Draft not found")
    return v


@router.get("/content/{item_id}", response_model=ContentItemOut)
def get_content(
    item_id: str, ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
):
    return item_out(_item(db, ws, item_id))


@router.delete("/content/{item_id}", status_code=204)
def delete_content(
    item_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    i = _item(db, ws, item_id)
    if any(v.status in ("scheduled", "publishing", "published") for v in i.variants):
        raise HTTPException(409, "Cancel scheduled posts first; published posts are kept.")
    audit(db, user, ws.id, "content.delete", "content_item", i.id)
    db.delete(i)
    db.commit()


@router.patch("/variants/{variant_id}", response_model=VariantOut)
def patch_variant(
    variant_id: str,
    body: VariantPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _variant(db, ws, variant_id)
    tags = list(dict.fromkeys(t.lstrip("#").strip() for t in body.hashtags if t.strip("# ")))
    v = studio.edit_variant(
        db,
        user,
        ws,
        v,
        body=body.body,
        hashtags=tags,
        cta=body.cta,
        media_suggestion=body.media_suggestion,
    )
    return variant_out(v)


@router.post("/variants/{variant_id}/regenerate", response_model=VariantOut)
def regenerate(
    variant_id: str,
    body: RegenerateIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _variant(db, ws, variant_id)
    if v.status in ("scheduled", "publishing", "published"):
        raise HTTPException(409, "This draft is scheduled or published and cannot be regenerated.")
    try:
        v = studio.regenerate_variant(db, user, ws, get_ai_provider(), v, body.instruction)
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except studio.GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return variant_out(v)


@router.get("/ai/usage", response_model=UsageOut)
def usage(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    rows = db.execute(
        select(
            AIUsage.feature,
            func.count(),
            func.coalesce(func.sum(AIUsage.input_tokens), 0),
            func.coalesce(func.sum(AIUsage.output_tokens), 0),
            func.sum(AIUsage.cost_usd),
        )
        .where(AIUsage.workspace_id == ws.id)
        .group_by(AIUsage.feature)
    ).all()
    failed = db.scalar(
        select(func.count()).where(AIUsage.workspace_id == ws.id, AIUsage.ok.is_(False))
    )
    priced = [r[4] for r in rows if r[4] is not None]
    s = get_settings()
    configured = bool(s.ai_price_input_per_mtok or s.ai_price_output_per_mtok)
    note = (
        "Estimated from the AI_PRICE_* values you configured."
        if configured
        else "Unavailable: set AI_PRICE_INPUT_PER_MTOK and AI_PRICE_OUTPUT_PER_MTOK."
    )
    return UsageOut(
        calls=sum(r[1] for r in rows),
        failed_calls=failed or 0,
        input_tokens=int(sum(r[2] for r in rows)),
        output_tokens=int(sum(r[3] for r in rows)),
        cost_usd=sum(priced) if configured and priced else None,
        cost_note=note,
        by_feature=[
            UsageFeatureOut(
                feature=r[0], calls=r[1], input_tokens=int(r[2]), output_tokens=int(r[3])
            )
            for r in rows
        ],
    )
