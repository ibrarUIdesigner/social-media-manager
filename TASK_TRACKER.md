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

## Phase 2 (spec order) — Social integrations (see SPEC_ALIGNMENT.md)
- [x] PlatformAdapter interface (connection + health; publish/metrics/comments added in later phases)
- [x] Token encryption service (AES-GCM)
- [x] OAuth connect flow (state single-use, PKCE for X, state bound to user + workspace)
- [x] LinkedIn adapter (OAuth, profile, health) - untested live
- [x] X adapter (OAuth2 PKCE, refresh, health) - untested live
- [x] Facebook Page adapter (one account per Page, Page tokens) - untested live
- [x] Instagram adapter (Business/Creator via linked Page) - untested live
- [x] Account health check, disconnect (deletes credentials), remove, fallback mode
- [x] Accounts UI and live dashboard platform status
- [ ] Live verification per platform (needs developer apps and credentials)
- [ ] Meta app review submitted; LinkedIn product approval; X API tier decision
- [ ] Scheduled background health checks (needs scheduler, Phase 4)
- [ ] Token-expiry in-app notification (needs notifications, Phase 7)

### Phase 2 delivery report
**Completed:** adapters and OAuth flow for LinkedIn, X, Facebook Pages, Instagram; encrypted token storage; health check; disconnect; fallback mode; Accounts UI.
**Files:** `backend/app/integrations/**`, `backend/app/services/accounts.py`, `backend/app/api/accounts.py`, `backend/app/core/crypto.py`, `backend/alembic/versions/0002_*`, `backend/tests/test_accounts.py`, `frontend/src/features/accounts/**`.
**DB:** migration 0002 (social_accounts, account_tokens, oauth_states); upgrade/downgrade verified.
**Dependencies added:** `cryptography` (AES-GCM for tokens at rest).
**Tests:** 13 new backend tests with httpx.MockTransport fixtures (25 total pass): encryption, PKCE verifier/challenge match, single-use and cross-user/platform state rejection, per-Page accounts, tokens never in API/audit output, expiry and 401 handling, disconnect deletes credentials, isolation, fallback. Browser check of Accounts page and fallback flow.
**UNTESTED LIVE:** all four adapters. Endpoint URLs, scopes and response shapes follow the platforms' public docs as recalled and are exercised only against fixtures; confirm each with real credentials before relying on them. Meta Graph version is configurable (`META_GRAPH_VERSION`).
**Known limitations:** no publish/metrics/comments yet; health checks run on demand only; Meta tokens (about 60 days) cannot be renewed silently, the user reconnects; LinkedIn refresh tokens only for approved partners; X API tier is detected as "unknown".

## Phase 3 (spec order) — AI Content Studio
- [x] Brand context in every generation (profile, pillars, active verified facts with ids)
- [x] Platform rules (limits, hashtags, CTA, media, thread support) and non-destructive validation
- [x] Generation: one topic to N platform-specific drafts, strict JSON parsing, nothing saved on bad output
- [x] Repurposing mode (source text adapted natively per platform)
- [x] Claim check against verified facts (fact ids validated server-side; hallucinated ids are unverified)
- [x] Three-tier classification (routine / important / sensitive), banned topics, unbacked figures, duplicate protection
- [x] Draft management: list/filter, edit (re-runs checks, never auto-approves), regenerate, delete, copy for manual posting
- [x] AI usage tracking (tokens always; cost only if prices configured)
- [x] Studio, Drafts and per-platform preview UI
- [ ] Live test against the real Claude model (needs ANTHROPIC_API_KEY) - untested live
- [ ] Media attachment (media library, next phase), approval actions and scheduling (Media and publishing phase)
- [ ] Content ideas feed (RSS/HN/Reddit) and daily planning (automation phase)

