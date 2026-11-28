# PRODUCT_AUDIT — BrandPilot

Audit date: 2026-11-28. Baseline before any change: backend 197 tests pass, `tsc -b` clean, frontend 3 tests pass.

## How this audit was done
- Read AGENTS.md, PRD, APP_FLOW, DESIGN, TASK_TRACKER, IMPLEMENTATION_PLAN and the code of every page that carries a daily workflow (Home, Studio, Approvals, Calendar, Inbox, Leads, Automation, Strategist, Analytics, shell/nav) plus the plan builder.
- Ran the frontend and backend against a **scratch database** (not the real `brandpilot.db`, which holds a live Facebook Page) and walked the first-run dashboard as a new user at mobile and desktop widths.
- **Not verified:** any platform call (publish, metrics, comments), any live AI output. The scratch backend ran with `AI_PROVIDER=none`, so Studio/Strategist could only be checked by code and by the existing scripted-provider tests. Findings that depend on AI quality are marked "unverified".

## What the product is today
A mature, safety-first publishing and measurement tool: 4 adapters, approval gate, idempotent publisher, raw-vs-normalized analytics, inbox, lead pipeline, daily plan, opt-in auto-publish, grounded strategist. The engineering foundation is strong. The weakness is **workflow connection**: each capability is a good page, but the pages do not hand work to each other.

## Findings (prioritized)

| # | Area | Pain point | Why it hurts a marketer | Fix | Cx | Priority |
|---|---|---|---|---|---|---|
| 1 | Studio → Approvals | A draft is written in Studio, but approving and scheduling happen only on `/approvals`. After generating, the user must leave, find the card again, pick account and time. | The most frequent task (idea → scheduled post) takes a page jump and re-orientation per platform version. | Put the approve/schedule panel inside the Studio variant editor (shared component with Approvals). Quick time picks. Auto-advance to the next unscheduled version. | M | **Critical** |
| 2 | Nothing launches Studio with context | Plan "gap" items, strategist recommendations, top posts and audience questions all say "go write something" but open an empty composer. Studio ignores URL parameters. | Insight never turns into action; user retypes what the app already knows. | Studio reads `brief`, `pillar`, `platform`, `mode` from the URL. Add "Draft this" actions at every insight. | L | **Critical** |
| 3 | Dashboard | Opens with a setup banner, then a 4-item "Today" card, then a large gradient KPI hero, a 7-tab chart, platform cards and a table. "What do I do now?" is not the first thing; the loudest element is a metric panel that is mostly "Unavailable" until leads exist. | A daily-use page must lead with decisions. Today it leads with measurement. | Rebuild as a Command Center: needs-attention queue, create-next, week strip, opportunities, what's working. Move charts/platform cards into a collapsible "Performance details". | M | **Critical** |
| 4 | Dashboard charts | Chart tabs "Platform comparison", "Enquiry conversion" and "Revenue" can never render data (no code path); they show a permanent "Unavailable" frame, two say "not built yet". Profile visits and Website clicks rows are hardcoded "Unavailable". | Violates "no decorative screens". Three of seven tabs are dead ends. | Remove tabs with no data path. Keep real charts. Keep a single honest note for uncollected metrics. | L | High |
| 5 | Strategist | Lives as a tab inside "Automation — Let the routine run itself". Recommendations are text only; APP_FLOW promises "turn a recommendation into a draft", which is not implemented. | The feature that should drive weekly planning is hard to find and a dead end. | Own nav item and page; "Draft a post" on every recommendation. | L | High |
| 6 | Daily plan | Counts only ("3 drafts waiting"). No signal for approved-but-unscheduled posts, weekly cadence vs the PRD target (4 posts/week/platform) or pillar balance. Gap rule is a single "3 days silent" test. | The plan cannot answer "is my week covered?" or "which pillar am I neglecting?" | Add: approved posts not scheduled, weekly cadence per platform, pillar not posted in 30 days, new leads not contacted. All from own records. | M | High |
| 7 | Inbox → content | Audience questions are used as AI idea input, but there is no way to answer a public question with a post. | Audience questions are the best idea source and the link is invisible. | "Answer in a post" on public question/enquiry items (never on private/manual messages). | L | Medium |
| 8 | Performance → content | Top posts are a table with no action. | Insight stops at a ranking. | "Follow up" per top post prefills Studio. Brief states the source post, claims no cause. | L | Medium |
| 9 | Navigation | 17 items. Approvals/Publishing/Drafts/Calendar are one pipeline split across three groups; Strategist hidden; Playground, Roadmap, Activity are developer tools shown to the same user. | Cognitive load; the order does not follow the work. | Regroup by the daily loop (Today / Create / Publish / Engage / Grow / Setup). No route removed. | L | Medium |
| 10 | Page transitions | `AnimatePresence mode="wait"` keyed on pathname plays an exit before every enter, delaying each navigation. | Feels sluggish on a page used all day. | Enter-only animation. | L | Medium |
| 11 | Dashboard header | Four competing controls (Sync now, Analytics, Review approvals, New post) plus a freshness badge. | No single primary action. | One primary (New post), sync moves into the performance section. | L | Low |
| 12 | Mobile | Bottom bar has Dashboard, Content, Approvals, Calendar; Inbox (where enquiries arrive) is behind "More". DESIGN.md specifies Inbox in the bar. | A lead can wait unseen. | The bar has 5 slots including More, so Inbox needs a swap. Replace "Approvals" with "Inbox"; approvals stay one tap away from the Command Center. | L | Low |

## Verified working (do not touch)
Approval gating and flag acknowledgement; publish idempotency; pause/resume; metrics "Unavailable with reason"; lead attribution caveats; strategist evidence validation; notifications; theme without flash; command palette; Studio folded-brief behaviour; recent-drafts rail.

## Technical inefficiencies
- Home mounts 9 queries on load (profile, facts, accounts, overview, plan, posts, calendar, automation via shell, notifications via bell). None duplicate a request key, and `refetchOnWindowFocus` is off, so this is acceptable. No change made; revisit if load time is measured as a problem.
- Backend `pytest` takes about 5 minutes (argon2 hashing in per-test signups). Not a user issue; a lower-cost hash setting under test would cut CI time. Logged, not changed.
- The scheduler runs inside the API process (already documented as a known limitation).

## Gaps not addressed in this pass (honest list)
- Campaigns and revenue entries (PRD modules 14/16) are not built; the roadmap already records this. Not started here: they need schema and a design decision on attribution.
- Video/carousel publishing, X image upload, DM APIs: platform/API work, unchanged.
- No live verification of AI quality. Strategist and ideas output must be reviewed with a real key.
