from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.ai import get_ai_provider
from app.ai.base import AIUnavailable
from app.ai.generation import GenerationError
from app.ai.replies import REPLY_MAX
from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.db import get_db
from app.models import (
    InboxItem,
    InboxSyncState,
    PostVariant,
    Reply,
    SocialAccount,
    User,
    Workspace,
)
from app.schemas.engagement import (
    ApproveIn,
    InboxDetailOut,
    InboxItemOut,
    ItemPatch,
    ManualItemIn,
    PostRef,
    ReplyIn,
    ReplyOut,
    SendIn,
    SuggestIn,
)
from app.services import inbox as svc
from app.services import leads as lead_svc
from app.services.workspaces import audit

router = APIRouter(prefix="/api/inbox", dependencies=[Depends(csrf_protect)], tags=["inbox"])


# ------------------------------------------------------------------ builders
def reply_out(item: InboxItem, r: Reply) -> ReplyOut:
    return ReplyOut(
        id=r.id,
        inbox_item_id=r.inbox_item_id,
        body=r.body,
        source=r.source,
        status=r.status,
        importance=r.importance,
        flags=r.flags,
        claims=r.claims,
        acknowledged_flags=r.acknowledged_flags,
        problems=svc.problems_for(item, r),
        max_chars=REPLY_MAX[item.platform],
        approved_at=r.approved_at,
        sent_via=r.sent_via,
        platform_reply_id=r.platform_reply_id,
        sent_at=r.sent_at,
        last_error=r.last_error,
        outcome_unknown=r.outcome_unknown,
        ai_metadata=r.ai_metadata,
        updated_at=r.updated_at,
    )


def post_ref(db: Session, variant_id: str | None) -> PostRef | None:
    if not variant_id:
        return None
    v = db.get(PostVariant, variant_id)
    if v is None:
        return None
    return PostRef(id=v.id, title=v.item.title, body=v.body[:400], platform=v.platform)


def item_out(db: Session, i: InboxItem) -> InboxItemOut:
    acct = db.get(SocialAccount, i.social_account_id) if i.social_account_id else None
    current = svc.active_reply(db, i)
    return InboxItemOut(
        id=i.id,
        platform=i.platform,
        account_handle=acct.handle if acct else None,
        source=i.source,
        kind=i.kind,
        author_handle=i.author_handle,
        author_name=i.author_name,
        body=i.body,
        received_at=i.platform_created_at or i.created_at,
        status=i.status,
        intent=i.intent,
        intent_source=i.intent_source,
        priority=i.priority,
        flags=i.flags,
        lead_id=i.lead_id,
        post=post_ref(db, i.post_variant_id),
        replied_at=i.replied_at,
        reply=reply_out(i, current) if current else None,
    )


def _item(db: Session, ws: Workspace, item_id: str) -> InboxItem:
    i = db.scalar(select(InboxItem).where(InboxItem.id == item_id, InboxItem.workspace_id == ws.id))
    if not i:
        raise HTTPException(404, "Message not found")
    return i


def _reply(db: Session, ws: Workspace, reply_id: str) -> tuple[Reply, InboxItem]:
    r = db.scalar(select(Reply).where(Reply.id == reply_id, Reply.workspace_id == ws.id))
    if not r:
        raise HTTPException(404, "Reply not found")
    return r, db.get(InboxItem, r.inbox_item_id)


def detail_out(db: Session, i: InboxItem) -> InboxDetailOut:
    base = item_out(db, i)
    replies = db.scalars(
        select(Reply).where(Reply.inbox_item_id == i.id).order_by(Reply.created_at)
    ).all()
    earlier = []
    if i.author_handle:
        earlier = [
            item_out(db, e)
            for e in db.scalars(
                select(InboxItem)
                .where(
                    InboxItem.workspace_id == i.workspace_id,
                    InboxItem.platform == i.platform,
                    InboxItem.author_handle == i.author_handle,
                    InboxItem.id != i.id,
                )
                .order_by(InboxItem.created_at.desc())
                .limit(5)
            )
        ]
    return InboxDetailOut(
        **base.model_dump(),
        replies=[reply_out(i, r) for r in replies],
        earlier=earlier,
        can_send_on_platform=i.source == "platform" and i.social_account_id is not None,
    )


# ------------------------------------------------------------------ list / summary
@router.get("", response_model=list[InboxItemOut])
def list_items(
    status: str | None = Query(default=None, pattern="^(new|replied|ignored|resolved|open)$"),
    intent: str | None = Query(default=None),
    platform: str | None = Query(default=None, pattern="^(linkedin|x|facebook|instagram)$"),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=300),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    """`status=open` is what needs attention: new messages that are not spam."""
    stmt = select(InboxItem).where(InboxItem.workspace_id == ws.id)
    if status == "open":
        stmt = stmt.where(InboxItem.status == "new", InboxItem.intent != "spam")
    elif status:
        stmt = stmt.where(InboxItem.status == status)
    if intent:
        stmt = stmt.where(InboxItem.intent == intent)
    if platform:
        stmt = stmt.where(InboxItem.platform == platform)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(InboxItem.body).like(like),
                func.lower(InboxItem.author_handle).like(like),
                func.lower(InboxItem.author_name).like(like),
            )
        )
    order = (InboxItem.priority.asc(), InboxItem.created_at.desc())  # "high" sorts before "normal"
    rows = db.scalars(stmt.order_by(*order).limit(limit)).all()
    return [item_out(db, i) for i in rows]


