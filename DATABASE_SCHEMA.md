# DATABASE_SCHEMA — BrandPilot

PostgreSQL. All tables have `id` (UUID, PK), `created_at`, `updated_at`. Workspace-owned tables carry `workspace_id` (FK, indexed) and every query filters on it. Timestamps are `timestamptz` stored in UTC.

## Identity
**users**: email (unique), password_hash, display_name, is_active
**sessions / refresh_tokens**: user_id, token_hash, expires_at, revoked_at
**password_reset_tokens**: user_id, token_hash (sha256, unique), expires_at, used_at
**workspaces**: owner_id → users, type (`personal` | `agency`), name, slug, timezone
**brand_profiles**: workspace_id (unique), display_name, headline, bio, tone, audience, services (jsonb), pillars (jsonb), ctas (jsonb), banned_topics (jsonb), links (jsonb), is_confirmed (bool; starter values are unconfirmed until the user confirms)
**verified_facts**: workspace_id, statement, source_note, verified_at, is_active — the only allowed source for factual claims

## Accounts
**oauth_states**: state_hash (sha256, unique), user_id, workspace_id, platform, code_verifier_enc (PKCE, encrypted), expires_at (10 min), used_at (single use)
**social_accounts**: workspace_id, platform (`linkedin`|`x`|`facebook`|`instagram`), external_id, handle, mode (`api`|`fallback`), status (`connected`|`expired`|`error`|`disconnected`|`fallback`), status_detail, connected_at, last_checked_at; unique (workspace_id, platform, external_id), capabilities (jsonb), next_allowed_at
**account_tokens**: social_account_id (unique), access_token_enc, refresh_token_enc, expires_at, scopes

## Content
**content_ideas**: workspace_id, source_type, source_url, title, summary, fetched_at, score, status (`new`|`used`|`dismissed`)
**ai_usage**: workspace_id, user_id, feature, provider, model, prompt_version, input_tokens, output_tokens, cost_usd (null unless prices configured), ok
**content_items**: workspace_id, title, pillar, source_idea_id (nullable), campaign_id (nullable), brief, mode (`generate`|`repurpose`), target_audience, importance (`routine`|`important`|`sensitive`), created_by (`user`|`ai`), archived (bool, hides published content from Drafts; set instead of deleting)
**post_variants**: content_item_id, social_account_id, body, hashtags (jsonb), status (`draft`|`needs_review`|`approved`|`scheduled`|`publishing`|`published`|`failed`|`cancelled`), scheduled_for, cta, media_suggestion, importance, flags (jsonb review reasons), ai_metadata (jsonb: provider, model, prompt_version, tokens), claims (jsonb: text, fact_id, verified), claims_verified (bool), requires_approval (bool), platform_post_id (nullable), published_at, idempotency_key (unique)
**post_variants publishing columns**: platform_post_id (set once, never republished), published_at, next_attempt_at, attempt_count, last_error, publish_progress (jsonb, ids already posted so threads resume)
**variant_media**: post_variant_id, media_id, position
**media_assets** (Phase 4 additions: category, original_name, duration_seconds, public_token for Instagram fetch): workspace_id, storage_key, mime_type, size_bytes, width, height, alt_text, tags (jsonb)
**approvals**: post_variant_id, requested_at, decided_by, decision (`approved`|`rejected`|`changes_requested`), comment, decided_at

## Publishing
**publish_attempts**: post_variant_id, attempt_no, started_at, finished_at, outcome (`started`|`success`|`transient_error`|`permanent_error`|`skipped`), workspace_id, http_status, error_code, error_message, response_excerpt — one row per attempt, never deleted
**automation_settings** (Phase 4: `platform` replaces `social_account_id`; NULL = workspace-wide, which starts paused; quiet_start/quiet_end, max_retries default 3): workspace_id, social_account_id (nullable = workspace-wide), auto_publish_routine (bool), is_paused (bool), paused_reason, daily_post_limit, quiet_hours (jsonb)
**audit_log**: workspace_id, actor_id, action, entity_type, entity_id, details (jsonb)

## Analytics
**post_metrics_raw** (Phase 5: workspace_id added; every capture kept): post_variant_id, captured_at, metric_name, value (numeric), period — only metrics the API returned
**metric_gaps** (Phase 5: workspace_id added, one row per post or account and metric): post_variant_id or social_account_id, metric_name, reason (`permission`|`tier`|`unsupported`|`not_yet_available`), checked_at
**account_stats_raw** (Phase 5: workspace_id added): social_account_id, captured_at, metric_name, value
**kpi_snapshots** (Phase 5: period_days, snapshot_date unique per day, formula_version, inputs jsonb): workspace_id, period_start, period_end, kpi_name, value, formula_version, inputs (jsonb) — normalized KPIs derived from raw tables and leads
No analytics numbers are inserted by seed data in production.

