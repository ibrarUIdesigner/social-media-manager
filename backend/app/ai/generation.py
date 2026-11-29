"""Prompt building and strict parsing for platform-specific content generation."""

import json
import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.context import build_system_prompt
from app.ai.platforms import RULES
from app.models import VerifiedFact

PROMPT_VERSION = "studio-v2"


class GenerationError(Exception):
    """AI output could not be used. Message is safe to show the user."""


@dataclass
class RawVariant:
    platform: str
    text: str
    hashtags: list[str] = field(default_factory=list)
    cta: str = ""
    media_suggestion: str = ""
    image_prompt: str = ""  # ready-to-paste text-to-image prompt (stored in ai_metadata)
    claims: list[dict] = field(default_factory=list)  # {text, fact}


@dataclass
class Generated:
    title: str
    variants: dict[str, RawVariant]
    missing: list[str]


def fact_refs(db: Session, workspace_id: str) -> dict[str, VerifiedFact]:
    facts = db.scalars(
        select(VerifiedFact)
        .where(VerifiedFact.workspace_id == workspace_id, VerifiedFact.is_active.is_(True))
        .order_by(VerifiedFact.created_at)
    )
    return {f"F{i}": f for i, f in enumerate(facts, 1)}


def build_prompts(
    db: Session,
    workspace_id: str,
    *,
    mode: str,
    brief: str,
    pillar: str,
    audience: str,
    platforms: list[str],
    instruction: str = "",
    pages: dict[str, str] | None = None,
) -> tuple[str, str, dict[str, VerifiedFact]]:
    system, _ = build_system_prompt(db, workspace_id)
    refs = fact_refs(db, workspace_id)
    system += "\n\nFACT REFERENCES (cite these ids in claims):\n"
    system += "\n".join(f"[{k}] {f.statement}" for k, f in refs.items()) or "(no verified facts)"
    system += (
        "\n\nHARD RULES: Never invent client results, project metrics, testimonials, personal "
        "experiences, certifications, achievements, prices or numbers about the brand. Any "
        "statement of fact about the brand or its work must be listed in `claims` with the "
        "fact id that supports it; if no fact supports it, do not write it. General educational "
        "knowledge (how a technology works, a how-to) is not a brand claim."
    )
    rules = "\n".join(
        f"- {p} ({RULES[p]['label']}): max {RULES[p]['max_chars']} chars"
        f"{' per post' if RULES[p]['thread'] else ''}; style: {RULES[p]['style']} "
        f"CTA: {RULES[p]['cta_style']} Hashtags: {RULES[p]['ideal_hashtags']}. "
        f"Media: {RULES[p]['media_format']}"
        for p in platforms
    )
    task = (
        "Adapt the SOURCE below into native content for each platform. Do not just shorten it."
        if mode == "repurpose"
        else "Write original content about the TOPIC below, natively for each platform."
    )
    pages_block = ""
    if pages:
        pages_block = (
            "Publishing account per platform (write for exactly this account's audience and "
            "name; never mention other accounts, and never invent facts about the account):"
            + chr(10)
            + chr(10).join(f"- {p}: {name}" for p, name in pages.items())
            + chr(10)
        )
    user = f"""{task}
{"TOPIC" if mode != "repurpose" else "SOURCE"}:
\"\"\"
{brief}
\"\"\"
Content pillar: {pillar or "(none)"}
Target audience: {audience or "(use the brand audience)"}
{pages_block}Extra instruction: {instruction or "(none)"}

Platforms and rules (each version must differ in structure, length and tone):
{rules}

REACH PLAYBOOK (apply to every version, in the platform's own style):
- Hook: the first line decides reach. Make it specific and curiosity-driven: a sharp claim, a
  counter-intuitive point, a concrete number that comes from the TOPIC or a fact reference, or a
  relatable problem. Never open with a greeting, "In today's world", or a vague teaser. On
  LinkedIn and Facebook show only the first ~2 lines before "see more": the hook must stand alone.
- Structure for shares and saves: short lines and white space, one idea per post, a clear
  takeaway the reader would want to save or forward (a framework, checklist, mistake list or
  rule of thumb), and a payoff in the last line.
- Keywords: work 2 to 4 phrases the target audience actually searches for (the role, problem and
  tool terms from the topic and brand profile) into the first lines and the body naturally, so the
  post is found through platform search. No keyword stuffing.
- Hashtags: pick a mix inside the platform's limit: 1 broad topic tag, 1 to 3 specific niche tags
  where the target audience actually gathers, and at most 1 branded or recurring tag. Relevant to
  this exact post, no banned or spammy tags, no repeats of the same word in different casing.
  You have no live trend data: use evergreen, topic-relevant tags and never claim a tag is
  trending today.
- Ending: invite a real reply with one specific question or a choice ("A or B?"), not "Thoughts?".
  Never ask people to like, share or tag friends, never use engagement bait, clickbait that the
  post does not deliver on, or misleading claims.
- Every platform version must feel native and differ in hook, length and structure. Do not paste
  one text everywhere.

Return ONLY a JSON object, no prose, in this shape:
{{"title": "short internal title",
  "variants": [{{"platform": "<one of: {", ".join(platforms)}>",
    "text": "the post body (X threads: posts separated by a line containing only ---)",
    "hashtags": ["without the # sign"],
    "cta": "the call to action used, or empty",
    "media_suggestion": "what image/carousel/video to attach, or empty",
    "image_prompt": "a ready-to-paste prompt for a text-to-image model that makes the visual for THIS post",
    "claims": [{{"text": "factual statement about the brand", "fact": "F1 or null"}}]}}]}}
Include exactly one variant per requested platform.
image_prompt rules: one self-contained paragraph (40-90 words) in English with subject, scene or
composition, art style, lighting, colour palette and mood, plus the aspect ratio that suits the
platform (1:1 or 4:5 for feed images, 16:9 for X and LinkedIn link-style images, 9:16 for Reels
and Stories). No text, logos, watermarks or real people's faces in the image; if text is needed
say it will be added afterwards. Never depict fake client results, charts with numbers or
testimonials."""
    return system, user, refs


