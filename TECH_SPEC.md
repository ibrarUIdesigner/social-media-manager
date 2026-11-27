# TECH_SPEC — BrandPilot

## 1. Architecture
```
React + Vite + TS + Tailwind  --HTTPS-->  FastAPI
                                            |-- Services (domain logic)
                                            |-- Integrations (platform adapters)
                                            |-- AI layer (provider abstraction)
                                            |-- Scheduler / workers
                                            |-- PostgreSQL
                                            |-- (later) Redis + Celery
```
Single repo, two apps: `frontend/` and `backend/`.

## 2. Repo layout
```
brandpilot/
  AGENTS.md PRD.md TECH_SPEC.md DESIGN.md DATABASE_SCHEMA.md
  APP_FLOW.md IMPLEMENTATION_PLAN.md TASK_TRACKER.md
  frontend/
    src/
      components/ui/        reusable primitives
      features/<module>/    pages, hooks, api calls per module
      lib/ (api client, theme, utils)
  backend/
    app/
      api/                  routers per module
      core/                 config, security, logging
      models/               SQLAlchemy models
      schemas/              Pydantic models
      services/             business logic
      integrations/
        base.py             PlatformAdapter interface
        linkedin/ x/ facebook/ instagram/
      ai/
        base.py             AIProvider interface
        claude.py           default provider
        prompts/            versioned prompt templates
      workers/              scheduler jobs, report jobs
    alembic/                migrations
    tests/
```

## 3. Backend
- FastAPI, SQLAlchemy 2.x, Alembic, Pydantic v2.
- Auth: email/password (argon2), JWT access token in httpOnly cookie plus CSRF protection; refresh rotation.
- Every query scoped by `workspace_id`; enforced in a dependency, not per route.
- Config via environment variables; no secrets in repo.
- Structured JSON logging; secrets redacted.

## 4. Platform adapters
Common interface:
```python
class PlatformAdapter(Protocol):
    def auth_url(self, state: str) -> str: ...
    def exchange_code(self, code: str) -> TokenSet: ...
    def refresh(self, token: TokenSet) -> TokenSet: ...
    def publish(self, post: PublishRequest) -> PublishResult: ...
    def fetch_metrics(self, ref: PostRef) -> MetricsResult: ...   # returns only available metrics
    def fetch_account_stats(self) -> AccountStats: ...
    def fetch_comments(self, ref: PostRef) -> list[Comment]: ...
    capabilities: AdapterCapabilities  # what this account/tier can do
```
- `MetricsResult` carries `available` values and `unavailable` entries with reasons.
- Each adapter has a `fallback` mode: produce an export package (text + media) for manual posting when API access is missing.
- Rate-limit handling: read limit headers, back off, persist next-allowed time per account.

| Platform | Notes |
|---|---|
| LinkedIn | Share/Posts API; app approval needed; analytics scope may be limited |
| X | API v2; paid tier needed for reliable posting |
| Facebook | Graph API; Pages only |
| Instagram | Graph API; Business/Creator account linked to a Page; media required |

## 5. AI layer
- `AIProvider` interface: `generate(prompt, schema)`, `embed(text)` optional.
- Default: Claude via official SDK. Swappable by config.
- Prompt context builder assembles: brand profile, pillars, verified facts, recent performance summary, platform rules (length, tone, format).
- Structured outputs (JSON schema) for drafts: `{platform, text, hashtags, media_suggestion, claims[]}`.
- **Claim check step:** every item in `claims[]` must match a `verified_facts` row, else the draft is flagged `needs_review` and can never auto-publish.
- Content ideas: sources are RSS feeds, Hacker News, and Reddit through official APIs; stored with URL and fetch date.
- All AI calls logged (prompt version, model, token counts) without storing secrets.

## 6. Scheduling and publishing
- v1: APScheduler inside a worker process, jobs persisted in Postgres.
- v2: Celery + Redis. Job functions are plain functions taking IDs, so they move over unchanged.
- Publishing flow:
  1. Scheduler finds `publish_jobs` due and `approved` or auto-eligible.
  2. Acquire row lock; check idempotency key `(post_variant_id, platform_account_id)`.
  3. Check automation pause flags and rate limits.
  4. Call adapter `publish`.
  5. Write `publish_attempts` row (always), update variant status.
  6. On transient failure, retry with exponential backoff (max 5). On permanent failure, mark `failed` and notify.
- A variant with a stored platform post ID is never published again.

## 7. Security
- Social tokens encrypted at rest (AES-GCM via a key from env/secret manager); decrypted only in adapter calls.
- OAuth `state` validated; PKCE where supported.
- Rate limiting on auth routes; CORS restricted to the frontend origin.
- Input validation via Pydantic; output escaping in UI.
- Audit log for connection changes, automation changes, approvals.

## 8. Frontend
- React 18, Vite, TypeScript strict, Tailwind, React Router, TanStack Query for server state, React Hook Form + Zod for forms.
- Theme via CSS variables with `class="dark"` strategy; persisted preference plus system default.
- Accessibility: semantic landmarks, focus management, visible focus rings, labeled inputs, color contrast AA.
- Workspace switcher in the top bar; all data keyed by workspace ID.

## 9. Email reports
- Daily and weekly digest built from real stored data.
- SMTP via configurable provider (free tier options: Resend, Brevo, or Gmail SMTP for personal use).

## 10. Testing
- Backend: pytest; unit tests for services, adapter tests with recorded fixtures, scheduler idempotency tests (simulate double-fire and crash mid-publish).
- Frontend: Vitest + Testing Library for components; Playwright for key flows (login, create draft, approve, schedule).
- Manual live-check scripts per adapter for real credential verification.

## 11. Deployment (cost-conscious)
- Local dev: Docker Compose (Postgres, backend, frontend).
- Production candidates: single small VPS or a free-tier host for frontend plus a small backend host; managed Postgres free tier. HTTPS required for OAuth callbacks.

## 12. Environment variables (indicative)
`DATABASE_URL`, `SECRET_KEY`, `TOKEN_ENCRYPTION_KEY`, `AI_PROVIDER`, `ANTHROPIC_API_KEY`, `LINKEDIN_CLIENT_ID/SECRET`, `X_CLIENT_ID/SECRET`, `META_APP_ID/SECRET`, `SMTP_*`, `FRONTEND_ORIGIN`.
