"""Shared response builders for variants and content items."""

from sqlalchemy.orm import Session

from app.models import ContentItem, PostVariant
from app.schemas.studio import ContentItemOut, VariantOut
from app.services import publishing


def media_summary(db: Session, v: PostVariant) -> list[dict]:
    return [
        {
            "id": a.id,
            "name": a.original_name,
            "mime": a.mime_type,
            "width": a.width,
            "height": a.height,
            "alt": a.alt_text,
        }
        for a in publishing.assets_of(db, v)
    ]


def variant_out(db: Session, v: PostVariant) -> VariantOut:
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
        problems=publishing.problems_for(db, v),
        ai_metadata=v.ai_metadata,
        scheduled_for=v.scheduled_for,
        updated_at=v.updated_at,
        media=media_summary(db, v),
        social_account_id=v.social_account_id,
        platform_post_id=v.platform_post_id,
        published_at=v.published_at,
        next_attempt_at=v.next_attempt_at,
        last_error=v.last_error,
        attempt_count=v.attempt_count,
    )


def item_out(db: Session, i: ContentItem, missing: list[str] | None = None) -> ContentItemOut:
    return ContentItemOut(
        id=i.id,
        title=i.title,
        pillar=i.pillar,
        target_audience=i.target_audience,
        brief=i.brief,
        mode=i.mode,
        importance=i.importance,
        created_at=i.created_at,
        variants=[variant_out(db, v) for v in i.variants],
        missing_platforms=missing or [],
    )