### Phase 3 delivery report
**Completed:** Content Studio backend and UI as listed above.
**Files:** `backend/app/ai/{platforms,generation}.py`, `backend/app/services/studio.py`, `backend/app/api/studio.py`, `backend/app/schemas/studio.py`, `backend/alembic/versions/0003_*`, `backend/tests/test_studio.py`, `frontend/src/features/studio/**`, `frontend/src/features/playground/UsageCard.tsx`.
**DB:** migration 0003 (content_items, post_variants, ai_usage); reversible, verified. Also `UTCDateTime` column type so API times are always UTC-marked.
**Tests:** 23 new backend tests with a scripted fake AI provider (48 total pass): prompt carries brand context and only active facts, per-platform limits and thread parts, claim verification and hallucinated fact ids, unbacked figures, banned topics, edit re-classification, deactivated fact, AI unavailable and malformed output (nothing saved, usage logged), missing platform, repurpose prompt, duplicate flag, regenerate, usage and cost-unavailable, filters, isolation, delete guard, UTC timestamps. Browser check of Drafts and Studio with a draft set seeded through the real service using the fake provider.
**Bugs fixed during verification:** session refresh was skipped for `/auth/me`, sending users to login after the 30-minute access token expired; naive SQLite datetimes made times show hours off in the browser.
**UNTESTED LIVE:** the Claude call and the real model's JSON compliance. The parser rejects bad output instead of guessing; prompt wording may need tuning against real responses.
**Known limitations:** claim detection relies on the model listing its claims plus heuristics (figures, promo and sensitive wording); a claim phrased without numbers or keywords and not listed by the model can slip past, so the approval rules remain the safety net. Edited text keeps the original claim list. Instagram drafts always show "needs media" until the media library exists. Platform character limits are the documented standard values; verify against current docs. Cost needs `AI_PRICE_INPUT_PER_MTOK` / `AI_PRICE_OUTPUT_PER_MTOK`.

## Phase 4 (spec order) — Media and Publishing
- [x] Media library: upload, content sniffing, dimensions from headers, MP4 duration, categories, tags, alt text, search/filter, authenticated file route
- [x] Per-platform media checks (Instagram JPEG-only, aspect ratio, public URL; X image upload unsupported; one image per post; video unsupported)
- [x] Approval workflow (approve with acknowledgement of flags, reject, withdraw), approvals recorded
- [x] Scheduling and immediate publish (explicit confirmation in UI), cancel, reopen, manual retry, mark-as-published for fallback accounts
- [x] Publisher: atomic claim, idempotency, never republish a stored post id, attempt log for every try, retries with backoff (default 3, configurable), rate-limit and 401 handling, thread resume, quiet hours, daily limit
- [x] Pause/resume for the workspace (starts paused) and per platform; held posts are never lost
- [x] Crash recovery: interrupted posts become failed and require explicit confirmation to retry
- [x] APScheduler worker (30 s tick), plain-ID job functions so a Celery move is wiring only
- [x] Adapter publish methods: LinkedIn (text + image), X (post + thread), Facebook Page (text + photo), Instagram (container flow) - untested live
- [x] Calendar month/week/day, platform filter, drag-and-drop rescheduling, ready-to-schedule tray
- [x] Publishing page (queue, history, pause controls) and live Running/Paused status pill
- [x] Dashboard publishing-frequency chart from real publishing history
- [ ] Live verification of every adapter publish call (needs credentials and approvals)
- [ ] Video publishing, multi-image/carousel, X image upload, LinkedIn/Facebook video
- [ ] Video thumbnails (needs ffmpeg), AI image generation (needs a provider decision)
- [ ] Routine auto-publish rules and the daily automation routine (automation phase)
- [ ] In-app notifications for failures and expired tokens (notifications are in a later phase)
- [ ] Cross-workspace calendar view