@router.get("/summary")
def summary(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)) -> dict:
    def count(*where) -> int:
        return (
            db.scalar(
                select(func.count())
                .select_from(InboxItem)
                .where(InboxItem.workspace_id == ws.id, *where)
            )
            or 0
        )

    accounts = db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id, SocialAccount.mode == "api"
        )
    ).all()
    states = {
        s.social_account_id: s
        for s in db.scalars(select(InboxSyncState).where(InboxSyncState.workspace_id == ws.id))
    }
    return {
        "open": count(InboxItem.status == "new", InboxItem.intent != "spam"),
        "high_priority": count(
            InboxItem.status == "new", InboxItem.intent != "spam", InboxItem.priority == "high"
        ),
        "possible_enquiries": count(InboxItem.status == "new", InboxItem.intent == "lead_signal"),
        "spam": count(InboxItem.status == "new", InboxItem.intent == "spam"),
        "total": count(),
        "last_synced": svc.last_synced(db, ws),
        "accounts": [
            {
                "account_id": a.id,
                "platform": a.platform,
                "handle": a.handle,
                "status": a.status,
                "last_synced_at": states[a.id].last_synced_at if a.id in states else None,
                "unavailable_reason": states[a.id].unavailable_reason if a.id in states else "",
                "detail": states[a.id].detail if a.id in states else "",
                "last_new_items": states[a.id].last_new_items if a.id in states else 0,
            }
            for a in accounts
        ],
    }


@router.post("/sync")
def sync_now(
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    result = svc.sync_inbox(db, ws, force=True)
    audit(
        db,
        user,
        ws.id,
        "inbox.sync",
        "workspace",
        ws.id,
        {"new": result["new_items"], "errors": len(result["errors"])},
    )
    db.commit()
    return {**result, "last_synced": svc.last_synced(db, ws)}


@router.post("/manual", response_model=InboxItemOut, status_code=201)
def log_manual(
    body: ManualItemIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        i = svc.log_manual(db, user, ws, **body.model_dump())
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return item_out(db, i)


# ------------------------------------------------------------------ one message
@router.get("/{item_id}", response_model=InboxDetailOut)
def get_item(
    item_id: str, ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
):
    return detail_out(db, _item(db, ws, item_id))


@router.patch("/{item_id}", response_model=InboxDetailOut)
def patch_item(
    item_id: str,
    body: ItemPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    i = _item(db, ws, item_id)
    try:
        svc.set_item(db, user, ws, i, status=body.status, intent=body.intent)
    except svc.InboxError as exc:
        raise HTTPException(422, str(exc)) from exc
    return detail_out(db, i)


@router.post("/{item_id}/lead", status_code=201)
def make_lead(
    item_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Create a lead from this message (or link it to the person's existing lead)."""
    i = _item(db, ws, item_id)
    lead, created = lead_svc.lead_from_item(db, user, ws, i)
    return {"lead_id": lead.id, "created": created, "stage": lead.stage}


@router.post("/{item_id}/suggest", response_model=ReplyOut)
def suggest(
    item_id: str,
    body: SuggestIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    i = _item(db, ws, item_id)
    try:
        r = svc.suggest_reply(
            db, user, ws, get_ai_provider("short"), i, body.instruction, replace=body.replace
        )
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return reply_out(i, r)


@router.post("/{item_id}/replies", response_model=ReplyOut, status_code=201)
def write_reply(
    item_id: str,
    body: ReplyIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    i = _item(db, ws, item_id)
    try:
        r = svc.create_manual_reply(db, user, ws, i, body.body)
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return reply_out(i, r)


# ------------------------------------------------------------------ one reply
replies = APIRouter(prefix="/api/replies", dependencies=[Depends(csrf_protect)], tags=["inbox"])


@replies.put("/{reply_id}", response_model=ReplyOut)
def edit(
    reply_id: str,
    body: ReplyIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    r, i = _reply(db, ws, reply_id)
    try:
        svc.edit_reply(db, user, ws, r, body.body)
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return reply_out(i, r)


@replies.delete("/{reply_id}", status_code=204)
def remove(
    reply_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    r, _ = _reply(db, ws, reply_id)
    try:
        svc.delete_reply(db, user, ws, r)
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc


@replies.post("/{reply_id}/approve", response_model=ReplyOut)
def approve(
    reply_id: str,
    body: ApproveIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    r, i = _reply(db, ws, reply_id)
    try:
        svc.approve_reply(db, user, ws, r, body.acknowledged_flags)
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return reply_out(i, r)


@replies.post("/{reply_id}/send", response_model=ReplyOut)
def send(
    reply_id: str,
    body: SendIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    r, i = _reply(db, ws, reply_id)
    try:
        svc.send_reply(db, user, ws, r, confirm_unknown=body.confirm_unknown)
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return reply_out(i, r)


@replies.post("/{reply_id}/mark-sent", response_model=ReplyOut)
def mark_sent(
    reply_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    r, i = _reply(db, ws, reply_id)
    try:
        svc.mark_sent_manually(db, user, ws, r)
    except svc.InboxError as exc:
        raise HTTPException(409, str(exc)) from exc
    return reply_out(i, r)
