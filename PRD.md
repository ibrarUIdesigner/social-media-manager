# PRD — BrandPilot

## 1. Purpose
Help one person grow an audience and win paying clients through social media, without hiring a team. BrandPilot finds content ideas, writes platform-specific posts, publishes them safely, measures real results, and tracks the path from post to enquiry to revenue.

## 2. Primary user
Muhammad Ibrar — Software Architect | Full-Stack Engineer | AI Automation & Agentic Systems | React • Angular • Node.js • Python | Turning Ideas into Production-Ready Products.

Later: a second workspace for a future agency brand with its own identity, accounts, and reporting.

## 3. Goals
- Publish consistently on Facebook, Instagram, LinkedIn and X with minimal daily effort.
- Increase qualified inbound enquiries.
- Make decisions from real performance data.
- Keep the user in control of anything important.

## 4. Non-goals
- No fake engagement, follower buying, spam, or unsolicited DMs.
- No multi-tenant SaaS billing in v1 (single owner, two workspaces).
- No scraping or unofficial APIs.

## 5. Workspaces
Each workspace has its own: brand profile, connected accounts, content, calendar, media, leads, campaigns, analytics, automation settings.

**Brand profile fields:** name, headline, services, target audience, tone of voice, content pillars, offers/CTAs, links, banned topics, verified facts.

**Personal workspace starter profile (to be confirmed by the user):**
- Headline as above.
- Candidate services: full-stack web development, AI automation and agentic systems, software architecture consulting, MVP-to-production delivery.
- Candidate pillars: AI automation, architecture and engineering lessons, build-in-public, client results (only verified), tech stack opinions.

## 6. Modules and requirements
| # | Module | Key requirements |
|---|---|---|
| 1 | Auth and users | Email/password login, session security, password reset |
| 2 | Workspaces | Personal and agency; switcher; data isolation |
| 3 | Account connections | OAuth per platform, token storage, status, reconnect, disconnect |
| 4 | AI Content Studio | Idea generation, platform-specific drafts, tone/pillar aware, fact grounding |
| 5 | Repurposing | One source (post, article, note) into per-platform variants |
| 6 | Content calendar | Month/week views, drag to reschedule, status colors |
| 7 | Media library | Upload, tag, reuse, platform size checks |
| 8 | Approval workflow | Draft, needs approval, approved, scheduled, published, failed |
| 9 | Publishing scheduler | Timed publish, retry-safe, idempotent, rate-limit aware |
| 10 | Publishing history | Every attempt with status, response, error |
| 11 | Analytics | Real platform metrics, per-post and per-account, growth |
| 12 | Engagement inbox | Comments and messages the APIs allow, reply from the app |
| 13 | Lead management | Lead pipeline: new, contacted, call booked, proposal, won, lost |
| 14 | Campaigns | Group posts and goals over a period, measure outcomes |
| 15 | AI Marketing Strategist | Recommendations from real data; lists missing metrics |
| 16 | Revenue tracking | Won deals, amounts, source attribution |
| 17 | Email reports | Daily and weekly summaries |
| 18 | Automation settings | Auto-publish rules, pause/resume, approval thresholds |

## 7. Automation policy
- Routine content (for example, a scheduled tip post matching an approved template and pillar) may auto-publish once enabled.
- Important content (announcements, case studies, pricing, anything with claims, replies to leads) needs explicit approval.
- Sensitive or unverified claims never auto-publish.
- Pause and resume at global and platform level.

## 8. Analytics policy
- Show only metrics the platform API actually returns.
- Missing metrics display "Unavailable" with a reason (permission, tier, not supported).
- Raw metrics (impressions, likes, clicks) stored separately from normalized KPIs (engagement rate, enquiry rate, cost per lead, revenue per post).

## 9. Success metrics
- Posting consistency: at least 4 posts per week per active platform.
- Inbound enquiries per month, tracked in Lead management.
- Percentage of posts with complete real metrics.
- Time spent per week on content (target: under 2 hours).
- Revenue attributed to social sources.

## 10. Constraints and risks
- X API posting needs a paid tier; free tier is very limited.
- Meta (Facebook/Instagram) needs app review; Facebook posts to Pages only; Instagram needs a Business/Creator account and media per post.
- LinkedIn posting needs app approval; analytics access may be restricted.
- Mitigation: adapters ship with a draft/export fallback so the tool is useful while approvals are pending.
- AI hallucination risk: mitigated by the verified facts store and approval rules.

## 11. Release phases
See `IMPLEMENTATION_PLAN.md`.