### Phase 4 delivery report
**Completed:** everything checked above.
**Files:** `backend/app/services/{media,publishing}.py`, `backend/app/workers/scheduler.py`, `backend/app/api/{publishing,serializers}.py`, `backend/app/schemas/publishing.py`, adapter `publish` methods, `backend/alembic/versions/0004_*`, `backend/tests/test_publishing.py`, `frontend/src/features/{media,approvals,publishing,calendar}/**`.
**DB:** migration 0004 (media_assets, variant_media, approvals, publish_attempts, automation_settings, and publishing columns on post_variants). Verified upgrade, downgrade, upgrade and `alembic check` on a fresh database. Publish attempts are never deleted; content with history cannot be deleted.
**Dependencies added:** `python-multipart` (file uploads), `apscheduler` (lightweight scheduler per AGENTS.md).
**Tests:** 33 new backend tests (81 total pass) with MockTransport platform fixtures: header parsing for PNG/JPEG/GIF/WebP/MP4, type sniffing and rejection, media isolation, approval gating and flag acknowledgement, schedule validation, edit/media change resets approval, publish exactly once, double-fire race logged as `skipped`, stored post id blocks republish, transient retry with backoff then success, retries exhausted, permanent and 401 handling, 429 Retry-After, default-paused and per-platform pause with resume, quiet hours, daily limit, thread resume without reposting, unexpected error not retried, crash recovery and confirmed retry, Facebook photo, Instagram container flow, LinkedIn image upload, public media gating, manual publish, calendar/queue/history, scheduler wiring. Browser checks: Approvals, Publishing, Calendar, drag-and-drop reschedule (real drag events), Media thumbnails.
**UNTESTED LIVE:** all publish calls (LinkedIn Posts API version header and little-text escaping, X v2 tweets, Facebook feed/photos, Instagram container flow). Hashtag handling inside LinkedIn commentary is the least certain.
**Known limitations:** one image per post; no video, carousel or X image upload; Instagram needs `PUBLIC_MEDIA_BASE_URL` (a public HTTPS address) and serves the image through an unguessable-token URL; media stored on local disk; the scheduler runs inside the API process (one instance); a crash mid-publish is never auto-retried because the platform state cannot be proven, so the user confirms; times show in the browser's time zone while quiet hours and daily limits use the workspace time zone.
**Bugs found and fixed while verifying:** autogenerated migration referenced an app class (made plain SQLAlchemy types); test and UI label for the final failed attempt.

## Phase 5 (spec order) — Analytics
- [x] Adapter metric fetchers: X (followers, post public metrics), Facebook (followers, engagement, per-metric insights), Instagram (followers, likes/comments, per-metric insights), LinkedIn (declared Unavailable: permission, no restricted calls) - untested live
- [x] Raw storage: `post_metrics_raw`, `account_stats_raw` (every capture kept), `metric_gaps` with reasons (permission / tier / unsupported / not_yet_available); a missing metric is never stored as zero
- [x] Capture schedule: checkpoints 1 h, 24 h, 7 d, 30 d after publishing; account stats at most daily; manual "Sync now" deduplicated within 10 minutes; rate limits and 401 handled; APScheduler job every 3 hours (`ANALYTICS_INTERVAL_MINUTES`)
- [x] Normalized KPIs (formula version v1) with formula, inputs, coverage ("N of M posts") and reason when null; stored daily as `kpi_snapshots`
- [x] Impressions, reach and views kept as separate measurements; engagement rate per impression and per reach are separate KPIs
- [x] Content ranking by 11 selectable metrics (missing values listed last, unranked)
- [x] Platform comparison with per-platform metric definitions
- [x] Best-time suggestions with minimum sample sizes (15 posts total, 5 per slot) and an association-not-causation caveat
- [x] Analytics page (Platform metrics vs Business KPIs, "How is this calculated?" with history) and live dashboard (KPIs, follower / reach / engagement charts, top posts, freshness)
- [ ] Live verification of every metric endpoint (needs credentials; LinkedIn needs separate analytics approval)
- [ ] Profile visits, website clicks and account-level insights (not collected yet; shown Unavailable)
- [ ] Business outcomes (enquiries, leads, clients, revenue) come from Phase 6 and 8
- [ ] Per-day post metric trend lines per post (history is stored; only latest values are charted)

### Phase 5 delivery report
**Completed:** everything checked above.
**Files:** `backend/app/services/analytics.py`, `backend/app/api/analytics.py`, adapter `fetch_account_stats` / `fetch_post_metrics`, scheduler `analytics_tick`, `backend/alembic/versions/0005_*`, `backend/tests/test_analytics.py`, `frontend/src/features/analytics/**`, dashboard wiring.
**DB:** migration 0005 (post_metrics_raw, account_stats_raw, metric_gaps, kpi_snapshots). Verified upgrade, downgrade, upgrade and `alembic check`.
**Tests:** 20 new backend tests (101 total pass): only returned metrics stored, reasons recorded per platform, no zero for unavailable metrics (the one real zero is Facebook shares, documented), X tier 403, 429 rate limit respected, 401 expires the account, manual posts excluded, checkpoint capture without duplicates and history retained, forced-sync dedupe, sync not blocked by the publishing pause, KPI arithmetic with impressions/reach/views never mixed, null-with-reason KPIs, followers gained needs two snapshots 20 h apart, series and comparison, daily KPI snapshots, ranking with missing last and sort validation, best-time minimums and slot threshold, scheduler job, isolation and auth. Browser checks of Analytics (both tabs, ranking, KPI math) and the dashboard charts using scripted platform responses.
**UNTESTED LIVE:** all metric calls. The Meta insight metric names are the most likely to need adjusting, because Meta retires them; each is requested individually so one retired metric cannot hide the others, and it shows as Unavailable (unsupported) with a reason. Facebook `shares` absent from the response is treated as 0, per Meta's behaviour.
**Known limitations:** LinkedIn analytics need separate approval so every LinkedIn metric is Unavailable until then; X metrics depend on the API tier and thread measurements cover only the opening post; Instagram has no impressions for newer media (views and reach instead); engagement rate is a per-post mean, so posts with very different reach weigh equally; followers gained needs history, so it appears after two days of syncing; the 30-day KPI window is what is snapshotted.

