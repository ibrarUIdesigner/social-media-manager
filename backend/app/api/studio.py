from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai import get_ai_provider
from app.ai import images as image_ai
from app.ai import router as rt
from app.ai.base import AIAuthError, AIRateLimited, AIUnavailable
from app.ai.generation import GenerationError
from app.ai.ideas import PROMPT_VERSION as IDEAS_VERSION
from app.ai.ideas import build_prompts as idea_prompts
from app.ai.ideas import parse as parse_ideas
from app.ai.platforms import RULES
from app.api.deps import csrf_protect, current_user, current_workspace
from app.api.serializers import item_out, variant_out
from app.core.config import get_settings
from app.core.db import get_db
from app.models import (
    AIUsage,
    ContentItem,
    PostVariant,
    PublishAttempt,
    SocialAccount,
    User,
    Workspace,
)
from app.schemas.studio import (
    ContentItemOut,
    GenerateIn,
    ImagePromptIn,
    RegenerateIn,
    UsageFeatureOut,
    UsageOut,
    VariantOut,
    VariantPatch,
)
from app.services import images as images_svc
from app.services import studio
from app.services.studio import record_usage
from app.services.workspaces import audit

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_protect)], tags=["studio"])


@router.get("/studio/platform-rules")
def platform_rules(_: User = Depends(current_user)) -> dict:
    return RULES


class IdeasIn(BaseModel):
    count: int = Field(default=5, ge=3, le=8)
    platforms: list[str] = Field(default_factory=list)
    focus: str = Field(default="", max_length=300)
    account_id: str | None = Field(default=None, max_length=36)


@router.post("/studio/ideas")
def ideas(
    body: IdeasIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Topic suggestions only. Nothing is saved; the user turns one into drafts."""
    if any(p not in RULES for p in body.platforms):
        raise HTTPException(422, "Unknown platform")
    page = ""
    if body.account_id:
        acct = db.scalar(
            select(SocialAccount).where(
                SocialAccount.id == body.account_id, SocialAccount.workspace_id == ws.id
            )
        )
        if acct is None:
            raise HTTPException(422, "Unknown account")
        page = studio.account_brief(acct)
    system, prompt, basis = idea_prompts(db, ws, body.count, body.platforms, body.focus, page)
    provider = get_ai_provider("ideas")
    try:
        res = provider.generate(system, prompt, max_tokens=1500)
    except AIUnavailable as exc:
        record_usage(db, user, ws, "post_ideas", provider, None, IDEAS_VERSION)
        raise HTTPException(503, str(exc)) from exc
    record_usage(db, user, ws, "post_ideas", provider, res, IDEAS_VERSION)
    try:
        found = parse_ideas(res.text, body.count)
    except GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"ideas": [i.__dict__ for i in found], "based_on": basis}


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
    accounts: dict[str, SocialAccount] = {}
    for p, aid in body.accounts.items():
        a = db.scalar(
            select(SocialAccount).where(
                SocialAccount.id == aid,
                SocialAccount.workspace_id == ws.id,
                SocialAccount.platform == p,
                SocialAccount.status.in_(("connected", "fallback")),
            )
        )
        if p not in platforms or a is None:
            raise HTTPException(422, "Choose a connected account for that platform.")
        accounts[p] = a
    try:
        provider = get_ai_provider("adapt" if body.mode == "repurpose" else "content")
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
            accounts=accounts,
        )
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except studio.GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return item_out(db, item, missing)


@router.get("/content", response_model=list[ContentItemOut])
def list_content(
    status: str | None = Query(default=None),
    platform: str | None = Query(default=None),
    pillar: str | None = Query(default=None),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    q = select(ContentItem).where(
        ContentItem.workspace_id == ws.id, ContentItem.archived.is_(False)
    )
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
    return [item_out(db, i) for i in items]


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
    return item_out(db, _item(db, ws, item_id))


@router.delete("/content/{item_id}", status_code=204)
def delete_content(
    item_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    i = _item(db, ws, item_id)
    if any(v.status in ("scheduled", "publishing") for v in i.variants):
        raise HTTPException(409, "Cancel scheduled posts first.")
    has_history = any(v.status == "published" for v in i.variants) or db.scalar(
        select(func.count())
        .select_from(PublishAttempt)
        .where(PublishAttempt.post_variant_id.in_([v.id for v in i.variants]))
    )
    if has_history:
        # Publishing history is kept: hide from Drafts instead of deleting.
        i.archived = True
        audit(db, user, ws.id, "content.archive", "content_item", i.id)
        db.commit()
        return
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
    try:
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
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return variant_out(db, v)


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
        v = studio.regenerate_variant(db, user, ws, get_ai_provider("short"), v, body.instruction)
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except studio.GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return variant_out(db, v)


@router.post("/variants/{variant_id}/image-prompt", response_model=VariantOut)
def image_prompt(
    variant_id: str,
    body: ImagePromptIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """Write only the image prompt for this version. Works on any draft, never edits the post."""
    v = _variant(db, ws, variant_id)
    try:
        v = studio.generate_image_prompt(
            db,
            user,
            ws,
            get_ai_provider("short"),
            v,
            body.instruction,
            body=body.body,
            cta=body.cta,
            hashtags=body.hashtags,
            include_text=body.include_text,
        )
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except studio.GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return variant_out(db, v)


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


class ImageModelOut(BaseModel):
    provider: str
    model_id: str
    label: str


class ImageModelsOut(BaseModel):
    models: list[ImageModelOut]
    unsupported: list[str]
    note: str


class GenerateImageIn(BaseModel):
    provider: str
    model_id: str = Field(min_length=1, max_length=160)
    prompt: str | None = Field(default=None, max_length=2500)
    aspect: str = Field(default="1:1", pattern="^(1:1|4:5|16:9|9:16)$")


@router.get("/image-models", response_model=ImageModelsOut)
def image_models(_: User = Depends(current_user)):
    """Image models behind keys that are configured. Listed from documentation, not a live check."""
    out = [
        ImageModelOut(provider=p, model_id=m, label=label)
        for p in image_ai.SUPPORTED
        if rt.configured(p)
        for m, label in image_ai.SUGGESTED[p]
    ]
    return ImageModelsOut(
        models=out,
        unsupported=[p for p in ("edenai", "mistral", "groq") if rt.configured(p)],
        note="Not tested live: availability, quota and credit depend on your provider account.",
    )


@router.post("/variants/{variant_id}/generate-image", response_model=VariantOut)
def generate_image(
    variant_id: str,
    body: GenerateImageIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """Render the post image prompt with the chosen model and attach it to this version."""
    v = _variant(db, ws, variant_id)
    prompt = (body.prompt or "").strip() or str(
        (v.ai_metadata or {}).get("image_prompt", "")
    ).strip()
    if len(prompt) < 20:
        raise HTTPException(422, "Write an image prompt first, then generate the image from it.")
    try:
        images_svc.generate_and_attach(
            db,
            user,
            ws,
            v,
            provider=body.provider,
            model=body.model_id,
            prompt=prompt,
            aspect=body.aspect,
        )
    except images_svc.ImageError as exc:
        raise HTTPException(409, str(exc)) from exc
    except AIAuthError as exc:
        raise HTTPException(402, f"{exc}") from exc
    except AIRateLimited as exc:
        raise HTTPException(429, str(exc)) from exc
    except AIUnavailable as exc:
        raise HTTPException(502, str(exc)) from exc
    return variant_out(db, v)
