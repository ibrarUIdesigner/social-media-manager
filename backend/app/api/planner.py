from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import get_ai_provider
from app.ai.base import AIUnavailable
from app.ai.generation import GenerationError
from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.db import get_db
from app.models import ContentPlan, PageSnapshot, PostVariant, SocialAccount, User, Workspace
from app.services import planner as svc

router = APIRouter(prefix="/api/planner", dependencies=[Depends(csrf_protect)], tags=["planner"])


class ManualPostsIn(BaseModel):
    text: str = Field(min_length=1, max_length=60000)


class PlanIn(BaseModel):
    period: str = Field(default="week", pattern="^(week|month)$")
    start: date | None = None
    posts_per_week: int = Field(default=4, ge=1, le=7)
    focus: str = Field(default="", max_length=500)


class ItemPatch(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    brief: str | None = Field(default=None, max_length=2000)
    caption: str | None = Field(default=None, max_length=1500)
    description: str | None = Field(default=None, max_length=600)
    pillar: str | None = Field(default=None, max_length=120)
    format: str | None = None
    scheduled_for: datetime | None = None


class InstructionIn(BaseModel):
    instruction: str = Field(default="", max_length=500)


def _guard(fn):
    try:
        return fn()
    except svc.PlannerError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    except AIUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except GenerationError as exc:
        raise HTTPException(502, str(exc)) from exc


# ------------------------------------------------------------------ serializers
def _snapshot_out(s: PageSnapshot | None) -> dict:
    if s is None:
        return {
            "read": False,
            "platform_posts": 0,
            "pasted_posts": 0,
            "about": "",
            "category": "",
            "fetched_at": None,
            "unavailable_reason": "",
            "detail": "",
            "pasted_preview": [],
        }
    return {
        "read": s.fetched_at is not None,
        "platform_posts": len(s.posts or []),
        "pasted_posts": len(s.manual_posts or []),
        "about": s.about or s.description,
        "category": s.category,
        "fetched_at": s.fetched_at,
        "unavailable_reason": s.unavailable_reason,
        "detail": s.detail,
        "pasted_preview": [p["message"][:140] for p in (s.manual_posts or [])[:3]],
    }


def _analysis_out(a) -> dict | None:
    if a is None:
        return None
    return {
        "id": a.id,
        "created_at": a.created_at,
        "model": a.model,
        "sample": a.sample,
        **a.result,
    }


def _item_out(db: Session, it) -> dict:
    draft = None
    if it.content_item_id:
        v = db.scalar(
            select(PostVariant).where(PostVariant.content_item_id == it.content_item_id).limit(1)
        )
        draft = {"item_id": it.content_item_id, "status": v.status if v else None}
    return {
        "id": it.id,
        "plan_id": it.plan_id,
        "account_id": it.social_account_id,
        "position": it.position,
        "scheduled_for": it.scheduled_for,
        "time_note": it.time_note,
        "pillar": it.pillar,
        "format": it.format,
        "title": it.title,
        "brief": it.brief,
        "caption": it.caption,
        "description": it.description,
        "rationale": it.rationale,
        "flags": it.flags,
        "similar_to": it.similar_to,
        "status": it.status,
        "draft": draft,
    }


def _plan_out(db: Session, p: ContentPlan | None) -> dict | None:
    if p is None:
        return None
    return {
        "id": p.id,
        "account_id": p.social_account_id,
        "period": p.period,
        "start_date": p.start_date,
        "posts_per_week": p.posts_per_week,
        "focus": p.focus,
        "created_at": p.created_at,
        "items": [_item_out(db, i) for i in p.items],
    }


# ------------------------------------------------------------------ routes
@router.get("")
def overview(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)) -> dict:
    """Every connected account with how far its planning has got."""
    out = []
    accounts = db.scalars(
        select(SocialAccount)
        .where(
            SocialAccount.workspace_id == ws.id, SocialAccount.status.in_(("connected", "fallback"))
        )
        .order_by(SocialAccount.platform, SocialAccount.created_at)
    ).all()
    for a in accounts:
        plan = svc.active_plan(db, a)
        items = plan.items if plan else []
        up = [i for i in items if i.status != "skipped"]
        out.append(
            {
                "id": a.id,
                "platform": a.platform,
                "name": a.display_name or a.handle,
                "handle": a.handle,
                "mode": a.mode,
                "analysed": svc.latest_analysis(db, a) is not None,
                "plan": {
                    "total": len(up),
                    "approved": sum(i.status == "approved" for i in up),
                    "drafted": sum(i.status == "drafted" for i in up),
                    "next": min((i.scheduled_for for i in up), default=None),
                }
                if plan
                else None,
            }
        )
    return {"accounts": out}


