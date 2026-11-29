"""Generate a picture for one post version from its image prompt and attach it."""

import io

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import images as image_ai
from app.ai.base import AIUnavailable
from app.models import AIUsage, MediaAsset, PostVariant, User, VariantMedia, Workspace
from app.services import media as media_svc
from app.services.workspaces import audit

FEATURE = "studio.image"


class ImageError(Exception):
    pass


def generate_and_attach(
    db: Session,
    user: User,
    ws: Workspace,
    v: PostVariant,
    *,
    provider: str,
    model: str,
    prompt: str,
    aspect: str,
) -> MediaAsset:
    if v.status in ("publishing", "published"):
        raise ImageError("This post is publishing or published and cannot be changed.")
    try:
        res = image_ai.generate(provider, model, prompt, aspect)
    except AIUnavailable:
        db.add(
            AIUsage(
                workspace_id=ws.id,
                user_id=user.id,
                feature=FEATURE,
                provider=provider,
                model=model,
                prompt_version="",
                ok=False,
            )
        )
        db.commit()
        raise
    try:
        asset = media_svc.save_upload(
            db,
            user,
            ws,
            io.BytesIO(res.data),
            f"generated-{v.platform}.png",
            "generated",
            alt_text=prompt[:300],
            tags=["ai-generated", provider],
        )
    except media_svc.MediaError as exc:
        raise ImageError(f"The model returned a file that is not a usable image: {exc}") from exc
    db.add(
        AIUsage(
            workspace_id=ws.id,
            user_id=user.id,
            feature=FEATURE,
            provider=provider,
            model=model,
            prompt_version="",
            ok=True,
        )
    )
    last = db.scalars(
        select(VariantMedia.position).where(VariantMedia.post_variant_id == v.id)
    ).all()
    db.add(
        VariantMedia(
            post_variant_id=v.id, media_id=asset.id, position=(max(last) + 1) if last else 0
        )
    )
    if v.status in ("approved", "scheduled"):
        from app.services import publishing as pub

        pub.reset_to_review(v)
    audit(
        db,
        user,
        ws.id,
        "content.image_generate",
        "post_variant",
        v.id,
        {"provider": provider, "model": model},
    )
    db.commit()
    return asset
