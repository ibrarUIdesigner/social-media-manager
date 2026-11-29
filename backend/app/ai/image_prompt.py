# ruff: noqa: E501  (prompt text is kept as readable prose lines)
"""A dedicated text-to-image prompt for one finished post version.

Separate from draft generation on purpose: the model may omit the field when it writes many
things at once, and older drafts never had one. This call does one job and cannot touch the
post text.

The prompt it writes has to look like it belongs to this brand and this Page: the colours the
owner defined, the visual style they described, one fixed set of composition rules so every
image in the feed shares the same hierarchy and contrast, and the full context of the post."""

import re
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.ai.context import build_system_prompt
from app.ai.generation import GenerationError
from app.ai.platforms import RULES

PROMPT_VERSION = "image-prompt-v3"

_RATIO = {
    "linkedin": "16:9 or 1:1",
    "x": "16:9",
    "facebook": "4:5 or 1:1",
    "instagram": "4:5 (or 9:16 for Reels and Stories)",
}

# One rule set for every image, so the feed reads as a series rather than as separate pictures.
COMPOSITION_RULES = """\
- One clear focal point; everything else supports it. Generous empty space, no clutter.
- Fixed visual hierarchy: the headline is the largest element, a supporting line is about half its size, a call-to-action chip or footer is the smallest.
- Consistent margins of roughly 8% on every side; keep text and the focal point inside that safe area.
- Contrast: text must reach at least 4.5:1 against what sits behind it. Put light text on a dark area or dark text on a light area, never over a busy part of the picture; use a solid panel or soft gradient behind text when needed.
- Colour roles stay the same from post to post: one background tone, one primary accent for emphasis, one text colour. Do not add other hues.
- Lighting and rendering stay consistent (same softness, same shadow direction, same level of detail).
- Avoid generic stock-photo clichés, handshakes, glowing brains and floating holograms unless the style notes ask for them."""

_TEXT_SPEC = """The image must carry text, so the prompt must specify it exactly:
1. HEADLINE: 3-8 words, the post's hook or takeaway condensed (use the post's own words where
   possible). Put it in double quotes, spelled exactly, in a bold, highly legible typeface.
2. SUBLINE (optional): up to 10 words that sharpen the headline, in double quotes.
3. CTA (optional): a short chip or footer line taken from the post's call to action or
   takeaway, in double quotes. Never invent offers.
Say where each text element sits, the typeface style, the text colour as a named palette colour
and the panel or area behind it that guarantees the contrast. At most three text elements and no
other lettering anywhere. Then describe the scene or concept that visualises the post's central
idea, and end with the aspect ratio that suits {label} ({ratio})."""

_NO_TEXT_SPEC = """Do not put any text in the image. Describe the concept that visualises the post's
central idea and its composition, and end with the aspect ratio that suits {label} ({ratio})."""


@dataclass
class Identity:
    """Who the image is for and how that brand looks. Empty fields are said to be unknown."""

    brand_name: str = ""
    headline: str = ""
    tone: str = ""
    page_name: str = ""
    page_about: str = ""
    audience: str = ""
    colors: list[str] = field(default_factory=list)  # hex values, page first, else brand
    visual_style: str = ""  # brand notes, then page notes
    colors_from: str = ""  # "page" | "brand" | ""


def build_prompts(
    db: Session,
    workspace_id: str,
    *,
    platform: str,
    body: str,
    media_hint: str,
    instruction: str,
    title: str = "",
    topic: str = "",
    pillar: str = "",
    audience: str = "",
    cta: str = "",
    hashtags: list[str] | None = None,
    include_text: bool = True,
    identity: Identity | None = None,
) -> tuple[str, str]:
    ident = identity or Identity()
    system, _ = build_system_prompt(db, workspace_id)
    system = system.replace(
        "You write social media content for the brand below.",
        "You write text-to-image prompts for the brand below, so its images look like one family.",
        1,
    )
    system += (
        "\n\nHARD RULES: Output only the prompt. Never depict fake client results, charts with "
        "numbers, testimonials, logos, watermarks or real people's faces. Any words in the "
        "image must come from the post itself (its hook, takeaway or call to action); never "
        "add claims, statistics, prices or promises that the post does not make."
    )
    label = RULES.get(platform, {}).get("label", platform)
    ratio = _RATIO.get(platform, "1:1")
    spec = (_TEXT_SPEC if include_text else _NO_TEXT_SPEC).format(label=label, ratio=ratio)
    words = "100-170 words" if include_text else "70-120 words"
    if ident.colors:
        palette = (
            f"Use exactly these brand colours ({ident.colors_from or 'brand'} palette): "
            + ", ".join(ident.colors)
            + ". Assign them roles (background, primary accent, text) and name each colour with "
            "its hex value in the prompt. Add no other hues except neutral white, black or grey."
        )
    else:
        palette = (
            "No brand colours are defined. Choose ONE restrained palette of three colours "
            "(background, accent, text) that fits the tone of voice, and name them with hex values."
        )
    style = ident.visual_style or "(none written: infer a restrained, modern style from the tone of voice)"
    user = f"""Write ONE ready-to-paste prompt for a text-to-image model that produces the visual
for this {label} post. It must feel like it was made by this brand for this Page, and it must
express the specific idea of the post below, not generic imagery for the industry.

BRAND: {ident.brand_name or "(unnamed)"}{f" - {ident.headline}" if ident.headline else ""}
TONE OF VOICE: {ident.tone or "(not written)"}
PAGE: {ident.page_name or "(not chosen)"}{f" - about: {ident.page_about}" if ident.page_about else ""}
AUDIENCE: {audience or ident.audience or "(brand audience)"}

COLOUR PALETTE: {palette}
VISUAL STYLE NOTES FROM THE OWNER: {style}

COMPOSITION AND HIERARCHY RULES (apply to every image):
{COMPOSITION_RULES}

POST TEXT (the full post as it will be published):
\"\"\"
{body[:8000]}
\"\"\"
Post title: {title or "(none)"}
Original topic or source the post was written from:
\"\"\"
{topic[:2000] or "(none)"}
\"\"\"
Content pillar: {pillar or "(none)"}
Call to action in the post: {cta or "(none)"}
Hashtags: {", ".join(hashtags or []) or "(none)"}
Media idea already noted by the owner: {media_hint or "(none)"}
Extra instruction: {instruction or "(none)"}

{spec}
One self-contained paragraph of {words}, in English. It must state, in this order: the concept,
the layout and hierarchy, the colours with hex values and their roles, the text treatment and
contrast, the lighting and style, and the aspect ratio. Return only the paragraph: no title line,
no markdown, no surrounding quotes."""
    return system, user


def parse(raw: str) -> str:
    text = re.sub(r"^```[a-z]*|```$", "", raw.strip(), flags=re.MULTILINE).strip()
    text = re.sub(r"^(image )?prompt\s*:\s*", "", text, flags=re.IGNORECASE)
    # Strip wrapping quotes only when the whole paragraph is quoted; inner "headline" quotes stay.
    if len(text) > 1 and text[0] == text[-1] and text[0] in "\"'`":
        text = text[1:-1]
    text = text.strip()
    if len(text) < 20:
        raise GenerationError("The AI did not return a usable image prompt. Try again.")
    return text[:2500]
