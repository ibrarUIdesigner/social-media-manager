# APP_FLOW — BrandPilot

## 1. First-run flow
1. Register / log in.
2. Create the Personal workspace (Muhammad Ibrar). Agency workspace can be added later from the switcher.
3. Fill the Brand profile: headline, services, audience, tone, pillars, CTAs. Prefilled from the headline; user edits and confirms.
4. Add verified facts (real results, years of experience, technologies, client outcomes) that AI may reference.
5. Connect accounts (each optional): LinkedIn, X, Facebook Page, Instagram. Status shows Connected / Needs access / Fallback mode.
6. Set automation defaults (everything starts paused and approval-required).
7. Land on Home.

## 2. Account connection
User clicks Connect → backend creates `state` (and PKCE) → redirect to platform → callback → exchange code → store encrypted tokens → fetch account info and capabilities → show status. On failure, show the specific reason and next step. If the platform tier or approval is missing, the account is marked "Fallback mode" (drafts and export only).

## 3. Content creation
1. **Ideas:** daily job fetches ideas from configured sources (RSS, Hacker News, Reddit) → scored against pillars → appear in the Ideas list.
2. User picks an idea or writes a brief (pillar, goal, platforms).
3. AI builds context (profile, pillars, verified facts, performance summary, platform rules) and generates one variant per platform.
4. Claim check: each claim matched against verified facts. Unmatched claims flag the variant `needs_review` and show in the claim panel.
5. User edits, attaches media, and sets importance (routine or important). Anything containing claims, pricing, announcements, or lead replies is forced to important.
6. Save as draft, or approve and schedule in the Studio itself (Approvals remains the queue for everything else). Other pages launch the Studio with a pre-filled brief (plan gaps, strategist recommendations, top posts, public audience questions).

## 3b. Content Planner
1. Planner > pick a connected Page. 2. Read the Page (Facebook: About text and recent posts, read-only) and/or paste posts. 3. Analyse: niche, audience, purpose, themes, voice, gaps; optionally copy it into the Page profile. 4. Choose week or four weeks, posts per week, start date, focus; the server assigns dates and the AI fills each slot, avoiding what the Page already posted. 5. Review: edit, regenerate, approve or skip each idea. 6. Create drafts for approved ideas (one AI call each, normal claim check); open each in Studio to approve and schedule. Planned ideas show on the Calendar until they become drafts. See CONTENT_PLANNER.md.

## 4. Repurposing
Paste or select a source (long post, article, notes, past top post) → choose target platforms → AI produces adapted variants (LinkedIn long-form, X short or thread, Instagram caption plus media suggestion, Facebook conversational) → same review path as above.

## 5. Approval and scheduling
- Important content: `needs_review` → user approves (or rejects with comment) → `approved` → scheduled time chosen (suggested times shown from real performance data when available).
- Routine content: if auto-publish is enabled for that account and content passes safety checks (claims verified, matches an approved template or pillar, no banned topic), it goes straight to `scheduled`; otherwise it falls back to approval.
- Calendar shows all states; drag to reschedule; cancelling sets `cancelled`.

## 6. Publishing
Scheduler picks due variants → checks pause flags, daily limits, rate limits, idempotency → adapter publish → writes `publish_attempts` row → on success stores `platform_post_id`, status `published`; on transient error retries with backoff; on permanent error marks `failed` and creates a notification. Users can retry failed items manually. Pause all stops new publishing immediately; resume continues from the queue without duplicating anything.

## 7. Analytics
Metrics jobs poll each published item at increasing intervals (1h, 24h, 7d) and account stats daily. Results go to raw tables; gaps recorded with reasons. The dashboard has two views: Platform metrics (raw, per platform, unavailable shown plainly) and Business KPIs (derived, with formula and inputs viewable).

## 8. Engagement inbox
Sync comments (and messages where permitted) → unified inbox → user reads, drafts reply (AI assists, user sends) → can convert an interaction into a Lead. No automated mass replies, no unsolicited outreach.

## 9. Leads and revenue
Lead created from inbox or manually → moves through stages → each stage change logged → marking Won prompts for revenue amount and source attribution → revenue entries feed KPIs (revenue per post, per platform, per campaign).

## 10. Campaigns
Create campaign (goal, dates, target metric) → link content items → track progress using real data → closing summary with what worked and what is missing.

## 11. AI Marketing Strategist
Weekly (and on demand): reads actual metrics, leads, revenue → produces recommendations, each listing the data it used → lists missing metrics that limit confidence → user can turn a recommendation into a draft (built); campaign and task are not built yet.

## 12. Reports
Daily and weekly emails: published items, results (real metrics only), pending approvals, new leads, failures, next scheduled items. Unavailable metrics are labeled as such.

## 13. Automation controls
Settings → per-platform auto-publish switch, daily limit, quiet hours, Pause all / Resume. Paused state is visible in the top bar everywhere.

## 14. Error and edge cases
- Token expired → account flagged, publishing for that account held, user prompted to reconnect.
- Duplicate trigger → skipped with a `skipped` attempt row.
- Worker crash mid-publish → on restart, the job checks the platform for the idempotency marker or stored post ID before retrying.
- AI provider failure → clear message, draft preserved, retry option.
- Platform rate limit → job rescheduled after `next_allowed_at`.
