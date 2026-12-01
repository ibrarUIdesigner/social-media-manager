from datetime import datetime

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
)
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import csrf_protect, current_user, current_workspace
from app.api.serializers import variant_out
from app.core.config import get_settings
from app.core.db import get_db
from app.models import (
    AutomationSetting,
    ContentItem,
    MediaAsset,
    PostVariant,
    PublishAttempt,
    SocialAccount,
    User,
    VariantMedia,
    Workspace,
)
from app.schemas.publishing import (
    ApproveIn,
    AttachIn,
    AttemptOut,
    AutomationOut,
    AutomationPatch,
    AutomationRow,
    CalendarEntry,
    ManualIn,
    MediaOut,
    MediaPatch,
    RejectIn,
    RetryIn,
    ScheduleIn,
)
from app.schemas.studio import VariantOut
from app.services import media as media_svc
from app.services import publishing as pub
from app.services.workspaces import audit
from app.workers.scheduler import run_publish

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_protect)], tags=["publishing"])
public_router = APIRouter(prefix="/api", tags=["media"])


# ------------------------------------------------------------------ media library
def media_out(db: Session, a: MediaAsset) -> MediaOut:
    used = db.scalar(select(func.count()).where(VariantMedia.media_id == a.id)) or 0
    return MediaOut(
        id=a.id,
        category=a.category,
        original_name=a.original_name,
        mime_type=a.mime_type,
        size_bytes=a.size_bytes,
        width=a.width,
        height=a.height,
        duration_seconds=a.duration_seconds,
        alt_text=a.alt_text,
        tags=a.tags,
        created_at=a.created_at,
        in_use=used,
    )


def _asset(db: Session, ws: Workspace, aid: str) -> MediaAsset:
    a = db.scalar(select(MediaAsset).where(MediaAsset.id == aid, MediaAsset.workspace_id == ws.id))
    if not a:
        raise HTTPException(404, "File not found")
    return a


def _tags(raw: str) -> list[str]:
    return list(dict.fromkeys(t.strip() for t in raw.split(",") if t.strip()))[:30]


