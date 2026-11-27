# TASK_TRACKER — BrandPilot

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked
Update this file at the end of every work session. Newest delivery report goes at the bottom.

## Phase 0 — Setup
- [ ] Create repo layout (frontend/, backend/)
- [ ] Docker Compose with Postgres
- [ ] Env templates (.env.example) for backend and frontend
- [ ] Lint/format config (ESLint, Prettier, Ruff)
- [ ] CI skeleton (lint + tests)
- [ ] Health check endpoint

## Phase 1 — Foundation
- [ ] Alembic setup and first migration
- [ ] Auth: register, login, logout, refresh rotation, password reset
- [ ] Workspace model and isolation dependency
- [ ] Workspace switcher (personal / agency)
- [ ] Brand profile API and UI (seed from Muhammad Ibrar headline, user confirms)
- [ ] Verified facts API and UI
- [ ] Theme system, light and dark, no flash on load
- [ ] App shell: sidebar, top bar, mobile tab bar
- [ ] Base UI components (see DESIGN.md section 6)
- [ ] AI provider interface and Claude implementation
- [ ] Prompt context builder (profile + pillars + facts)
- [ ] Audit log
- [ ] Phase 1 tests and delivery report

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
_None yet._
