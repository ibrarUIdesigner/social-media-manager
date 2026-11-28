# BrandPilot

Personal AI-powered social media marketing and client acquisition platform. See `PRD.md`, `TECH_SPEC.md` and `IMPLEMENTATION_PLAN.md`; working rules are in `AGENTS.md`.

**Status:** Phase 0 and Phase 1 built (auth, workspaces, brand profile, verified facts, audit log, AI provider abstraction, app shell). Nothing publishes yet.

## Run locally (Windows PowerShell)

Backend (FastAPI, SQLite for local dev):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Frontend (Vite dev server proxies `/api` to the backend):

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and register. To enable the AI playground set `AI_PROVIDER=claude` and `ANTHROPIC_API_KEY` in `backend/.env`.

## Connecting social accounts (Phase 2)
1. Generate `TOKEN_ENCRYPTION_KEY` (command in `backend/.env.example`) and put it in `backend/.env`.
2. Create a developer app per platform and register this redirect URI (replace the origin if you changed `FRONTEND_ORIGIN`):
   - `http://localhost:5173/api/oauth/linkedin/callback`
   - `http://localhost:5173/api/oauth/x/callback`
   - `http://localhost:5173/api/oauth/facebook/callback` and `.../instagram/callback` (same Meta app)
3. Put the client ids/secrets in `backend/.env`, restart the backend, then use **Accounts**.
Without credentials, every platform can still be added in fallback mode (draft and export only).

## Media and publishing (Phase 4)
- Publishing starts **paused** for every workspace. Open **Publishing** and press Resume when you are ready; scheduled posts wait safely while paused.
- Uploaded media is stored in `backend/storage/` (git-ignored). Override with `MEDIA_DIR`.
- The scheduler runs inside the API process and checks for due posts every 30 seconds (`SCHEDULER_INTERVAL_SECONDS`). Set `SCHEDULER_ENABLED=false` to turn it off.
- Instagram fetches images from a public URL. Set `PUBLIC_MEDIA_BASE_URL` to a publicly reachable HTTPS address of this backend (for example a tunnel). Leave it blank and Instagram publishing stays unavailable.
- Every publishing attempt is logged and kept. If the app crashes mid-publish, the post is marked failed and you confirm before it is retried, to avoid a duplicate.

## Analytics (Phase 5)
- Metrics are captured automatically about every 3 hours (`ANALYTICS_INTERVAL_MINUTES`) and on demand with **Sync now**. Each capture is a new snapshot, so history is kept.
- Only values a platform returned are shown. Anything else reads **Unavailable** with the reason (permission, API tier, not supported, not yet available). LinkedIn analytics need a separate LinkedIn approval, so they stay Unavailable until you have it.
- Impressions, reach and views are different measurements and are never added together. Open **How is this calculated?** on any KPI to see its formula, version and inputs.
- Best-time suggestions only appear after 15 posts with engagement data (5 per time slot), and they show association, not proof.

## Engagement and leads (Phase 6)
- **Inbox** pulls comments (Facebook, Instagram) and mentions (X) every 30 minutes (`INBOX_INTERVAL_MINUTES`) and on **Sync now**. Only posts published through BrandPilot in the last 14 days are read. LinkedIn comments need LinkedIn's separate approval, and there is no direct message API, so use **Log a message** for DMs and emails.
- Labels such as "Possible enquiry" come from simple keyword rules. They are guesses; change them if they are wrong. Spam gets no draft.
- **Suggest a reply** drafts from your brand profile and verified facts. Nothing is sent until you approve the exact text, tick any review flags and press send. BrandPilot only answers people who wrote to you and never starts a conversation. Sending is capped per account per hour (`REPLY_HOURLY_LIMIT`).
- Reading and replying to Facebook comments needs `pages_read_user_content` and `pages_manage_engagement` (Instagram: `instagram_manage_comments`). They are not requested by default so existing connections keep working. Set `META_REQUEST_ENGAGEMENT_SCOPES=true`, then reconnect the account. Until then the Inbox says which permission is missing. Meta app review may be required outside development mode.
- **Leads** are created by you (from a message or by hand). A lead's source is "first seen" (BrandPilot saw the first message), "reported" (you said how they found you) or unknown. This shows association, not proof a post caused the sale.
- Revenue only counts won leads that have a source and a deal value you entered. Currencies are never mixed or converted.

## Automation (Phase 7)
- **Today** lists what needs you: failures, messages, follow-ups, approvals and gaps in your schedule. It comes from your own records, not AI.
- **Auto-publish** is off until you switch it on for a platform. Only routine drafts you add to the queue are published, within your daily cap, and pauses and quiet hours still apply. Editing a draft removes it from the queue. Important or sensitive content always waits for your approval.
- **AI strategist** analyses your measured data and lists the numbers behind every recommendation. It needs at least 5 posts with engagement data and shows patterns as correlations.
- **Email report** goes only to your own address and needs `SMTP_HOST` and `SMTP_FROM` in `backend/.env`. The in-app preview works without it.
- The bell shows new messages that need you, due follow-ups, failed posts and accounts to reconnect. It refreshes every `AUTOMATION_INTERVAL_MINUTES` (default 10).

## Tests

```powershell
cd backend; .\.venv\Scripts\python -m pytest
cd frontend; npm test
```

## Interactive UI features
Command palette (Ctrl/Cmd+K), animated workspace switcher, collapsible sidebar with sliding active indicator, live brand-profile preview, chip inputs, animated setup progress ring, spotlight cards, toasts, theme toggle without flash, mobile bottom bar with sheets. Motion respects `prefers-reduced-motion`.