@router.get("/{account_id}")
def page(
    account_id: str, ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
) -> dict:
    a = _guard(lambda: svc.account_of(db, ws, account_id))
    snap = db.scalar(select(PageSnapshot).where(PageSnapshot.social_account_id == a.id))
    return {
        "account": {
            "id": a.id,
            "platform": a.platform,
            "name": a.display_name or a.handle,
            "handle": a.handle,
            "mode": a.mode,
            "audience": a.audience,
            "pillars": a.pillars,
            "focus": a.focus,
        },
        "snapshot": _snapshot_out(snap),
        "analysis": _analysis_out(svc.latest_analysis(db, a)),
        "plan": _plan_out(db, svc.active_plan(db, a)),
    }


@router.post("/{account_id}/read")
def read(
    account_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    a = _guard(lambda: svc.account_of(db, ws, account_id))
    return _snapshot_out(_guard(lambda: svc.read_page(db, user, ws, a)))


@router.post("/{account_id}/manual-posts")
def manual(
    account_id: str,
    body: ManualPostsIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    a = _guard(lambda: svc.account_of(db, ws, account_id))
    return _snapshot_out(_guard(lambda: svc.add_manual_posts(db, user, ws, a, body.text)))


@router.post("/{account_id}/analyse")
def analyse(
    account_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    a = _guard(lambda: svc.account_of(db, ws, account_id))
    return _analysis_out(_guard(lambda: svc.analyse(db, user, ws, get_ai_provider("analysis"), a)))


@router.post("/{account_id}/apply-profile")
def apply_profile(
    account_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    a = _guard(lambda: svc.account_of(db, ws, account_id))
    an = svc.latest_analysis(db, a)
    if an is None:
        raise HTTPException(409, "Analyse this Page first.")
    a = svc.apply_to_profile(db, user, ws, a, an)
    return {"audience": a.audience, "pillars": a.pillars, "focus": a.focus}


@router.post("/{account_id}/plans", status_code=201)
def create_plan(
    account_id: str,
    body: PlanIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    a = _guard(lambda: svc.account_of(db, ws, account_id))
    start = body.start or datetime.now(svc._tz(ws)).date()
    plan = _guard(
        lambda: svc.generate_plan(
            db,
            user,
            ws,
            get_ai_provider("plan"),
            a,
            period=body.period,
            start=start,
            per_week=body.posts_per_week,
            focus=body.focus.strip(),
        )
    )
    return _plan_out(db, plan)


@router.delete("/plans/{plan_id}", status_code=204)
def delete_plan(
    plan_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> None:
    p = db.scalar(
        select(ContentPlan).where(ContentPlan.id == plan_id, ContentPlan.workspace_id == ws.id)
    )
    if p is None:
        raise HTTPException(404, "Plan not found")
    svc.delete_plan(db, user, ws, p)


@router.patch("/items/{item_id}")
def patch_item(
    item_id: str,
    body: ItemPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    it = _guard(lambda: svc.item_of(db, ws, item_id))
    return _item_out(
        db, _guard(lambda: svc.edit_item(db, user, ws, it, body.model_dump(exclude_unset=True)))
    )


@router.post("/items/{item_id}/regenerate")
def regenerate(
    item_id: str,
    body: InstructionIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    it = _guard(lambda: svc.item_of(db, ws, item_id))
    return _item_out(
        db,
        _guard(
            lambda: svc.regenerate_item(
                db, user, ws, get_ai_provider("short"), it, body.instruction
            )
        ),
    )


@router.post("/items/{item_id}/status/{status}")
def set_status(
    item_id: str,
    status: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    it = _guard(lambda: svc.item_of(db, ws, item_id))
    return _item_out(db, _guard(lambda: svc.set_status(db, user, ws, it, status)))


@router.post("/items/{item_id}/draft")
def draft(
    item_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    it = _guard(lambda: svc.item_of(db, ws, item_id))
    return _item_out(
        db, _guard(lambda: svc.create_draft(db, user, ws, get_ai_provider("content"), it))
    )


@router.get("/calendar/range")
def calendar(
    start: datetime,
    end: datetime,
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Planned ideas that have not become drafts yet, for the Calendar and Command Center."""
    from app.models import PlanItem

    rows = db.scalars(
        select(PlanItem)
        .join(ContentPlan, ContentPlan.id == PlanItem.plan_id)
        .where(
            PlanItem.workspace_id == ws.id,
            ContentPlan.status == "active",
            PlanItem.status.in_(("suggested", "approved")),
            PlanItem.scheduled_for >= start,
            PlanItem.scheduled_for < end,
        )
        .order_by(PlanItem.scheduled_for)
        .limit(200)
    ).all()
    names = {
        a.id: a
        for a in db.scalars(select(SocialAccount).where(SocialAccount.workspace_id == ws.id))
    }
    return [
        {
            "id": i.id,
            "account_id": i.social_account_id,
            "platform": names[i.social_account_id].platform,
            "account_name": names[i.social_account_id].display_name
            or names[i.social_account_id].handle,
            "title": i.title,
            "format": i.format,
            "status": i.status,
            "when": i.scheduled_for,
        }
        for i in rows
        if i.social_account_id in names
    ]
