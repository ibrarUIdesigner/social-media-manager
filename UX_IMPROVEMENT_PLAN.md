# UX_IMPROVEMENT_PLAN — BrandPilot

Status key: **Done** (built and checked in this pass) · **Planned** (not built). Visual foundation is unchanged (DESIGN.md tokens, existing components).

## Page by page

### Dashboard → Command Center (Done)
- **Before:** greeting, four header buttons, setup banner, 4-row Today card, gradient KPI hero, 7-tab chart (3 tabs could never show data), platform cards, content table.
- **After:** greeting plus one sentence ("5 things need you today"), one primary action (New post), setup checklist (now includes "Connect an account"), then:
  1. **Needs you** — failures, expired accounts, messages, follow-ups, approvals, **approved-but-unscheduled**, **new leads untouched 2+ days**, paused state.
  2. **Create next** — weekly cadence per connected platform (goal: 4/week, from the PRD), pillar with no post in 30 days, the strategist's latest recommendation. Each opens Studio pre-filled.
  3. **This week** — Mon–Sun strip, dots per platform, empty future days link to Studio.
  4. **Business results** — four calm tiles (the loud gradient hero is gone); Unavailable until leads exist.
  5. **Opportunities** and **What is working** (top posts with a *Follow up* action).
  6. **Performance details** — collapsed, remembered per browser; charts, supporting metrics, platform definitions, Sync now. Mounted only when opened, so it costs no requests otherwise.
- Removed: Platform comparison / Enquiry conversion / Revenue chart tabs (no data path existed), duplicate header buttons.

### Content Studio (Done)
- **Before:** generate drafts, then leave for Approvals to approve and schedule each platform version.
- **After:** same composer, plus an **Approve and schedule** card under every version: approve (with flag acknowledgement), account, time, quick picks (In 2 hours, Tomorrow 09:00, Next Monday 09:00 — plain shortcuts, not performance advice), Schedule or Publish now (still confirmed). After scheduling, the editor jumps to the next unscheduled platform. Unsaved edits hide the panel so the approved text is always the text shown.
- Studio accepts `?brief=&pillar=&platform=&mode=&from=` so any page can start a draft with context. A banner says where the brief came from.
- **Planned:** bulk "schedule all versions at suggested slots", hook/CTA quality checks, readability and duplicate checks beyond the existing flag.

### Approvals (Done, behaviour unchanged)
Now renders the shared `DecisionPanel`, so Studio and Approvals apply identical rules. Remains the catch-all queue.

### Strategist (Done)
Own page and nav item ("What to create next"). Every recommendation has **Draft a post from this**; evidence and correlation labels unchanged. Removed from the Automation tabs to avoid duplication.

### Inbox (Done)
Public questions and enquiry-like comments (platform comments and mentions only, never private or hand-logged messages) get **Answer in a post**: starts a draft that answers the question without naming or quoting the person's identity.

### Navigation (Done)
Today (Command Center, Analytics) · Create (Studio, Drafts, Calendar, Media) · Publish (Approvals, Publishing) · Engage (Inbox, Leads) · Grow (Strategist, Automation) · Setup (Accounts, Brand profile, Verified facts) · System (Playground, Activity, Roadmap). No route removed; `/strategist` added. Mobile bar: Today, Content, Calendar, Inbox, More.

### Shell (Done)
Page transition no longer waits for an exit animation before showing the next page (enter only, 150 ms).

## Interaction principles applied
- Every insight links to the action that resolves it (Draft this, Follow up, Answer in a post, Open slot).
- Nothing is invented: counts come from the user's records, cadence goal is labelled as the PRD goal, quick time picks are labelled as shortcuts, AI output is labelled AI.
- Empty states say what is missing and what produces it.

## Planned (not built)
| Item | Why deferred |
|---|---|
| Weekly plan generator (AI proposes 4–7 posts for the week) | Needs a live-model quality check first; ideas endpoint already feeds most of the value |
| Campaigns and revenue entries | Schema and attribution design needed (PRD modules 14, 16) |
| Hashtag, readability and hook scoring | Needs a model-quality decision; claims it cannot back with data would violate AI rules |
| Bulk edit / bulk schedule on Drafts | Medium effort; build after the single-post path is proven in daily use |
| Remove the Automation → Today tab (now duplicated by the Command Center) | Wait one cycle of real use before deleting a working view |
| Keyboard shortcuts (G then S for Studio etc.) | Low value until the page set is stable |
