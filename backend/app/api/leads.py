from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import csrf_protect, current_user, current_workspace
from app.api.inbox import post_ref
from app.core.db import get_db
from app.models import Lead, LeadEvent, User, Workspace
from app.schemas.engagement import (
    LeadDetailOut,
    LeadEventOut,
    LeadIn,
    LeadOut,
    LeadPatch,
    NoteIn,
    StageIn,
)
from app.services import leads as svc

router = APIRouter(prefix="/api/leads", dependencies=[Depends(csrf_protect)], tags=["leads"])


def lead_out(db: Session, lead: Lead, now=None) -> LeadOut:
    now = now or svc.now_utc()
    due = (
        lead.stage in svc.OPEN_STAGES
        and lead.next_follow_up_at is not None
        and svc._aware(lead.next_follow_up_at) <= now
    )
    return LeadOut(
        id=lead.id,
        name=lead.name,
        handle=lead.handle,
        platform=lead.platform,
        company=lead.company,
        service_interest=lead.service_interest,
        stage=lead.stage,
        notes=lead.notes,
        value_amount=lead.value_amount,
        currency=lead.currency,
        next_follow_up_at=lead.next_follow_up_at,
        follow_up_due=due,
        lost_reason=lead.lost_reason,
        closed_at=lead.closed_at,
        attribution_kind=lead.attribution_kind,
        attribution_channel=lead.attribution_channel,
        attribution_note=lead.attribution_note,
        source_post=post_ref(db, lead.source_post_variant_id),
        source_inbox_item_id=lead.source_inbox_item_id,
        first_touch_at=lead.first_touch_at,
        created_at=lead.created_at,
        updated_at=lead.updated_at,
    )


def detail(db: Session, lead: Lead) -> LeadDetailOut:
    events = db.scalars(
        select(LeadEvent).where(LeadEvent.lead_id == lead.id).order_by(LeadEvent.created_at.desc())
    ).all()
    return LeadDetailOut(
        **lead_out(db, lead).model_dump(),
        events=[
            LeadEventOut(
                id=e.id,
                kind=e.kind,
                from_stage=e.from_stage,
                to_stage=e.to_stage,
                note=e.note,
                created_at=e.created_at,
            )
            for e in events
        ],
    )


def _lead(db: Session, ws: Workspace, lead_id: str) -> Lead:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id, Lead.workspace_id == ws.id))
    if not lead:
        raise HTTPException(404, "Lead not found")
    return lead


@router.get("", response_model=list[LeadOut])
def list_leads(
    stage: str | None = Query(
        default=None, pattern="^(new|contacted|qualified|proposal|won|lost)$"
    ),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
):
    q = select(Lead).where(Lead.workspace_id == ws.id)
    if stage:
        q = q.where(Lead.stage == stage)
    now = svc.now_utc()
    return [lead_out(db, x, now) for x in db.scalars(q.order_by(Lead.updated_at.desc()))]


@router.post("", response_model=LeadDetailOut, status_code=201)
def create(
    body: LeadIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        lead = svc.create_lead(db, user, ws, **body.model_dump())
    except svc.LeadError as exc:
        raise HTTPException(422, str(exc)) from exc
    return detail(db, lead)


@router.get("/follow-ups", response_model=list[LeadOut])
def follow_ups(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    now = svc.now_utc()
    return [lead_out(db, x, now) for x in svc.follow_ups_due(db, ws, now)]


@router.get("/kpis")
def kpis(
    days: int = Query(default=30, ge=7, le=365),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> dict:
    return {
        "days": days,
        "kpis": svc.business_kpis(db, ws, days),
        "funnel": svc.funnel(db, ws, days),
    }


@router.get("/attribution")
def attribution(
    days: int = Query(default=180, ge=7, le=730),
    ws: Workspace = Depends(current_workspace),
    db: Session = Depends(get_db),
) -> dict:
    return svc.attribution_report(db, ws, days)


@router.get("/{lead_id}", response_model=LeadDetailOut)
def get_lead(
    lead_id: str, ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)
):
    return detail(db, _lead(db, ws, lead_id))


@router.patch("/{lead_id}", response_model=LeadDetailOut)
def patch_lead(
    lead_id: str,
    body: LeadPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    lead = _lead(db, ws, lead_id)
    fields = {k: getattr(body, k) for k in body.model_fields_set}
    try:
        svc.update_lead(db, user, ws, lead, **fields)
    except svc.LeadError as exc:
        raise HTTPException(422, str(exc)) from exc
    return detail(db, lead)


@router.post("/{lead_id}/stage", response_model=LeadDetailOut)
def stage(
    lead_id: str,
    body: StageIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    lead = _lead(db, ws, lead_id)
    try:
        svc.move_stage(
            db,
            user,
            ws,
            lead,
            body.stage,
            note=body.note,
            lost_reason=body.lost_reason,
            value_amount=body.value_amount,
        )
    except svc.LeadError as exc:
        raise HTTPException(422, str(exc)) from exc
    return detail(db, lead)


@router.post("/{lead_id}/notes", response_model=LeadDetailOut)
def note(
    lead_id: str,
    body: NoteIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    lead = _lead(db, ws, lead_id)
    try:
        svc.add_note(db, user, ws, lead, body.note)
    except svc.LeadError as exc:
        raise HTTPException(422, str(exc)) from exc
    return detail(db, lead)
