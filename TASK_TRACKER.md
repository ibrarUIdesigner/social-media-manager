# TASK_TRACKER — BrandPilot

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked
Update this file at the end of every work session. Newest delivery report goes at the bottom.

## Phase 0 — Setup
- [x] Create repo layout (frontend/, backend/)
- [!] Docker Compose with Postgres (Docker not installed on dev machine; SQLite used locally. Needs psycopg driver + compose file)
- [x] Env templates (.env.example) for backend and frontend
- [x] Lint/format config (ESLint, Prettier, Ruff)
- [x] CI skeleton (lint + tests)
- [x] Health check endpoint

## Phase 1 — Foundation
- [x] Alembic setup and first migration
- [x] Auth: register, login, logout, refresh rotation, password reset
- [x] Workspace model and isolation dependency
- [x] Workspace switcher (personal / agency)
- [x] Brand profile API and UI (seed from Muhammad Ibrar headline, user confirms)
- [x] Verified facts API and UI
- [x] Theme system, light and dark, no flash on load
- [x] App shell: sidebar, top bar, mobile tab bar
- [~] Base UI components (built: Button, Input, Textarea, TagInput, Card, Badge, Modal, ConfirmDialog, Toast, Tooltip, Skeleton, EmptyState, ErrorState, MetricCard; remaining: Tabs, Select, Table, DatePicker, PostPreview)
- [x] AI provider interface and Claude implementation
- [x] Prompt context builder (profile + pillars + facts)
- [x] Audit log
- [x] Phase 1 tests and delivery report

## Phase 2 — Content Studio
- [ ] Ideas sources config and ingestion job
- [ ] Ideas list with scoring and dismiss/use actions
- [ ] Platform-specific generation (structured output)
- [ ] Claim check against verified facts
- [ ] Repurposing flow
- [ ] Media library (upload, tags, alt text)
- [ ] Per-platform post preview component
- [ ] Calendar (month/week, drag to reschedule)
- [ ] Approval workflow and statuses
- [ ] Phase 2 tests and delivery report

## Phase 3 — Publishing (LinkedIn, X)
- [ ] Decide X API tier (paid vs fallback)
- [ ] Apply for LinkedIn product access
- [ ] PlatformAdapter interface
- [ ] Token encryption service
- [ ] LinkedIn OAuth + publish adapter
- [ ] X OAuth + publish adapter
- [ ] Fallback export mode
- [ ] Scheduler with persisted jobs
- [ ] Idempotency and duplicate prevention
- [ ] Retry/backoff and rate-limit handling
- [ ] publish_attempts logging and history UI
- [ ] Automation settings UI, pause/resume
- [ ] Routine auto-publish rules
- [ ] Failure scenario tests (double-fire, crash, expiry, rate limit)
- [ ] Phase 3 delivery report

## Phase 4 — Meta
- [ ] Create Meta app and prepare review materials
- [ ] Facebook Page adapter
- [ ] Instagram adapter (media validation)
- [ ] Live publish verification
- [ ] Phase 4 delivery report

## Phase 5 — Analytics
- [ ] Metrics collection jobs (1h / 24h / 7d, daily account stats)
- [ ] Raw metric tables and metric_gaps recording
- [ ] Platform metrics dashboard with "Unavailable" states
- [ ] KPI formulas documented and implemented
- [ ] Business KPIs dashboard with inspectable inputs
- [ ] Best-time suggestions with sample-size threshold
- [ ] Phase 5 delivery report

## Phase 6 — Growth
- [ ] Interactions sync and engagement inbox
- [ ] Reply flow (user-sent, AI-assisted)
- [ ] Lead pipeline and events
- [ ] Campaigns
- [ ] Revenue tracking and attribution
- [ ] AI Marketing Strategist (grounded, lists missing metrics)
- [ ] Email reports (daily, weekly)
- [ ] Phase 6 delivery report

## Phase 7 — Hardening
- [ ] Security review
- [ ] Accessibility pass
- [ ] Performance pass
- [ ] Backup/restore procedure
- [ ] Production deployment
- [ ] Optional Redis + Celery migration

## External blockers / lead-time items
- [ ] Meta app review submitted
- [ ] LinkedIn product approval submitted
- [ ] X API tier decided
- [ ] Domain with HTTPS for OAuth callbacks

## Open questions
- Confirm the personal services list and content pillars (starter values are in PRD.md).
- Agency brand name and services (can wait until the agency workspace is created).
- Preferred email provider for reports.

## Delivery reports
### Phase 0-1 (Foundation)
**Completed:** FastAPI backend (argon2 auth, JWT httpOnly cookie + CSRF double-submit, refresh rotation with reuse detection, password reset, auth rate limiting); workspace isolation dependency; brand profile and verified facts CRUD; audit log; AI provider abstraction (Claude) with prompt context builder and `/api/ai/test`; React app shell with command palette, workspace switcher, theme system, Home setup checklist, Brand profile with live preview, Facts, AI playground, Activity log, Roadmap.
**Files:** `backend/app/**`, `backend/alembic/versions/0001_phase_1_foundation.py`, `backend/tests/**`, `frontend/src/**`, `.github/workflows/ci.yml`, `README.md`.
**DB changes:** migration 0001 (users, refresh_tokens, password_reset_tokens, workspaces, brand_profiles, verified_facts, audit_log). Added `password_reset_tokens` and `brand_profiles.is_confirmed` (documented in DATABASE_SCHEMA.md). Upgrade/downgrade verified on SQLite.
**Integrations:** Anthropic SDK via `ClaudeProvider` - **untested live** (no API key used; unconfigured path tested).
**Tests:** backend 12 pytest (auth, CSRF, rotation/reuse, isolation, facts+audit, profile confirm, AI unconfigured, prompt context, reset flow); frontend 3 vitest; manual browser check of register, Home, command palette, dark theme, profile confirm.
**Dependency notes:** framer-motion added for the requested interactive UI. React Hook Form + Zod from TECH_SPEC not added yet; forms use controlled inputs plus server-side Pydantic validation.
**Known limitations:** Docker Compose/Postgres not done; password-reset email not sent (link printed to console only when `DEV_PRINT_RESET_LINKS=true`); in-memory rate limiter (single process); no frontend e2e tests; password-reset and agency flows tested via API only.
**Remaining:** Phase 2 onward; open questions in this file (services/pillars confirmation, email provider).