## Engagement (Phase 6)
**inbox_sync_state**: workspace_id, social_account_id (unique), last_synced_at, cursor, unavailable_reason (`needs_scope`|`permission`|`tier`|`unsupported`|`error`|empty), detail, last_new_items
**inbox_items**: workspace_id, social_account_id (nullable), platform, source (`platform`|`manual`), kind (`comment`|`mention`|`message`), external_id (unique per workspace and platform), parent_external_id, post_variant_id (nullable), author_external_id, author_handle, author_name, body, platform_created_at, status (`new`|`replied`|`ignored`|`resolved`), intent (`question`|`lead_signal`|`complaint`|`praise`|`spam`|`other`), intent_source (`rules`|`user`), priority (`normal`|`high`), flags (json), lead_id (nullable), replied_at
**replies**: inbox_item_id, workspace_id, body, source (`ai`|`user`), status (`draft`|`approved`|`sending`|`sent`|`failed`), importance, flags, claims, acknowledged_flags, approved_by, approved_at, sent_via (`platform`|`manual`), platform_reply_id, sent_at, last_error, outcome_unknown, ai_metadata, idempotency_key (unique). Replaces the earlier `interactions` / `interaction_replies` plan.

## Growth
**leads** (Phase 6): workspace_id, name, handle, platform, company, service_interest, stage (`new`|`contacted`|`qualified`|`proposal`|`won`|`lost`), notes, value_amount (nullable, entered by the user), currency, next_follow_up_at, lost_reason, closed_at, attribution_kind (`recorded`|`self_reported`|`unknown`), attribution_channel (`post`|`dm`|`mention`|`referral`|`search`|`other`), attribution_note, source_inbox_item_id, source_post_variant_id, first_touch_at
**lead_events** (Phase 6, append-only): lead_id, workspace_id, kind (`created`|`stage`|`note`|`value`|`follow_up`), from_stage, to_stage, note, actor_id, created_at
**campaigns**: workspace_id, name, goal, start_date, end_date, status, target_metric, target_value
**revenue_entries**: workspace_id, lead_id (nullable), amount, currency, received_at, description, attribution (`social`|`referral`|`other`), source_platform
**strategist_reports**: workspace_id, generated_at, period, summary, recommendations (jsonb), data_used (jsonb), missing_metrics (jsonb)
**email_reports**: workspace_id, kind (`daily`|`weekly`), period_start, sent_at, status, payload (jsonb)

## Key constraints and indexes
- `post_variants.idempotency_key` unique; platform_post_id set once published.
- Partial index on `post_variants (scheduled_for)` where status in (`approved`,`scheduled`).
- `publish_attempts (post_variant_id, attempt_no)` unique.
- Composite indexes on `(workspace_id, created_at)` for list views.
- Foreign keys use `ON DELETE RESTRICT` for publishing history; cascade only for purely derived rows.

## Migrations
Alembic, one migration per phase minimum. Each migration is reversible and noted in `TASK_TRACKER.md`.

## Automation (Phase 7)
**automation_settings** (added): auto_publish_routine (default false, platform rows only), auto_daily_cap (default 1)
**post_variants** (added): auto_queue (user opted this draft in to automatic publishing; cleared by any edit)
**notifications**: workspace_id, kind, severity (`info`|`warn`|`urgent`), title, body, link, dedupe_key (unique per workspace), read_at
**daily_plans**: workspace_id, plan_date (unique per workspace), items (json) — built from the workspace's own records
**strategy_reports**: workspace_id, user_id, period_days, summary, recommendations (json, each with evidence resolved by the server), missing_data (json), sample (json), ai_metadata (json)
**report_settings**: workspace_id (unique), enabled, weekday, include_strategy, last_sent_at, last_error — the recipient is always the owner's account email


## platform_settings (migration 0009)
App-level integration settings entered in the Accounts page: `key` (PK, a Settings field name such as `x_client_id`), `value` (AES-GCM ciphertext when `is_secret`), `is_secret`, `updated_by`, timestamps. Overrides the matching .env value; removing the row restores it. Global to the installation, not per workspace. `TOKEN_ENCRYPTION_KEY` must stay in .env because it encrypts these secrets.


## social_accounts page profile (migration 0010)
New columns `audience` (text), `pillars` (JSON list), `focus` (text): what a page or profile is about, written by the owner. Studio uses them for that page's ideas, audience, topic chips and drafts. Empty means the brand profile applies.


## Content Planner (migration 0011)
- `page_snapshots` (one per social account): `about`, `description`, `category`, `posts` (read from the platform), `manual_posts` (pasted), `fetched_at`, `unavailable_reason` (permission | error | unsupported), `detail`.
- `page_analyses`: `result` (niche, purpose, audience, themes, style, strengths, gaps, opportunities, suggested_pillars, confidence, caveats), `sample` (what it rested on), `model`.
- `content_plans`: per account; `period` (week | month), `start_date`, `posts_per_week`, `focus`, `status` (active | archived). One active plan per account.
- `plan_items`: `scheduled_for`, `time_note`, `pillar`, `format`, `title`, `brief`, `caption`, `description`, `rationale`, `flags`, `similar_to`, `status` (suggested | approved | skipped | drafted), `content_item_id` (the Studio draft it became).


## AI models and routes (migration 0012)
- `ai_models`: provider, model_id, label, enabled, allow_fallback, optional prices per million tokens. Unique on provider and model_id. Global to the installation.
- `ai_routes`: task (PK), ordered `model_ids`, `strategy` (manual | cheapest | fastest), `fallback`.
- `ai_usage`: `provider` and `model` widened (OpenRouter ids are long); new `fallback_from` records failed tries before the answer.

## Visual identity (migration 0013)
- `brand_profiles.visual_style` (text) and `brand_profiles.brand_colors` (JSON list of hex strings, max 8).
- `social_accounts.visual_style` and `social_accounts.brand_colors`: the Page's own look; when set they override the brand's for that Page's image prompts.