@router.post("/media", response_model=MediaOut, status_code=201)
def upload_media(
    file: UploadFile = File(...),
    category: str = Form("uploaded"),
    alt_text: str = Form(""),
    tags: str = Form(""),
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        a = media_svc.save_upload(
            db,
            user,
            ws,
            file.file,
            file.filename or "upload",
            category,
            alt_text[:1000],
            _tags(tags),
        )
    except media_svc.MediaError as exc:
        raise HTTPException(422, str(exc)) from exc
    return media_out(db, a)


@router.get("/media", response_model=list[MediaOut])
def list_media(
    category: str | None = Query(default=None),
    kind: str | None = Query(default=None, pattern="^(image|video)$"),
    q: str | None = Query(default=None, max_length=100),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    stmt = select(MediaAsset).where(MediaAsset.workspace_id == ws.id)
    if category:
        stmt = stmt.where(MediaAsset.category == category)
    if kind:
        stmt = stmt.where(MediaAsset.mime_type.like(f"{kind}/%"))
    rows = db.scalars(stmt.order_by(MediaAsset.created_at.desc()).limit(300)).all()
    if q:
        needle = q.lower()
        rows = [
            a
            for a in rows
            if needle in f"{a.original_name} {a.alt_text} {' '.join(a.tags)}".lower()
        ]
    return [media_out(db, a) for a in rows]


@router.patch("/media/{media_id}", response_model=MediaOut)
def patch_media(
    media_id: str,
    body: MediaPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    a = _asset(db, ws, media_id)
    if body.category is not None:
        if body.category not in media_svc.CATEGORIES:
            raise HTTPException(422, "Unknown category")
        a.category = body.category
    if body.alt_text is not None:
        a.alt_text = body.alt_text
    if body.tags is not None:
        a.tags = list(dict.fromkeys(t.strip() for t in body.tags if t.strip()))
    audit(db, user, ws.id, "media.update", "media_asset", a.id)
    db.commit()
    return media_out(db, a)


@router.delete("/media/{media_id}", status_code=204)
def delete_media(
    media_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        media_svc.delete_asset(db, user, ws, _asset(db, ws, media_id))
    except media_svc.MediaError as exc:
        raise HTTPException(409, str(exc)) from exc


@router.get("/media/{media_id}/file")
def media_file(media_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Auth by session cookie (img/video tags cannot send custom headers). The asset must
    belong to a workspace owned by the caller."""
    a = db.scalar(
        select(MediaAsset)
        .join(Workspace, Workspace.id == MediaAsset.workspace_id)
        .where(MediaAsset.id == media_id, Workspace.owner_id == user.id)
    )
    if not a:
        raise HTTPException(404, "File not found")
    return FileResponse(
        media_svc.path_of(a),
        media_type=a.mime_type,
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"},
    )


@public_router.get("/public-media/{token}")
def public_media(token: str, db: Session = Depends(get_db)):
    """Unguessable-token URL used only so Instagram can fetch an image it will publish.
    Disabled unless PUBLIC_MEDIA_BASE_URL is configured."""
    if not get_settings().public_media_base_url:
        raise HTTPException(404, "Not found")
    a = db.scalar(select(MediaAsset).where(MediaAsset.public_token == token))
    if not a or not a.mime_type.startswith("image/"):
        raise HTTPException(404, "Not found")
    return FileResponse(
        media_svc.path_of(a), media_type=a.mime_type, headers={"X-Content-Type-Options": "nosniff"}
    )


# ------------------------------------------------------------------ variant workflow
def _variant(db: Session, ws: Workspace, vid: str) -> PostVariant:
    v = db.scalar(
        select(PostVariant).where(PostVariant.id == vid, PostVariant.workspace_id == ws.id)
    )
    if not v:
        raise HTTPException(404, "Draft not found")
    return v


def _wf(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except pub.WorkflowError as exc:
        raise HTTPException(409, str(exc)) from exc


@router.put("/variants/{variant_id}/media", response_model=VariantOut)
def attach_media(
    variant_id: str,
    body: AttachIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _variant(db, ws, variant_id)
    if v.status in ("publishing", "published"):
        raise HTTPException(409, "This post is publishing or published and cannot be changed.")
    ids = list(dict.fromkeys(body.media_ids))
    found = db.scalars(
        select(MediaAsset.id).where(MediaAsset.workspace_id == ws.id, MediaAsset.id.in_(ids))
    ).all()
    if len(found) != len(ids):
        raise HTTPException(404, "One or more files were not found in this workspace")
    for link in db.scalars(select(VariantMedia).where(VariantMedia.post_variant_id == v.id)):
        db.delete(link)
    db.flush()
    for pos, mid in enumerate(ids):
        db.add(VariantMedia(post_variant_id=v.id, media_id=mid, position=pos))
    if v.status in ("approved", "scheduled"):
        pub.reset_to_review(v)  # changed content must be re-approved
    audit(db, user, ws.id, "post.media_change", "post_variant", v.id, {"count": len(ids)})
    db.commit()
    return variant_out(db, v)


@router.post("/variants/{variant_id}/approve", response_model=VariantOut)
def approve(
    variant_id: str,
    body: ApproveIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _wf(
        pub.approve,
        db,
        user,
        ws,
        _variant(db, ws, variant_id),
        body.comment,
        body.acknowledge_flags,
    )
    return variant_out(db, v)


@router.post("/variants/{variant_id}/reject", response_model=VariantOut)
def reject(
    variant_id: str,
    body: RejectIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return variant_out(
        db, _wf(pub.reject, db, user, ws, _variant(db, ws, variant_id), body.comment)
    )


@router.post("/variants/{variant_id}/schedule", response_model=VariantOut)
def schedule(
    variant_id: str,
    body: ScheduleIn,
    background: BackgroundTasks,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _wf(
        pub.schedule,
        db,
        user,
        ws,
        _variant(db, ws, variant_id),
        body.account_id,
        body.scheduled_for,
    )
    if body.scheduled_for is None:  # publish now: do not wait for the next scheduler tick
        background.add_task(run_publish, v.id)
    return variant_out(db, v)


@router.post("/variants/{variant_id}/cancel", response_model=VariantOut)
def cancel(
    variant_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return variant_out(db, _wf(pub.cancel, db, user, ws, _variant(db, ws, variant_id)))


@router.post("/variants/{variant_id}/reopen", response_model=VariantOut)
def reopen(
    variant_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return variant_out(db, _wf(pub.reopen, db, user, ws, _variant(db, ws, variant_id)))


@router.post("/variants/{variant_id}/retry", response_model=VariantOut)
def retry(
    variant_id: str,
    body: RetryIn,
    background: BackgroundTasks,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _wf(pub.retry, db, user, ws, _variant(db, ws, variant_id), body.confirm_not_posted)
    background.add_task(run_publish, v.id)
    return variant_out(db, v)


@router.post("/variants/{variant_id}/mark-published", response_model=VariantOut)
def mark_published(
    variant_id: str,
    body: ManualIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    v = _wf(pub.mark_published_manually, db, user, ws, _variant(db, ws, variant_id), body.note)
    return variant_out(db, v)


# ------------------------------------------------------------------ queues, calendar, history
class ReviewEntry(BaseModel):
    item_id: str
    title: str
    pillar: str
    account_handle: str | None = None
    variant: VariantOut


def _entries(db: Session, ws: Workspace, statuses: tuple[str, ...]) -> list[ReviewEntry]:
    rows = db.execute(
        select(PostVariant, ContentItem)
        .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
        .where(PostVariant.workspace_id == ws.id, PostVariant.status.in_(statuses))
        .order_by(PostVariant.updated_at.desc())
        .limit(200)
    ).all()
    handles = {
        a.id: a.handle
        for a in db.scalars(select(SocialAccount).where(SocialAccount.workspace_id == ws.id))
    }
    return [
        ReviewEntry(
            item_id=i.id,
            title=i.title,
            pillar=i.pillar,
            account_handle=handles.get(v.social_account_id or ""),
            variant=variant_out(db, v),
        )
        for v, i in rows
    ]


@router.get("/review-queue", response_model=list[ReviewEntry])
def review_queue(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    """Everything waiting for a decision or a schedule."""
    return _entries(db, ws, ("draft", "needs_review", "approved"))


@router.get("/publishing/queue", response_model=list[ReviewEntry])
def publishing_queue(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    return _entries(db, ws, ("scheduled", "publishing", "failed"))


@router.get("/calendar", response_model=list[CalendarEntry])
def calendar(
    start: datetime,
    end: datetime,
    platform: str | None = Query(default=None),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    when = func.coalesce(PostVariant.published_at, PostVariant.scheduled_for)
    stmt = (
        select(PostVariant, ContentItem)
        .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
        .where(PostVariant.workspace_id == ws.id, when >= start, when < end)
        .order_by(when)
        .limit(500)
    )
    if platform:
        stmt = stmt.where(PostVariant.platform == platform)
    handles = {
        a.id: a.handle
        for a in db.scalars(select(SocialAccount).where(SocialAccount.workspace_id == ws.id))
    }
    return [
        CalendarEntry(
            variant_id=v.id,
            item_id=i.id,
            title=i.title,
            platform=v.platform,
            status=v.status,
            importance=v.importance,
            when=v.published_at or v.scheduled_for,
            account_handle=handles.get(v.social_account_id or ""),
            account_id=v.social_account_id,
            last_error=v.last_error,
        )
        for v, i in db.execute(stmt).all()
    ]


@router.get("/publishing/history", response_model=list[AttemptOut])
def history(
    outcome: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    stmt = (
        select(PublishAttempt, PostVariant, ContentItem)
        .join(PostVariant, PostVariant.id == PublishAttempt.post_variant_id)
        .join(ContentItem, ContentItem.id == PostVariant.content_item_id)
        .where(PublishAttempt.workspace_id == ws.id)
        .order_by(PublishAttempt.started_at.desc(), PublishAttempt.attempt_no.desc())
        .limit(limit)
    )
    if outcome:
        stmt = stmt.where(PublishAttempt.outcome == outcome)
    return [
        AttemptOut(
            id=a.id,
            variant_id=v.id,
            title=i.title,
            platform=v.platform,
            attempt_no=a.attempt_no,
            started_at=a.started_at,
            finished_at=a.finished_at,
            outcome=a.outcome,
            http_status=a.http_status,
            error_code=a.error_code,
            error_message=a.error_message,
            response_excerpt=a.response_excerpt,
        )
        for a, v, i in db.execute(stmt).all()
    ]


# ------------------------------------------------------------------ automation controls
def _row(s: AutomationSetting) -> AutomationRow:
    return AutomationRow(
        platform=s.platform,
        is_paused=s.is_paused,
        paused_reason=s.paused_reason,
        daily_post_limit=s.daily_post_limit,
        quiet_start=s.quiet_start,
        quiet_end=s.quiet_end,
        max_retries=s.max_retries,
    )


def _automation(db: Session, ws: Workspace) -> AutomationOut:
    out = AutomationOut(
        workspace=_row(pub.get_setting(db, ws.id, None)),
        platforms=[
            _row(pub.get_setting(db, ws.id, p)) for p in ("linkedin", "x", "facebook", "instagram")
        ],
        scheduler_enabled=get_settings().scheduler_enabled,
        external_cron=get_settings().external_cron,
    )
    db.commit()
    return out


@router.get("/automation", response_model=AutomationOut)
def get_automation(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    return _automation(db, ws)


def _patch(db: Session, user: User, ws: Workspace, platform: str | None, body: AutomationPatch):
    s = pub.get_setting(db, ws.id, platform)
    if body.is_paused is not None:
        s.is_paused = body.is_paused
        s.paused_reason = (body.paused_reason or "Paused by you.") if body.is_paused else ""
    if body.clear_daily_limit:
        s.daily_post_limit = None
    elif body.daily_post_limit is not None:
        s.daily_post_limit = body.daily_post_limit
    if body.clear_quiet_hours:
        s.quiet_start = s.quiet_end = None
    elif body.quiet_start and body.quiet_end:
        s.quiet_start, s.quiet_end = body.quiet_start, body.quiet_end
    if body.max_retries is not None and platform is None:
        s.max_retries = body.max_retries
    audit(
        db,
        user,
        ws.id,
        "automation.update",
        "automation_setting",
        s.id,
        body.model_dump(exclude_none=True),
    )
    db.commit()
    return _automation(db, ws)


@router.patch("/automation", response_model=AutomationOut)
def patch_workspace_automation(
    body: AutomationPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return _patch(db, user, ws, None, body)


@router.patch("/automation/{platform}", response_model=AutomationOut)
def patch_platform_automation(
    platform: str,
    body: AutomationPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if platform not in ("linkedin", "x", "facebook", "instagram"):
        raise HTTPException(404, "Unknown platform")
    return _patch(db, user, ws, platform, body)
