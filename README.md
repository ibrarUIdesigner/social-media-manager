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

## Tests

```powershell
cd backend; .\.venv\Scripts\python -m pytest
cd frontend; npm test
```

## Interactive UI features
Command palette (Ctrl/Cmd+K), animated workspace switcher, collapsible sidebar with sliding active indicator, live brand-profile preview, chip inputs, animated setup progress ring, spotlight cards, toasts, theme toggle without flash, mobile bottom bar with sheets. Motion respects `prefers-reduced-motion`.