## Phase 6 (spec order) — Engagement and leads
- [x] Adapter inbox methods: `fetch_inbox` (Facebook and Instagram comments on posts published through BrandPilot, X mentions, LinkedIn declared Unavailable: permission) and `reply` (Facebook, Instagram, X). Untested live
- [x] Inbox sync (every 30 min via `INBOX_INTERVAL_MINUTES`, plus Sync now): de-duplicated, own replies skipped, replies to comments inherit the post, cursor per account, 401 expires the account, 429 is waited out, missing permission recorded with the missing scope and no call made
- [x] Per-account sync status with reason (needs permission / refused / tier / error), shown in the Inbox
- [x] Manual log for DMs, emails and platforms no API shows; manual items are answered by hand and marked sent
- [x] Rule-based classification (enquiry, question, complaint, praise, spam, other) labelled as a guess, user can correct it; serious topics (legal, refund, fraud) flagged for personal handling; spam never gets a draft
- [x] AI reply suggestions: brand profile and verified facts in every prompt, the message passed as untrusted quoted data, strict JSON parsing, claim check, price/promise/link/banned-topic flags, "needs your judgment" escape hatch, token usage tracked
- [x] Replies never send without approval of that exact text; flags must be acknowledged; edits reset approval; atomic claim, stored reply id never resent, hourly per-account cap (`REPLY_HOURLY_LIMIT`), unknown outcomes (timeouts, 5xx) require a confirmed retry, every attempt audited
- [x] Lead pipeline (new, contacted, qualified, proposal, won, lost): created only by the user, de-duplicated per person, append-only history, lost needs a reason, follow-up dates and due list
- [x] Attribution: first recorded interaction (recorded), what you tell us (self-reported) or unknown; report by platform, first contact, post and pillar with a standing association-not-cause caveat
- [x] Business KPIs (new enquiries, qualified leads, clients acquired, revenue attributed) with formulas and coverage; Unavailable until anything is tracked; revenue counts only won leads with a source and a value you entered, never mixes currencies
- [x] Funnel rates always show numerator and denominator; ranked posts show leads per post
- [x] Inbox and Leads pages, dashboard north-star tiles and Analytics business tab wired to real lead data
- [ ] Live verification of comment reads and replies on every platform (needs developer apps; Meta needs `pages_manage_engagement` and `instagram_manage_comments` approved; LinkedIn needs Community Management API; X needs a tier with mentions)
- [ ] Direct message APIs (Messenger, Instagram DMs, X DMs) are not integrated; DMs are logged by hand
- [ ] Webhooks for instant delivery (need public HTTPS); sync is polling
- [ ] Revenue entries, campaigns and invoices (Phase 8)
- [ ] Notifications for new high-priority messages and due follow-ups (Phase 7)

