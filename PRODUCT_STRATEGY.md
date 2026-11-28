# PRODUCT_STRATEGY — BrandPilot

## 1. What BrandPilot should be
A **one-person marketing command center**: it tells you what to do today, helps you do it in one sitting, and shows what to do next. Not a scheduler with dashboards; a daily loop.

**Primary user:** a solo technical founder (Muhammad Ibrar) who wants inbound clients from social media in under two hours a week, with a second workspace later for the agency.

**Value proposition:** every post is written in your voice from facts you verified, nothing important goes out without your approval, every number is real or marked Unavailable, and each insight is one click from the next action.

**Better than a basic scheduler because:** grounded AI (verified facts, claim check), a safety model (approval tiers, idempotency, pause), honest analytics, and a closed loop from post to enquiry to lead.

## 2. The daily loop
```
Command Center → Create (idea → platform drafts → approve & schedule, one screen)
      ↑                                                   ↓
Strategist ← Analytics (what worked) ← Publish ← Engage (reply, lead) 
```
Five experiences carry the product (priority order set by the owner):

| # | Experience | Today | Target |
|---|---|---|---|
| 1 | Daily Command Center | Today card of counts under a setup banner and a metrics hero | Opening page = decision queue, create-next, week coverage, opportunities, what's working |
| 2 | Idea-to-Published | Studio, then jump to Approvals to schedule | Schedule inside Studio; every other page can launch Studio with context |
| 3 | AI Marketing Strategist | Tab inside Automation, text only | Own page; each recommendation becomes a draft; plan adds pillar balance and cadence |
| 4 | Engagement-to-Opportunity | Inbox → lead works, but nothing surfaces them | Command Center "Opportunities"; public questions become posts |
| 5 | Performance-to-Action | Ranking table | Follow-up on a top post prefills Studio; strategist closes the loop |

## 3. Core, secondary, and redundant
- **Core:** Command Center, Studio (incl. scheduling), Calendar, Inbox, Leads, Strategist, Analytics.
- **Supporting:** Drafts, Approvals (becomes a safety-net queue for what is not handled in Studio), Publishing (queue, history, pause), Media, Accounts, Brand, Facts.
- **Redundant or developer-facing:** AI playground, Roadmap, Activity log. Kept, moved to a System group; not deleted (rule: do not remove working features).
- **Missing (recorded, not built now):** campaigns, revenue entries, hashtag/readability checks, duplicate-content detection beyond the existing duplicate flag, weekly content plan generator. Each needs schema or a model-quality decision.

## 4. Navigation (implemented)
- **Today:** Command Center, Analytics
- **Create:** Content Studio, Drafts, Calendar, Media
- **Publish:** Approvals, Publishing
- **Engage:** Inbox, Leads
- **Grow:** Strategist, Automation
- **Setup:** Accounts, Brand profile, Verified facts
- **System:** AI playground, Activity log, Roadmap
Mobile bar: Command Center, Studio, Inbox, Calendar, More.

## 5. Ideal dashboard priorities
1. What needs me now (failures, expiring accounts, enquiries, follow-ups, approvals, approved-but-unscheduled).
2. What to create next (pillar gaps, cadence gaps, strategist's top recommendation).
3. This week: seven days, scheduled and published, per day.
4. Opportunities: open enquiries, new leads, due follow-ups.
5. What is working: top posts with a follow-up action.
6. Performance details, collapsed: charts, supporting metrics, platforms.

## 6. Automation vs approval (unchanged policy)
- Automatable: sync, notifications, daily plan, weekly report, routine auto-publish **only** for drafts the user queued, on platforms they enabled, with clean claim checks.
- Always approval: anything with claims, pricing, announcements, case studies, lead replies, and any reply to a person.
- Never: outreach, fake engagement, unverified claims.

## 7. First thing a new user does
Brand profile (services, pillars) → add a verified fact → connect one account → write the first post. The Command Center shows exactly the next of those until done.

## 8. Principles for further work
Save time, reduce friction, make the next decision obvious. No new module unless it shortens the loop above. Strategic bets that need data first (campaigns, revenue, hashtag intelligence) wait until there is measured history to ground them.
