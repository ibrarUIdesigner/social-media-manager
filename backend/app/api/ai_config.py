from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import http_providers as hp
from app.ai import router as rt
from app.ai.base import AIUnavailable
from app.api.deps import csrf_protect, current_user, current_workspace
from app.core.config import get_settings
from app.core.db import get_db
from app.models import AIModel, AIRoute, User, Workspace
from app.services import platform_config
from app.services.studio import record_usage
from app.services.workspaces import audit

router = APIRouter(prefix="/api/ai-config", dependencies=[Depends(csrf_protect)], tags=["ai"])


class ModelIn(BaseModel):
    provider: str
    model_id: str = Field(min_length=1, max_length=160)
    label: str = Field(default="", max_length=160)
    price_in_per_mtok: float | None = Field(default=None, ge=0)
    price_out_per_mtok: float | None = Field(default=None, ge=0)


class ModelPatch(BaseModel):
    label: str | None = Field(default=None, max_length=160)
    enabled: bool | None = None
    allow_fallback: bool | None = None
    price_in_per_mtok: float | None = Field(default=None, ge=0)
    price_out_per_mtok: float | None = Field(default=None, ge=0)
    clear_prices: bool = False


class RouteIn(BaseModel):
    model_ids: list[str] = Field(default_factory=list, max_length=8)
    strategy: str = Field(default="manual", pattern="^(manual|cheapest|fastest)$")
    fallback: bool = True


class TestIn(BaseModel):
    model_id: str  # an ai_models id


def _model_out(m: AIModel) -> dict:
    return {
        "id": m.id,
        "provider": m.provider,
        "model_id": m.model_id,
        "label": m.label or m.model_id,
        "enabled": m.enabled,
        "allow_fallback": m.allow_fallback,
        "price_in_per_mtok": m.price_in_per_mtok,
        "price_out_per_mtok": m.price_out_per_mtok,
        "ready": rt.configured(m.provider),
        "observed_ms": rt.observed_ms(m.provider, m.model_id),
    }


def _state(db: Session) -> dict:
    cfg = {g["id"]: g for g in platform_config.describe(db)}
    legacy = rt.legacy()
    providers = []
    for pid, label in rt.PROVIDERS.items():
        group = rt.GROUP_OF.get(pid)
        fields = cfg[group]["fields"] if group else []
        providers.append(
            {
                "id": pid,
                "label": label,
                "configured": rt.configured(pid),
                "group": group,
                "is_legacy_default": bool(legacy and legacy[0] == pid),
                "sources": {f["key"]: f["source"] for f in fields},
                "missing": [
                    f["label"]
                    for f in fields
                    if f["kind"] in ("text", "secret") and not f["is_set"]
                ],
            }
        )
    models = [
        _model_out(m)
        for m in db.scalars(select(AIModel).order_by(AIModel.provider, AIModel.model_id))
    ]
    routes = {r.task: r for r in db.scalars(select(AIRoute))}
    out_routes = []
    for task, (label, hint) in rt.TASKS.items():
        r = routes.get(task)
        try:
            plan = rt.plan_for(db, task)
            effective = {
                "source": plan.source,
                "chain": [
                    {
                        "provider": e.provider,
                        "model": e.model,
                        "role": "primary"
                        if i == 0
                        else ("fallback" if plan.fallback and e.allow_fallback else "unused"),
                    }
                    for i, e in enumerate(plan.chain)
                ],
            }
        except AIUnavailable as exc:
            effective = {"source": "none", "chain": [], "error": str(exc)}
        out_routes.append(
            {
                "task": task,
                "label": label,
                "hint": hint,
                "model_ids": list(r.model_ids) if r else [],
                "strategy": r.strategy if r else "manual",
                "fallback": r.fallback if r else True,
                "effective": effective,
            }
        )
    return {
        "providers": providers,
        "models": models,
        "routes": out_routes,
        "cooldowns": rt.cooldown_info(),
        "legacy": {"provider": legacy[0], "model": legacy[1]} if legacy else None,
    }


