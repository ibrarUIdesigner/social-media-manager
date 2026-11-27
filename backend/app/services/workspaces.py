import re
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, BrandProfile, User, Workspace

STARTER_PERSONAL = {
    "display_name": "Muhammad Ibrar",
    "headline": (
        "Software Architect | Full-Stack Engineer | AI Automation & Agentic Systems | "
        "React • Angular • Node.js • Python | Turning Ideas into Production-Ready Products"
    ),
    "services": [
        "Full-stack web development",
        "AI automation and agentic systems",
        "Software architecture consulting",
        "MVP-to-production delivery",
    ],
    "pillars": [
        "AI automation",
        "Architecture and engineering lessons",
        "Build in public",
        "Client results (verified only)",
        "Tech stack opinions",
    ],
}


def audit(
    db: Session,
    actor: User,
    workspace_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str,
    details: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=actor.id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details or {},
        )
    )


def create_workspace(db: Session, user: User, type_: str, name: str, tz: str) -> Workspace:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "workspace"
    slug = base
    if db.scalar(select(Workspace).where(Workspace.slug == slug)):
        slug = f"{base}-{uuid.uuid4().hex[:6]}"
    ws = Workspace(owner_id=user.id, type=type_, name=name, slug=slug, timezone=tz)
    db.add(ws)
    db.flush()
    seed = STARTER_PERSONAL if type_ == "personal" else {"display_name": name}
    # Starter values are NOT confirmed; the user must review and confirm them.
    db.add(BrandProfile(workspace_id=ws.id, is_confirmed=False, **seed))
    audit(db, user, ws.id, "workspace.create", "workspace", ws.id, {"type": type_})
    return ws
