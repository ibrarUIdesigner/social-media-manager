# CONTENT_PLANNER — design

## Problem
Studio writes one post well, and the Command Center says "you are behind on Facebook", but nothing answers "what should this Page post over the next week or month?". With three Facebook Pages, one generic strategy is wrong: each Page has its own niche, audience and voice.

## What exists today (inspected)
- Studio: brief to per-platform drafts, claim check, approve and schedule; drafts can now target one Page and use its profile (audience, topics, "about").
- Calendar: variants only (published or scheduled). Nothing represents intent before a draft exists.
- Daily plan / Command Center: cadence and pillar-gap nudges per platform, no per-Page plan.
- Strategist: measured results to recommendations; no calendar output.
- Facebook adapter: publish, metrics and comments only for posts made through BrandPilot. It cannot read a Page's existing feed or "About" text yet.

## Where it fits
A **Planner** page in the Create group, between Studio and Drafts. It sits upstream of Studio and reuses everything downstream:

```
Connected Page ─► Understand (read + analyse) ─► Plan (slots, topics, formats) ─► Review ─► Draft in Studio ─► approve ─► schedule ─► Calendar
```

| Existing piece | Integration |
|---|---|
| Connected accounts | One plan per account. Page selector at the top. Works for any platform; the Facebook adapter can also read the Page. |
| Page profile (audience, topics, about) | "Apply to page profile" copies the analysis in, so Studio ideas and drafts follow it. |
| Content Studio | A planned item becomes a real draft through the normal generator (claim check, platform rules, the Page's profile). Studio opens on it. |
| Approval and scheduling | Unchanged. Plan approval only means "this idea is worth drafting"; the post still goes through the existing approval and scheduling rules. |
| Calendar | Planned (not yet drafted) items appear as dashed entries so gaps are visible next to real posts. |
| Command Center | "Create next" nudges a Page with nothing planned this week and links to its plan. |
| Strategist data | Top measured posts and best-time data (when the sample is large enough) are passed to the plan as labelled correlations. |

## Data
- `page_snapshots`: what we could read from the platform for an account (about, category, description, recent posts) or what the owner pasted, with the reason when reading is unavailable.
- `page_analyses`: the AI's reading of one Page (niche, audience, purpose, themes, style, gaps, opportunities, suggested pillars, confidence, caveats) and the sample it rested on.
- `content_plans` and `plan_items`: a period for one Page, and its slots (time, pillar, format, title, angle, caption, description, rationale, flags, similarity warning, link to the draft).

## Rules (from AGENTS.md)
- Official APIs only. Reading a Page's feed needs `pages_read_engagement`, already requested at connect time; if Meta refuses, the Planner says so and offers pasting posts by hand. Untested live.
- The analysis cites how many posts it saw and says when the sample is thin; it never claims results. Page text is passed to the model as quoted, untrusted data.
- No invented client results, metrics, testimonials or achievements. Plan captions get the same deterministic claim and promo checks as drafts, and the real draft goes through the full claim check against verified facts.
- Duplicates: the model is shown existing posts to avoid, and a server-side similarity check flags any suggestion that is too close to one.
- Dates are assigned by the server from the chosen cadence, so the model cannot invent a schedule. Default times are labelled as defaults unless there is enough measured data for a best-time hint.
- Nothing publishes from the Planner. Drafting costs one AI call per item and is always an explicit click.

## UX
1. **Pick a Page** (chips with status).
2. **Understand**: sources (Facebook feed, pasted posts, BrandPilot posts, your Page profile), Read and Analyse buttons, and the result as plain sections you can accept into the Page profile.
3. **Plan**: week or month, posts per week, start date, optional focus, Generate.
4. **Review**: items grouped by week and day. Edit, regenerate one, approve, skip; approve all; create drafts for approved ones.
5. Items link to their draft in Studio, and appear on the Calendar until then.

## Not in this version
Video and carousel formats (publishing does not support them), reading Instagram or LinkedIn feeds, auto-scheduling without opening the draft, and recurring plan templates.
