"""A dedicated text-to-image prompt for one finished post version.

Separate from draft generation on purpose: the model may omit the field when it writes many
things at once, and older drafts never had one. This call does one job and cannot touch the
post text.
"""

import re

from sqlalchemy.orm import Session

from app.ai.context import build_system_prompt
from app.ai.generation import GenerationError
from app.ai.platforms import RULES

PROMPT_VERSION = "image-prompt-v2"

_RATIO = {
    "linkedin": "16:9 or 1:1",
    "x": "16:9",
    "facebook": "1:1 or 4:5",
    "instagram": "4:5 (or 9:16 for Reels and Stories)",
}

_TEXT_SPEC = """The image must carry text, so the prompt must specify it exactly:
1. HEADLINE: 3-8 words, the post's hook or takeaway condensed (use the post's own words where
   possible). Put it in double quotes, spelled exactly, in a bold, highly legible typeface.
2. SUBLINE (optional): up to 10 words that sharpen the headline, in double quotes.
3. CTA (optional): a short chip or footer line taken from the post's call to action or
   takeaway, in double quotes. Never invent offers.
Describe where each text element sits (for example headline top-left over a calm area), the
typeface style, the text colour and the contrast against the background so it stays readable.
At most three text elements and no other lettering anywhere. Then describe the scene or
concept that visualises the post's central idea, the art style, lighting, colour palette and
mood, and end with the aspect ratio that suits {label} ({ratio})."""

_NO_TEXT_SPEC = """Do not put any text in the image. Describe the concept that visualises the post's
central idea, the composition, art style, lighting, colour palette and mood, and end with the
aspect ratio that suits {label} ({ratio})."""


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
) -> tuple[str, str]:
    system, _ = build_system_prompt(db, workspace_id)
    system = system.replace(
        "You write social media content for the brand below.",
        "You write text-to-image prompts for the brand below.",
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
    words = "70-130 words" if include_text else "40-90 words"
    user = f"""Write ONE ready-to-paste prompt for a text-to-image model that produces the visual
for this {label} post. Base it on the specific subject, ideas and mood of the post text
below, not on generic imagery for the industry.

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
Target audience: {audience or "(brand audience)"}
Call to action in the post: {cta or "(none)"}
Hashtags: {", ".join(hashtags or []) or "(none)"}
Media idea already noted by the owner: {media_hint or "(none)"}
Extra instruction: {instruction or "(none)"}

{spec}
One self-contained paragraph of {words}, in English. Return only the paragraph: no title line,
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
    return text[:2000]