def _extract_json(raw: str) -> dict:
    raw = raw.strip()
    raw = re.sub(r"^```(?:json)?|```$", "", raw, flags=re.MULTILINE).strip()
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end <= start:
        raise GenerationError("The AI did not return structured content. Try again.")
    try:
        data = json.loads(raw[start : end + 1])
    except json.JSONDecodeError as exc:
        raise GenerationError("The AI returned malformed content. Try again.") from exc
    if not isinstance(data, dict):
        raise GenerationError("The AI returned an unexpected shape. Try again.")
    return data


def _clean_tags(tags: object) -> list[str]:
    if not isinstance(tags, list):
        return []
    out: list[str] = []
    for t in tags:
        v = re.sub(r"[^\w]", "", str(t).lstrip("#"))
        if v and v.lower() not in {x.lower() for x in out}:
            out.append(v)
    return out


def parse(raw: str, platforms: list[str]) -> Generated:
    data = _extract_json(raw)
    items = data.get("variants")
    if not isinstance(items, list):
        raise GenerationError("The AI response had no variants. Try again.")
    found: dict[str, RawVariant] = {}
    for it in items:
        if not isinstance(it, dict):
            continue
        p = str(it.get("platform", "")).lower()
        text = str(it.get("text", "")).strip()
        if p not in platforms or p in found or not text:
            continue
        claims = []
        for c in it.get("claims") or []:
            if isinstance(c, dict) and str(c.get("text", "")).strip():
                fact = c.get("fact")
                claims.append({"text": str(c["text"]).strip(), "fact": str(fact) if fact else None})
        found[p] = RawVariant(
            platform=p,
            text=text,
            hashtags=_clean_tags(it.get("hashtags")),
            cta=str(it.get("cta") or "").strip(),
            media_suggestion=str(it.get("media_suggestion") or "").strip(),
            image_prompt=str(it.get("image_prompt") or "").strip()[:1500],
            claims=claims,
        )
    if not found:
        raise GenerationError("The AI returned no usable drafts. Try again.")
    return Generated(
        title=str(data.get("title") or "Untitled").strip()[:200],
        variants=found,
        missing=[p for p in platforms if p not in found],
    )
