# AGENTS.md — BrandPilot Working Rules

Instructions for any AI coding agent (Claude Code, etc.) working on this repo. Read this file first, then `TASK_TRACKER.md`.

## Project
BrandPilot is a personal AI-powered social media marketing and client acquisition platform. It manages two independent brand workspaces: the personal brand (Muhammad Ibrar) and a future, configurable agency brand. See `PRD.md`.

## Stack
- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: FastAPI (Python 3.11+)
- Database: PostgreSQL (SQLite allowed for local dev only)
- Background jobs: lightweight scheduler first (APScheduler); Redis + Celery when volume requires it. Code must be structured so the swap is a config change.
- AI: provider abstraction (Claude default; interface supports others)

## Workflow for every phase
1. Review the relevant existing code.
2. Identify dependencies and integration requirements.
3. Define database changes (update `DATABASE_SCHEMA.md` and add a migration).
4. Plan backend APIs and frontend components.
5. Implement end-to-end (DB, API, UI).
6. Add validation and error handling.
7. Test real integrations where credentials exist; otherwise mark as untested.
8. Verify existing features still work.
9. Update `TASK_TRACKER.md` and affected docs.

## Hard rules
- Keep platform integrations in isolated adapters under `backend/app/integrations/<platform>/` behind one `PlatformAdapter` interface.
- Keep credentials and social tokens on the backend only, encrypted at rest. Never send tokens to the frontend. Never log secrets.
- Use official platform APIs only. No scraping, no unofficial endpoints.
- No decorative screens. Every button must do something or be absent.
- No hardcoded analytics as production data. Unavailable metrics display as "Unavailable", never zero or invented.
- Separate raw platform metrics from normalized business KPIs.
- Do not add dependencies or rewrite working modules without stating the reason in the change report.

## Automation safety rules (non-negotiable)
- Routine content may auto-publish only after the user enabled it for that workspace and platform.
- Important content always requires explicit approval.
- Never auto-publish sensitive or unverified claims.
- Never automate fake engagement, spam, or unsolicited messages.
- Respect API permissions and rate limits.
- Prevent duplicate publishing (idempotency key per post per platform).
- Log every publishing attempt, success or failure.
- Provide global and per-platform pause/resume.
- All background tasks must be retry-safe.

## AI rules
- Every prompt includes the active workspace's brand profile (identity, services, audience, tone, pillars) and relevant performance history.
- Generate platform-specific content, never one post copy-pasted everywhere.
- Factual claims must come from the verified facts store (`verified_facts` table). If a claim is not verified, write without it or flag it for review.
- Recommendations cite the actual metrics used and name missing metrics.
- Never claim a content type caused a conversion without attribution evidence; label correlations as correlations.
- Never invent client results, metrics, testimonials, experiences, certifications or achievements.
- Track AI token usage and cost per call.

## Code conventions
- TypeScript strict mode; no `any` without a comment.
- Python: type hints, Pydantic models for all request/response bodies.
- Reusable UI components in `frontend/src/components/ui`.
- Tests alongside features; adapters tested against recorded fixtures plus a manual live-check script.

## Delivery report (end of every phase)
Completed functionality, files changed, database changes, API integrations, tests performed, known limitations, remaining tasks.