### Phase 6 delivery report
**Completed:** everything checked above.
**Files:** `backend/app/services/inbox.py`, `backend/app/services/leads.py`, `backend/app/ai/replies.py`, `backend/app/api/inbox.py`, `backend/app/api/leads.py`, `backend/app/schemas/engagement.py`, adapter `fetch_inbox` / `reply`, scheduler `inbox_tick`, `backend/alembic/versions/0006_*`, `backend/tests/test_engagement.py`, `frontend/src/features/{inbox,leads,engagement}/**`, dashboard and Analytics wiring.
**DB:** migration 0006 (inbox_sync_state, inbox_items, replies, leads, lead_events). Verified upgrade, downgrade, upgrade and `alembic check` on a fresh database.
**Tests:** 54 new backend tests (155 total pass): classification rules, sync (dedupe, own replies skipped, parent inheritance, window, read-only, missing scope without any call, 403 unavailable, LinkedIn unavailable, X mentions with tier limit and cursor, 401 and 429, no repeat within minutes, scheduler job), suggestions (brand context and untrusted data, spam refused, AI unavailable and malformed output, unverified claim / link / commitment flags, needs-human, replace), approval and sending (no send without approval, flag acknowledgement, edit resets approval, one send only, concurrent claim blocked, missing reply scope blocks before any call, known failure retry, unknown outcome needs confirmation, 429 wait, hourly cap, manual items, LinkedIn explanation, isolation, sent replies immutable), leads (first-touch attribution, duplicate person linked, self-reported or unknown source, stage validation and history, partial updates, follow-ups, KPIs unavailable until tracked, revenue coverage and mixed currencies, enquiries vs leads, funnel numerators, attribution caveat, overview wiring, post lead counts, isolation). Browser checks (logging a message, flags and approval, marking sent, lead creation, moving to Won, KPI tiles, attribution tab, dashboard tiles, mobile width) against a real backend using the Log a message flow (no platform calls); test data removed afterwards.
**UNTESTED LIVE:** all platform reads and replies. The Graph field lists and X mention parameters are the most likely to need adjusting. Comment replies need permissions beyond those requested at connection, so they are off by default: set `META_REQUEST_ENGAGEMENT_SCOPES=true` and reconnect to request them.
**Known limitations:** comments are read only for posts published through BrandPilot in the last 14 days (up to 25 posts per sync); X reads mentions only; there is no DM API; sync is polling every 30 minutes; classification is rule-based (English keywords) and will miss other languages; the AI suggestion path was tested with a scripted provider, not a live model; lead value is whatever you type; revenue is not converted between currencies.

## Phase 7 (spec order) — AI marketing automation
- [x] Routine auto-publish: off by default, switched on per workspace and platform; only drafts the user put in the auto-queue are ever scheduled; only routine drafts (no flags, claims verified, no problems, no approval requirement) qualify, re-checked at scheduling time; editing or regenerating removes a draft from the queue; honours pause, quiet hours, a daily cap and the normal publisher safeguards; every auto action is audited and leaves an `auto_approved` record
- [x] Daily plan built from the workspace's own records (reconnects, failures, messages, follow-ups, approvals, scheduled posts, gaps, best time when the sample is large enough); no AI, nothing guessed
- [x] AI strategist: measured-data bundle with ids, strict JSON, evidence ids validated against the bundle, cited values resolved by the server, recommendations without real evidence discarded, causal wording flagged, confidence capped on small samples, refuses below 5 measured posts, missing metrics listed with reasons
- [x] Weekly email report to the owner's own address only; needs SMTP; deterministic content with Unavailable for missing data, optional AI analysis labelled as AI; failures are recorded, notified and not retried for 6 hours
- [x] In-app notifications (bell): one per event, scan every 10 minutes (`AUTOMATION_INTERVAL_MINUTES`) and on demand; high-priority messages, due follow-ups, failed posts, expired accounts, approvals waiting
- [x] Automation page (Today, Auto-publish, AI strategist, Email report), dashboard Today card, notification bell
- [ ] Live check of auto-publish against a real platform (everything it relies on is the Phase 4 publisher, untested live)
- [ ] Browser/push notifications and email notifications for urgent items (in-app only)
- [ ] Smart scheduling of auto posts at the best hour (today they go out about two minutes after the tick that picks them up)
- [ ] The strategist has only been run with a scripted model; check its recommendations against a live model before relying on them
- [ ] Revenue entries, campaigns and optimisation loops (Phase 8)