@router.get("")
def read(_: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return _state(db)


@router.get("/providers/{provider}/models")
def available(provider: str, _: User = Depends(current_user)) -> list[dict]:
    """The models the provider itself lists for this key. Nothing is invented."""
    if provider not in rt.PROVIDERS or provider == "claude":
        raise HTTPException(404, "Unknown provider")
    if not rt.configured(provider):
        raise HTTPException(409, f"{rt.PROVIDERS[provider]} has no key yet. Add it first.")
    try:
        return hp.list_models(provider, rt.key_of(provider), get_settings().cloudflare_account_id)
    except AIUnavailable as exc:
        raise HTTPException(502, str(exc)) from exc


@router.post("/models", status_code=201)
def add_model(
    body: ModelIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    if body.provider not in rt.PROVIDERS:
        raise HTTPException(422, "Unknown provider")
    if not rt.configured(body.provider):
        raise HTTPException(409, f"{rt.PROVIDERS[body.provider]} has no key yet. Add it first.")
    model_id = body.model_id.strip()
    if db.scalar(
        select(AIModel).where(AIModel.provider == body.provider, AIModel.model_id == model_id)
    ):
        raise HTTPException(409, "That model is already in your list.")
    m = AIModel(
        provider=body.provider,
        model_id=model_id,
        label=body.label.strip(),
        price_in_per_mtok=body.price_in_per_mtok,
        price_out_per_mtok=body.price_out_per_mtok,
    )
    db.add(m)
    db.flush()  # the id is needed for the audit entry
    audit(
        db,
        user,
        ws.id,
        "ai.model_add",
        "ai_model",
        m.id,
        {"provider": m.provider, "model": model_id},
    )
    db.commit()
    return _model_out(m)


def _model(db: Session, mid: str) -> AIModel:
    m = db.get(AIModel, mid)
    if m is None:
        raise HTTPException(404, "Model not found")
    return m


@router.patch("/models/{model_id}")
def patch_model(
    model_id: str,
    body: ModelPatch,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    m = _model(db, model_id)
    d = body.model_dump(exclude_unset=True)
    for k in ("label", "enabled", "allow_fallback"):
        if d.get(k) is not None:
            setattr(m, k, d[k])
    if d.get("clear_prices"):
        m.price_in_per_mtok = m.price_out_per_mtok = None
    else:
        if "price_in_per_mtok" in d:
            m.price_in_per_mtok = d["price_in_per_mtok"]
        if "price_out_per_mtok" in d:
            m.price_out_per_mtok = d["price_out_per_mtok"]
    audit(db, user, ws.id, "ai.model_edit", "ai_model", m.id)
    db.commit()
    return _model_out(m)


@router.delete("/models/{model_id}", status_code=204)
def remove_model(
    model_id: str,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> None:
    m = _model(db, model_id)
    for r in db.scalars(select(AIRoute)):
        if model_id in (r.model_ids or []):
            r.model_ids = [x for x in r.model_ids if x != model_id]
    audit(db, user, ws.id, "ai.model_remove", "ai_model", m.id, {"model": m.model_id})
    db.delete(m)
    db.commit()


@router.put("/routes/{task}")
def set_route(
    task: str,
    body: RouteIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    if task not in rt.TASKS:
        raise HTTPException(404, "Unknown task")
    ids = list(dict.fromkeys(body.model_ids))
    known = {m.id for m in db.scalars(select(AIModel).where(AIModel.id.in_(ids)))} if ids else set()
    if any(i not in known for i in ids):
        raise HTTPException(422, "Choose models from your list.")
    r = db.get(AIRoute, task)
    if r is None:
        r = AIRoute(task=task)
        db.add(r)
    r.model_ids, r.strategy, r.fallback = ids, body.strategy, body.fallback
    audit(
        db,
        user,
        ws.id,
        "ai.route",
        "ai_route",
        task,
        {"models": len(ids), "strategy": body.strategy},
    )
    db.commit()
    return next(x for x in _state(db)["routes"] if x["task"] == task)


@router.post("/test")
def test_model(
    body: TestIn,
    ws: Workspace = Depends(current_workspace),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """One tiny real request to this exact model (a few tokens), so the owner can see that the key,
    model id and account really work. Recorded in usage like any other call."""
    m = _model(db, body.model_id)
    try:
        p = rt.build(m.provider, m.model_id)
    except AIUnavailable as exc:
        return {"ok": False, "error": str(exc)}
    try:
        res, ms = hp.timed(
            lambda: p.generate("You are a connection test.", "Reply with the single word OK.", 20)
        )
    except AIUnavailable as exc:
        record_usage(db, user, ws, "ai_test", p, None)
        return {"ok": False, "error": str(exc)}
    res.provider = m.provider
    record_usage(db, user, ws, "ai_test", p, res)
    return {
        "ok": True,
        "latency_ms": ms,
        "input_tokens": res.input_tokens,
        "output_tokens": res.output_tokens,
        "reply": res.text[:60],
    }
