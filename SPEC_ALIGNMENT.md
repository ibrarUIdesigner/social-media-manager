# SPEC_ALIGNMENT — Extended product spec vs. current docs and build

Source: the extended product spec supplied by the owner (vision, modules A-I, dashboard, automation engine, monetization, reports, roadmap, definition of done, design direction). This file records what changed in the plan and what is still open. Where this file and an older doc disagree, this file wins until the older doc is updated.

## 1. Decisions applied (no conflict, adopted as written)
- **Phase order** follows the spec: 1 Foundation, 2 Social integrations, 3 AI Content Studio, 4 Media and publishing, 5 Analytics, 6 Engagement and leads, 7 AI marketing automation, 8 Revenue and optimization. `IMPLEMENTATION_PLAN.md` (old order: Content Studio before Publishing) is superseded.
- **North-star metric** is qualified business opportunities and revenue. The dashboard now leads with it; followers, reach and engagement are shown as supporting metrics.
- **Dashboard is the landing page.** Built with the spec's KPI cards, seven chart slots, platform comparison and content performance table. Every number renders "Unavailable" until a real source exists.
- **Retry limit** is 3 (spec) instead of 5 (TECH_SPEC); stored as an automation setting.
- **Automation defaults** from the spec become the seeded `automation_settings` values (ideas 10/day, generated posts 4/day, 5-7 posts/week, engagement sync 30-60 min, report 9:00 PM, weekly report Sunday, retries 3, duplicate protection on). "Auto-publish routine content: enabled after configuration" is reconciled with AGENTS.md: it starts **off** and is switched on per workspace and platform.
- **Three-tier content classification** replaces the two-tier routine/important model: `routine` (auto-publish eligible), `important` (manual approval), `sensitive` (manual review, never auto).

## 2. New requirements not yet in the docs (to implement in the phase shown)
| Requirement | Phase |
|---|---|
| Post fields: title, pillar, target audience, platform, caption, hashtags, CTA, media, scheduled time, approval status, campaign, AI generation metadata | 3 |
| Per-platform limits, hashtags, CTA, media format and publishing config in each repurposed variant | 3 |
| API cost and usage tracking (AI tokens and cost, platform API calls) | 3 onward; required by definition of done |
| Immediate publish in addition to scheduled publish | 4 |
| Calendar day/week/month, workspace filter, drag to reschedule | 4 |
| Media categories (brand graphics, portfolio screenshots, project videos, carousels, infographics, logos, templates, generated, uploaded), format and dimension validation, video metadata and thumbnails | 4 |
| AI image generation following workspace visual identity (needs an image provider decision) | 4 |
| Normalized cross-platform metrics with per-platform definitions shown | 5 |
| Content ranking by reach, engagement rate, shares, saves, comments, profile visits, link clicks, enquiries, revenue | 5 |
| Conversation categories (general, technical question, potential client, collaboration, sponsorship, job, spam), sentiment, intent, priority, unanswered alerts, prospect identification | 6 |
| Lead fields: profile URL, first/last interaction, enquiry type, interested service, score, estimated value, follow-up date, outcome | 6 |
| Strategist must separate **correlation from causation** and never claim a content type caused a conversion without attribution evidence; produce a revised 7-day plan | 7 |
| In-app notifications (failed publish, expired token, important message, promising enquiry) and email reports with the spec's four sections | 7 |
| Monetization tracker fields (source, platform, client/brand, campaign, service, deal value, expected vs actual revenue, payment status, invoice reference, date) and **eligibility tracking** for creator programs, sponsorships and affiliates; never promise earnings | 8 |
| Pause automation, cancel scheduled posts, revoke publishing permission as always-available controls | 4 / 7 |

## 3. Tensions that need an owner decision
1. **Sidebar vs "avoid unnecessary sidebars". DECIDED: keep the collapsible sidebar** (owner decision), since the product has 14+ destinations. Keep it lean: group items as modules arrive, and keep the command palette as the fast path.
2. **Time estimates.** The spec totals about 35-53 working days. Meta app review, LinkedIn product approval and the X paid API tier can take days to weeks outside our control; Phase 2 cannot be declared done on estimates alone. Fallback export mode keeps value shipping meanwhile.
3. **Webhooks** (Phase 6) need a public HTTPS URL; locally that requires a tunnel or deployment. Polling is the fallback where webhooks are unavailable.
4. **AI image generation** is not in the current stack. Choose a provider (or defer) before Phase 4.
5. **Definition of done: "scheduled posts publish through actual platform APIs"** cannot be met without approved credentials. Each platform is labelled live-verified, fixture-tested only, or fallback.

## 4. Gaps in the current build against the spec
Built (Phase 1): auth, workspaces with isolation, brand profile, verified facts, audit log, AI provider abstraction, app shell, dashboard layout, theme system.
Not built: everything from the social integrations onward. Also missing from Phase 1 scope in the spec: API cost tracking, automation settings storage, in-app notifications, Docker/Postgres setup.
