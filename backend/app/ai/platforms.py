"""Per-platform content rules. Platforms are never assumed to support the same format.
Limits are the documented standard-account values; verify against current platform docs."""

from typing import TypedDict


class PlatformRule(TypedDict):
    label: str
    max_chars: int  # per post (X thread: per part)
    thread: bool
    max_hashtags: int
    ideal_hashtags: str
    media_required: bool
    style: str
    cta_style: str
    media_format: str
    ideal_length: str


RULES: dict[str, PlatformRule] = {
    "linkedin": {
        "label": "LinkedIn",
        "max_chars": 3000,
        "thread": False,
        "max_hashtags": 5,
        "ideal_hashtags": "3 to 5",
        "media_required": False,
        "style": (
            "Professional and detailed. Strong first line (only the first ~2 lines show before "
            "'see more'). Short paragraphs, practical structure, a specific lesson or steps."
        ),
        "cta_style": "Soft: invite comments or a conversation, no hard sell.",
        "media_format": "Optional single image or document carousel (PDF).",
        "ideal_length": "900 to 1500 characters",
    },
    "x": {
        "label": "X",
        "max_chars": 280,
        "thread": True,
        "max_hashtags": 2,
        "ideal_hashtags": "0 to 2",
        "media_required": False,
        "style": (
            "Punchy and concrete. One idea per post. For multi-step ideas write a thread of "
            "3 to 7 posts; every post must be 280 characters or fewer."
        ),
        "cta_style": "Last post may invite replies or a follow.",
        "media_format": "Optional image; threads work without media.",
        "ideal_length": "Single post up to 280 characters, or a thread",
    },
    "facebook": {
        "label": "Facebook Page",
        "max_chars": 63206,
        "thread": False,
        "max_hashtags": 3,
        "ideal_hashtags": "0 to 3",
        "media_required": False,
        "style": (
            "Conversational and educational. Plain language, one clear takeaway, "
            "end with a discussion question."
        ),
        "cta_style": "Ask a question to start a discussion.",
        "media_format": "Image, link preview or short video recommended.",
        "ideal_length": "100 to 500 characters",
    },
    "instagram": {
        "label": "Instagram",
        "max_chars": 2200,
        "thread": False,
        "max_hashtags": 30,
        "ideal_hashtags": "5 to 10",
        "media_required": True,
        "style": (
            "Visual-first caption that supports the media. Hook in the first line. "
            "Describe a carousel as slide-by-slide steps in media_suggestion."
        ),
        "cta_style": "Save, share or comment prompt.",
        "media_format": "Required: image, carousel (up to 10 slides) or Reel.",
        "ideal_length": "150 to 800 characters",
    },
}


def validate(
    platform: str, body: str, hashtags: list[str], media_attached: bool = False
) -> list[str]:
    """Return human-readable problems. Never truncates or rewrites content silently."""
    r = RULES[platform]
    problems: list[str] = []
    parts = [p.strip() for p in body.split("\n---\n")] if r["thread"] else [body]
    for i, part in enumerate(parts, 1):
        if len(part) > r["max_chars"]:
            where = f"Post {i} of thread" if len(parts) > 1 else "Text"
            problems.append(
                f"{where} is {len(part) - r['max_chars']} characters over "
                f"the {r['max_chars']} limit."
            )
    if not body.strip():
        problems.append("Text is empty.")
    if len(hashtags) > r["max_hashtags"]:
        problems.append(
            f"{len(hashtags)} hashtags; {r['label']} works best with {r['ideal_hashtags']}."
        )
    if r["media_required"] and not media_attached:
        problems.append(f"{r['label']} posts need an image or video before publishing.")
    return problems
