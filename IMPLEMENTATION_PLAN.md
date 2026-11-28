# IMPLEMENTATION_PLAN — BrandPilot

> **Phase order superseded by `SPEC_ALIGNMENT.md`** (spec order: Foundation, Social integrations, AI Content Studio, Media and publishing, Analytics, Engagement and leads, AI marketing automation, Revenue and optimization). Phase contents below remain the detailed task source until each phase is re-planned.

Each phase ends with a working app, tests, updated docs, and the delivery report required in `AGENTS.md`.

## Phase 0 — Project setup
- Repo layout, Docker Compose (Postgres), env templates, lint/format, CI skeleton.
- **Done when:** `docker compose up` starts backend and frontend; health check passes.

## Phase 1 — Foundation
- Auth (register, login, logout, refresh, password reset).
- Workspaces (personal, agency), workspace switcher, data isolation dependency.
- Brand profile CRUD and verified facts CRUD.
- Theme system (light/dark), app shell, base UI components.
- AI provider abstraction with Claude implementation and a test endpoint.
- **DB:** users, sessions, workspaces, brand_profiles, verified_facts, audit_log.
- **Done when:** user can log in, switch workspaces, edit profile, toggle theme, and run a test AI call using the profile.

## Phase 2 — Content Studio
- Ideas ingestion (RSS, Hacker News, Reddit via official APIs) and ideas list.
- Platform-specific generation with structured output and claim check.
- Repurposing flow, media library (upload, tags), post preview per platform.
- Calendar (month/week), draft/approval states and approval workflow.
- **DB:** content_ideas, content_items, post_variants, media_assets, variant_media, approvals.
- **Done when:** user can go from idea to approved, scheduled draft; unverified claims block auto-eligibility.

## Phase 3 — Publishing (LinkedIn and X)
- Adapter interface, LinkedIn and X adapters, token encryption, OAuth connect flow.
- Scheduler, idempotency, retries with backoff, rate-limit handling, attempt logging.
- Automation settings, pause/resume, routine auto-publish rules.
- Fallback export mode for accounts without API access.
- **DB:** social_accounts, account_tokens, publish_attempts, automation_settings.
- **Tests:** double-fire, crash mid-publish, token expiry, rate-limit.
- **Done when:** a real post publishes once to each connected platform (or is exported in fallback), with full attempt history.

## Phase 4 — Meta (Facebook Page and Instagram)
- Facebook Page adapter; Instagram adapter with media requirements and validation.
- Meta app review preparation notes (use cases, screencast checklist).
- **Done when:** publishing works for both through the same scheduler path.

## Phase 5 — Analytics
- Metrics collection jobs, raw tables, metric gap recording.
- Dashboard with "Platform metrics" and "Business KPIs" views; formulas documented and inspectable.
- Best-time suggestions based only on real data, with minimum sample-size threshold.
- **DB:** post_metrics_raw, metric_gaps, account_stats_raw, kpi_snapshots.
- **Done when:** every number on screen traces to a stored platform measurement or a documented formula.

## Phase 6 — Growth
- Engagement inbox and reply flow; lead management and pipeline; campaigns; revenue tracking.
- AI Marketing Strategist (data-grounded, lists missing metrics).
- Daily/weekly email reports.
- **DB:** interactions, interaction_replies, leads, lead_events, campaigns, revenue_entries, strategist_reports, email_reports.
- **Done when:** a post can be traced to a lead and to revenue, and reports reflect real data.

## Phase 7 — Hardening
- Security review (tokens, CSRF, rate limits), accessibility pass, performance, backup and restore procedure, production deployment, optional Redis + Celery migration.

## Dependencies and external lead times
- Start these early; they can take days to weeks: Meta app review, LinkedIn product approval, X API tier decision.
- Decide X API tier before Phase 3 (paid tier or fallback mode).

## Testing approach
Per phase: unit tests, adapter fixture tests, end-to-end happy path, regression run of previous phases, manual live-check for real APIs where credentials exist. Anything not tested against a live API is labeled "untested live" in the delivery report.

## Risks
| Risk | Mitigation |
|---|---|
| API access delays | Fallback export mode; phases ordered so value ships without approvals |
| AI inaccuracies | Verified facts store, claim check, approval rules |
| Duplicate/failed posts | Idempotency keys, attempt logs, retry-safe jobs |
| Scope growth | Phase gates; no new modules without updating this plan |

---

# Product-audit improvement phases (2026-11-28)
Source: `PRODUCT_AUDIT.md`, `PRODUCT_STRATEGY.md`, `UX_IMPROVEMENT_PLAN.md`. No schema change in these phases, so no migration.

| Phase | Scope | Depends on | Complexity | Risk | Acceptance criteria | Status |
|---|---|---|---|---|---|---|
| A1 | Plan additions: approved-not-scheduled, new leads uncontacted, `create_next` (weekly cadence, pillar gap) | existing plan builder | M | Low: read-only queries | Plan items unchanged on a clear day; new kinds appear only with matching data; links encode pillar names; tests pass | Done |
| A2 | Shared `DecisionPanel`; approve and schedule inside Studio; auto-advance | A1 not required | M | Medium: refactor of the Approvals action area | Approvals behave as before; Studio can approve, schedule, publish-now (confirmed); unsaved edits block the panel | Done |
| A3 | Studio URL prefill; launch points (plan, strategist, top posts, inbox question, empty week day) | A2 | L | Low | Brief, pillar, platform preselect; platform not connected is ignored | Done |
| A4 | Command Center rebuild; performance details collapsed; dead chart tabs removed | A1 | M | Low | All queries unchanged; empty states honest; dark and light checked | Done |
| A5 | Strategist page, navigation regroup, mobile bar, transition fix | A3 | L | Low | No route removed; `/strategist` works; build clean | Done |
| B1 | Weekly plan generator (AI proposes posts for open slots) | live AI check, A3 | M | Medium: model quality, token cost | Output uses ideas rules (facts, no invented claims); nothing saved until the user picks | Planned |
| B2 | Campaigns + revenue entries | schema design | H | High: attribution claims | Posts traceable to leads and revenue with caveats | Planned |
| B3 | Content intelligence (hook/CTA/readability/hashtag checks) | B1 learnings | M | Medium | Checks are rule-based or clearly labelled AI; no invented benchmarks | Planned |
| B4 | Bulk edit and bulk schedule | A2 proven in use | M | Low | One confirmation per batch, per-item results shown | Planned |

Risks carried: AI-dependent features (ideas, strategist, reply suggestions) remain untested against a live model; no platform call was exercised in this pass.
