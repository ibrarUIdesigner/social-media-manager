from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import get_ai_provider
from app.ai.base import AIUnavailable
from app.ai.context import build_system_prompt
from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.db import get_db
from app.models import AuditLog, BrandProfile, User, VerifiedFact, Workspace
from app.schemas import (
    AITestIn,
    AITestOut,
    AuditOut,
    BrandProfileIn,
    BrandProfileOut,
    FactIn,
    FactOut,
    FactPatch,
    WorkspaceIn,
    WorkspaceOut,
)
from app.services.workspaces import audit, create_workspace

router = APIRouter(prefix="/api", dependencies=[Depends(csrf_protect)])


@router.get("/workspaces", response_model=list[WorkspaceOut], tags=["workspaces"])
def list_workspaces(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return list(
        db.scalars(
            select(Workspace).where(Workspace.owner_id == user.id).order_by(Workspace.created_at)
        )
    )


@router.post("/workspaces", response_model=WorkspaceOut, status_code=201, tags=["workspaces"])
def add_workspace(
    body: WorkspaceIn, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    ws = create_workspace(db, user, body.type, body.name, body.timezone)
    db.commit()
    return ws


@router.get("/brand-profile", response_model=BrandProfileOut, tags=["brand"])
def get_profile(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    return db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws.id))


@router.put("/brand-profile", response_model=BrandProfileOut, tags=["brand"])
def put_profile(
    body: BrandProfileIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    p = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws.id))
    for k, v in body.model_dump(exclude={"confirm"}).items():
        setattr(p, k, v)
    p.is_confirmed = body.confirm
    audit(
        db, user, ws.id, "brand_profile.update", "brand_profile", p.id, {"confirmed": body.confirm}
    )
    db.commit()
    return p


@router.get("/facts", response_model=list[FactOut], tags=["facts"])
def list_facts(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    return list(
        db.scalars(
            select(VerifiedFact)
            .where(VerifiedFact.workspace_id == ws.id)
            .order_by(VerifiedFact.created_at.desc())
        )
    )


@router.post("/facts", response_model=FactOut, status_code=201, tags=["facts"])
def add_fact(
    body: FactIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = VerifiedFact(workspace_id=ws.id, **body.model_dump())
    db.add(f)
    db.flush()
    audit(db, user, ws.id, "fact.create", "verified_fact", f.id)
    db.commit()
    return f


def _fact(db: Session, ws: Workspace, fact_id: str) -> VerifiedFact:
    f = db.scalar(
        select(VerifiedFact).where(VerifiedFact.id == fact_id, VerifiedFact.workspace_id == ws.id)
    )
    if not f:
        raise HTTPException(404, "Fact not found")
    return f


@router.patch("/facts/{fact_id}", response_model=FactOut, tags=["facts"])
def patch_fact(
    fact_id: str,
    body: FactPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = _fact(db, ws, fact_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(f, k, v)
    audit(db, user, ws.id, "fact.update", "verified_fact", f.id)
    db.commit()
    return f


@router.delete("/facts/{fact_id}", status_code=204, tags=["facts"])
def delete_fact(
    fact_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    f = _fact(db, ws, fact_id)
    db.delete(f)
    audit(db, user, ws.id, "fact.delete", "verified_fact", fact_id)
    db.commit()


@router.get("/audit", response_model=list[AuditOut], tags=["audit"])
def list_audit(ws: Workspace = Depends(current_workspace), db: Session = Depends(get_db)):
    return list(
        db.scalars(
            select(AuditLog)
            .where(AuditLog.workspace_id == ws.id)
            .order_by(AuditLog.created_at.desc())
            .limit(50)
        )
    )


@router.post("/ai/test", response_model=AITestOut, tags=["ai"])
def ai_test(
    body: AITestIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    from app.services.studio import record_usage

    system, n_facts = build_system_prompt(db, ws.id)
    provider = None
    try:
        provider = get_ai_provider()
        res = provider.generate(system, body.prompt)
    except AIUnavailable as exc:
        if provider is not None:
            record_usage(db, user, ws, "playground", provider, None)
        raise HTTPException(503, str(exc)) from exc
    record_usage(db, user, ws, "playground", provider, res)
    return AITestOut(
        text=res.text,
        model=res.model,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        facts_in_context=n_facts,
    )
