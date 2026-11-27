"""Prompt context builder: every AI call carries the active workspace's brand profile
and verified facts (AGENTS.md AI rules)."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import BrandProfile, VerifiedFact

PROMPT_VERSION = "context-v1"


def build_system_prompt(db: Session, workspace_id: str) -> tuple[str, int]:
    p = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == workspace_id))
    facts = list(
        db.scalars(
            select(VerifiedFact).where(
                VerifiedFact.workspace_id == workspace_id, VerifiedFact.is_active.is_(True)
            )
        )
    )

    def lst(items: list[str]) -> str:
        return "; ".join(items) if items else "(none provided)"

    lines = [
        "You write social media content for the brand below. Stay in its voice.",
        f"Brand: {p.display_name if p else ''}",
        f"Headline: {p.headline if p else ''}",
        f"Audience: {p.audience if p else ''}",
        f"Tone of voice: {p.tone if p else ''}",
        f"Services: {lst(p.services) if p else ''}",
        f"Content pillars: {lst(p.pillars) if p else ''}",
        f"Never discuss: {lst(p.banned_topics) if p else ''}",
        "",
        "VERIFIED FACTS (the only factual claims you may state about the brand):",
    ]
    lines += [f"- {f.statement}" for f in facts] or ["- (none yet)"]
    lines += [
        "",
        "If a claim is not in the verified facts, write without it or mark it [NEEDS REVIEW].",
    ]
    return "\n".join(lines), len(facts)