### Phase 7 delivery report
**Completed:** everything checked above.
**Files:** `backend/app/services/{automation,notifications,strategy,reports}.py`, `backend/app/ai/strategist.py`, `backend/app/api/automation.py`, scheduler `automation_job`, `backend/alembic/versions/0007_*`, `backend/tests/test_automation.py`, `frontend/src/features/automation/**`, `frontend/src/components/shell/NotificationBell.tsx`, dashboard Today card.
**DB:** migration 0007 (notifications, daily_plans, strategy_reports, report_settings; `automation_settings.auto_publish_routine` and `auto_daily_cap`; `post_variants.auto_queue`). Verified upgrade, downgrade, upgrade and `alembic check` on a fresh database.
**Tests:** 36 new backend tests (191 total pass): nothing scheduled unless enabled for that platform, enabling needs a connected account, only clean routine drafts queue, auto-schedule then normal publish, pause and platform pause block, quiet hours block, daily cap counts all posts, state change after queueing removes the draft, editing removes it, no double scheduling, isolation; notifications once per event, no flood from old messages, follow-ups/failures/expired accounts, read and read-all, isolation; plan ordering, gaps, clear day, scheduled today; tick survives a failing step; strategist refuses below 5 posts without an AI call, keeps only evidence-backed recommendations, resolves values itself, flags causal wording, caps confidence, saves nothing when nothing is backed, 502/503 handling, isolation; reports unavailable without SMTP, owner-only recipient, HTML escaping, AI analysis labelled, weekly timing, failure handling, validation. Browser checks (Automation tabs, bell with a real notification, dashboard Today card, strategist refusal message); test data removed afterwards.
**UNTESTED LIVE:** auto-published posts reaching a real platform, real SMTP delivery, and the strategist with a real model (all three are simulated in tests).
**Known limitations:** auto-queue is per draft by design (no "publish anything routine" mode); the daily cap counts manual posts too; notifications are in-app only; the weekly report sends at 08:00 workspace time on the chosen weekday and only while the app is running; the plan's best-time hint needs 15 measured posts.

### Live Facebook check (first real-platform verification)
Run read-only against the connected Page. Verified: account check, follower count (real value returned). **Found and fixed:** (1) reading comments and reactions needs `pages_read_user_content`; without it Meta answers HTTP 400 code 10, which the inbox used to treat as "no comments" - it now reports a permission problem and names the permission; (2) `post_impressions` and `post_impressions_unique` are rejected by Meta - Facebook now reports views (`post_media_view`) and unique viewers as reach, and impressions as Unavailable (unsupported); (3) Meta signals an expired token as HTTP 400 code 190 - now treated as expired. Still unverified live: reading real comments (the Page has none yet and the permission is not granted), replying, publishing from the app's scheduler, insight values (the new post had no data yet).

## Product audit improvements (2026-11-28) — see PRODUCT_AUDIT.md, PRODUCT_STRATEGY.md, UX_IMPROVEMENT_PLAN.md
### Completed
- [x] Audit, strategy and UX plan documents; implementation phases A1-A5 recorded in IMPLEMENTATION_PLAN.md
- [x] **Command Center** (dashboard rebuilt): Needs you, Create next, This week, business tiles, Opportunities, What is working, collapsed Performance details; dead chart tabs removed; setup checklist adds "Connect an account"
- [x] **Idea to published in Studio**: shared `DecisionPanel` (approve, schedule, publish now with confirmation, quick time picks, auto-advance to next platform); Approvals uses the same component
- [x] **Studio launch with context**: `?brief=&pillar=&platform=&mode=&from=`; launch points from the plan (gaps), strategist, top posts, public audience questions, empty days
- [x] **Strategist** as its own page and nav item; "Draft a post from this" on every recommendation
- [x] **Daily plan**: approved-not-scheduled, new leads untouched 2+ days, `create_next` (weekly cadence vs the PRD goal of 4/week, pillar with no post in 30 days); platform names fixed (LinkedIn, not Linkedin)
- [x] Navigation regrouped (Today / Create / Publish / Engage / Grow / Setup / System); mobile bar swaps Approvals for Inbox; page transitions no longer wait for an exit animation
- [x] `vite.config.ts` accepts `API_TARGET` so a second frontend can point at another backend (used to audit against a scratch database)
### Not done / pending (see IMPLEMENTATION_PLAN.md B1-B4)
- [ ] Weekly plan generator, campaigns and revenue entries, content-intelligence checks, bulk edit/schedule
- [ ] Remove Automation > Today tab once the Command Center has proven itself in daily use
- [ ] Live-model review of ideas, strategist and reply suggestions (still only scripted-provider tested)
### Known issues
- `ruff check` reports 2 line-length errors (E501) in `ai/generation.py` and `api/studio.py`; both are in earlier uncommitted work and were not touched here
- Backend suite takes about 5 minutes (argon2 in per-test signups)
- The pillar-gap and cadence nudges use the stored `content_items.pillar` text; posts generated with no pillar are counted in the total but belong to no pillar

