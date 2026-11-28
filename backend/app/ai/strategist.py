"""AI strategist: prompt building and strict validation.

The model only sees a bundle of measured values, each with an id. Every recommendation must
cite ids from that bundle. The server drops anything that cites nothing real and resolves the
cited values itself, so a number on screen can never be one the model made up."""

import json
import re

from app.ai.generation import GenerationError

PROMPT_VERSION = "strategist-v1"
MIN_MEASURED_POSTS = 5
CAUSAL_RE = re.compile(
    r"\b(caused|causes|led to|leads to|because of|resulted in|results in|drove|drives|"
    r"due to|thanks to|is responsible for)\b",
    re.I,
)
TYPES = ("observation", "correlation", "experiment")
CONFIDENCE = ("low", "medium", "high")

SYSTEM = (
    "You are a careful social media analyst for one brand. You receive MEASURED DATA, each "
    "line with an id. Rules:\n"
    "- Use only the data given. Never invent numbers, benchmarks, competitor figures or "
    "industry averages.\n"
    "- Every recommendation must list the ids of the data lines it rests on in `evidence`.\n"
    "- Describe patterns as associations. Never say a content type caused a result, lead or "
    "sale. Use type 'correlation' for patterns, 'observation' for plain facts, and "
    "'experiment' for something to test next.\n"
    "- Say when the sample is small. Prefer low or medium confidence.\n"
    "- Lines marked UNAVAILABLE are missing; do not guess them. If missing data limits a "
    "recommendation, say so in its rationale.\n"
    "- Give at most 5 specific, actionable recommendations."
)


def build_prompt(bundle: dict[str, dict], brand: str) -> str:
    lines = []
    for mid, m in bundle.items():
        if m["value"] is None:
            lines.append(f"{mid} | {m['label']} | UNAVAILABLE ({m['note']})")
        else:
            cov = f" | coverage: {m['coverage']}" if m.get("coverage") else ""
            lines.append(f"{mid} | {m['label']} | {m['value']}{cov}")
    return f"""Brand context:
{brand}

MEASURED DATA (id | label | value):
{chr(10).join(lines)}

Return ONLY a JSON object:
{{"summary": "2-3 sentences on what the data shows, with its limits",
 "recommendations": [{{"action": "what to do", "rationale": "why, citing the numbers as shown",
   "type": "observation|correlation|experiment", "confidence": "low|medium|high",
   "evidence": ["ids from the data above"]}}]}}"""


def parse(raw: str) -> dict:
    raw = re.sub(r"^```(?:json)?|```$", "", raw.strip(), flags=re.MULTILINE).strip()
    a, b = raw.find("{"), raw.rfind("}")
    if a < 0 or b <= a:
        raise GenerationError("The AI did not return an analysis. Try again.")
    try:
        data = json.loads(raw[a : b + 1])
    except json.JSONDecodeError as exc:
        raise GenerationError("The AI returned a malformed analysis. Try again.") from exc
    if not isinstance(data, dict):
        raise GenerationError("The AI returned an unexpected shape. Try again.")
    return data


def validate(
    data: dict, bundle: dict[str, dict], measured_posts: int
) -> tuple[str, list[dict], int]:
    """Returns (summary, recommendations, dropped). Cited values come from the bundle."""
    recs, dropped = [], 0
    for r in data.get("recommendations") or []:
        if not isinstance(r, dict):
            dropped += 1
            continue
        action = str(r.get("action") or "").strip()
        why = str(r.get("rationale") or "").strip()
        ids = [i for i in (r.get("evidence") or []) if isinstance(i, str) and i in bundle]
        if not action or not ids:
            dropped += 1  # a recommendation with no real evidence is not shown
            continue
        kind = r.get("type") if r.get("type") in TYPES else "correlation"
        conf = r.get("confidence") if r.get("confidence") in CONFIDENCE else "low"
        if measured_posts < 15 and conf == "high":
            conf = "medium"  # a small sample never earns high confidence
        recs.append(
            {
                "action": action[:300],
                "rationale": why[:600],
                "type": kind,
                "confidence": conf,
                "causal_language": bool(CAUSAL_RE.search(action + " " + why)),
                "evidence": [
                    {
                        "id": i,
                        "label": bundle[i]["label"],
                        "value": bundle[i]["value"],
                        "coverage": bundle[i].get("coverage"),
                    }
                    for i in dict.fromkeys(ids)
                ],
            }
        )
    summary = str(data.get("summary") or "").strip()[:800]
    if not recs:
        raise GenerationError(
            "The AI returned no recommendation backed by your data. Nothing was saved."
        )
    return summary, recs[:5], dropped