### Studio and Drafts redesign (follow-up, 2026-11-28)
- [x] **Image prompt fixed**: it used to exist only if the model volunteered one while writing drafts, so older drafts and many new ones showed "No image prompt". New `POST /api/variants/{id}/image-prompt` (own AI call, `studio.image_prompt` usage feature, text/review state untouched) and a Visual card with style chips and a Generate button
- [x] **Studio layout**: the 17rem Recent rail is replaced by a header dropdown, so the editor and preview get the full width (the rail was squeezing a three-column layout). Draft view now has an identity bar with a five-step progress tracker, Post / Visual / Refine sections, a sticky right column with preview, rule-based pre-publish checklist, approve-and-schedule and claim check. Platform tabs hidden when there is one version. Schedule controls no longer clip in the narrow column
- [x] **Studio default**: three idea pills on arrival (AI, cached 6 h per workspace in the browser, explicit "New ideas" to refresh; falls back to starters from your pillars when AI is unavailable) and a "Pick up where you left off" strip
- [x] **Drafts**: status tabs with counts, search, progress bar and per-platform rows on each card, platform colour strip
- Not verified: image prompt and ideas against a real model (checked with a scripted provider in the browser and in tests only)

### Accounts redesign and in-app platform credentials (2026-11-28)
- [x] **Credentials in the tool**: LinkedIn, X and Meta app IDs/secrets, Meta Graph version and comment-permission toggle, OAuth callback address and public media address can now be entered on the Accounts page instead of `.env`. New table `platform_settings` (migration 0009), `GET/PUT/DELETE /api/platform-config`, `POST /api/platform-config/meta/verify`. Secrets are AES-GCM encrypted, write-only (never returned), never audited; a saved value overrides `.env`, "Forget" restores it
- [x] **Accounts page**: platform cards in a two-column grid with a three-step tracker (App set up, Account connected, Ready to publish), copy-ready redirect addresses and step-by-step setup guidance per platform, an overall readiness strip, Connection settings card
- Still in `.env`: `TOKEN_ENCRYPTION_KEY` (it encrypts these secrets, so it cannot live in the database), AI keys, SMTP
- Not verified live: the "Check with Meta" call (checked with a mocked Meta response only); the settings are applied to the running process, so they take effect immediately but a multi-process deployment would need a restart

### Page profiles in Studio (2026-11-28)
- [x] Per-page profile (audience, topics, what the page is about) on `social_accounts` (migration 0010), `PUT /api/accounts/{id}/profile`; Studio ideas, audience, topic chips and drafts follow the selected page; ideas cached per page; regeneration keeps the page context
- Not done: pulling a page's About/category from the Graph API (unverified live), per-page brand voice beyond the owner's own text

### Content Planner (2026-11-29) — see CONTENT_PLANNER.md
- [x] Per-Page planner: read the Page (Facebook About and recent posts via the Graph API, read-only) or paste posts; AI analysis (niche, audience, purpose, themes, voice, gaps, opportunities, pillars) with a confidence cap on thin samples; "use as page profile" feeds Studio; week or four-week plan with server-assigned dates, per-slot ideas (pillar, format, title, angle, caption, description, rationale), duplicate warnings against existing posts, deterministic claim/promo flags; edit, regenerate, approve, skip; approved ideas become Studio drafts through the normal generator (one AI call each) for the chosen Page
- [x] Integrations: Planner nav item; Calendar shows planned ideas as dashed entries; Command Center nudges Pages with nothing planned in 7 days; Studio opens a created draft with the planned time as a quick pick; migration 0011; 20 new backend tests
- Not verified live: reading a real Page's About and posts (Graph fields follow Meta's docs; needs `pages_read_engagement`), and AI analysis/plan quality with a real model
- Not built: Instagram/LinkedIn feed reading, video and carousel formats, scheduling straight from the planner (drafts still go through Studio approval and scheduling), recurring plan templates
- Known: planned times use the workspace time zone while the UI shows your browser's time zone

### AI providers and routing (2026-11-29) — see AI_PROVIDERS.md
- [x] Mistral, Cloudflare Workers AI and OpenRouter added beside Gemini and Groq behind the same interface; typed errors (rate limit, auth, timeout, server, bad request) without key leakage; configurable timeout and bounded retries
- [x] Model catalog from each provider's own list endpoint, per-task routes (order, cheapest, fastest), opt-in fallback only to models marked as fallback, rest periods for failing models, usage records with the answering provider and fallback trail, per-model prices for cost
- [x] AI models page (Setup): keys (encrypted, write-only), add and test models, route per job; all existing modules ask the router for their own task; with no routes the old AI_PROVIDER behaviour is unchanged
- [x] 36 new tests; migration 0012
- Live check: OpenRouter and Groq answered; Mistral key valid but account has no credit (HTTP 402); Cloudflare needs the Account ID before it can be checked; Gemini model list contains models the key cannot call
- Not built: streaming, per-request model picker in Studio, cross-process cooldown state

### Posts by page on Analytics (2026-11-29)
- [x] Analytics opens on **Posts by page**: a card per connected Page (posts, views, reach, engagements, top post; totals only add posts where the platform returned the number), a Page filter, ranking by any metric, per-post views/reach/reactions/comments/shares/clicks, link to the post on the platform, details with what is unavailable and why
- [x] "x typical" marker: a post at least 2x the median of the posts shown for the chosen metric, only once 5 posts have that metric; it describes your own numbers and does not predict virality. `GET /api/analytics/posts` gains `account_id`, `account_name`, `excerpt`, `url`, `vs_median`, `standout` and a `comparison` summary
- [x] Scheduler jobs also run shortly after startup (fix: metrics never synced when the backend restarted more often than every 3 hours)

### Delivery report — product audit pass
**Completed:** items above.
**Files:** `PRODUCT_AUDIT.md`, `PRODUCT_STRATEGY.md`, `UX_IMPROVEMENT_PLAN.md`, `IMPLEMENTATION_PLAN.md`, `backend/app/services/automation.py`, `backend/tests/test_automation.py`, `frontend/src/features/home/{HomePage,CommandCenter,PerformanceDetails}.tsx`, `frontend/src/features/studio/{DecisionPanel,StudioPage,VariantEditor}.tsx`, `frontend/src/features/approvals/ApprovalsPage.tsx`, `frontend/src/features/automation/{StrategistPage,StrategistTab,AutomationPage}.tsx`, `frontend/src/features/inbox/InboxPage.tsx`, `frontend/src/components/shell/{nav.ts,AppShell.tsx}`, `frontend/src/App.tsx`, `frontend/src/lib/api.ts`, `frontend/vite.config.ts`.
**Database:** none (no migration).
**Dependencies:** none added.
**API:** `GET /api/plan/today` gains `create_next` (additive); two new plan item kinds (`ready_to_schedule`, `new_leads`).
**Tests:** 5 new backend tests and 3 new frontend tests. Browser checks against a scratch database with seeded test records: Command Center content in light/dark, Studio prefill from URL, approve-and-schedule from Studio (record moved to scheduled), Approvals still lists the remaining items, Strategist page loads, mobile bar.
**Not verified:** any platform API call; AI output (scratch backend ran with `AI_PROVIDER=none`); "Answer in a post" and "Follow up" were checked by type-check and build only, because they need an inbox question or a measured post.
**Known limitations:** quick time picks use the browser's local time zone while quiet hours use the workspace time zone; the 4-posts-per-week goal is a constant, not a per-workspace setting yet.

## Phase 3 (old plan) — Publishing (LinkedIn, X)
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

### Studio: model visibility, brand-aware image prompts, image generation (2026-11-29)
- [x] Studio shows which model will write the post (from the configured route) and which model and provider wrote each draft; draft metadata now records the provider that actually answered
- [x] Visual identity: brand colours and style on the Brand page, per-Page override in the page profile (migration 0013)
- [x] Image prompt v3: brand, Page, colours, style, hierarchy and contrast rules, full post context
- [x] Generate image button (Gemini, OpenRouter, AI/ML API, Cloudflare): **untested live**, mocked tests only

### Media: compression on upload (2026-12-02)
- [x] Images (JPEG, PNG, WebP) are resized to at most 2048 px, stripped of metadata (GPS, camera), re-encoded and stored only if smaller; transparency kept; WebP stored as JPEG or PNG; GIFs untouched. Original size is recorded in the audit log.
- [x] New dependency: Pillow (image decoding and re-encoding; header sniffing cannot compress). 
- [ ] Video is stored as uploaded: compressing it needs ffmpeg, which is not installed here.
