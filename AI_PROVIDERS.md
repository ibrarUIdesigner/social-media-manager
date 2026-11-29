# AI_PROVIDERS — providers, models and routing

## What exists
Five providers behind one interface (`generate(system, prompt, max_tokens)`): **Gemini, Groq, Mistral, Cloudflare Workers AI, OpenRouter** (Claude remains available through `AI_PROVIDER=claude`). Every AI feature (Studio, repurposing, ideas, image prompts, Planner, Strategist, reply suggestions) calls `get_ai_provider(task)` and gets a `RoutedProvider` that behaves like a single provider.

| Provider | Endpoint | Auth | Notes |
|---|---|---|---|
| Gemini | `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | `x-goog-api-key` | unchanged |
| Groq | `api.groq.com/openai/v1/chat/completions` | Bearer | unchanged |
| Mistral | `api.mistral.ai/v1/chat/completions` | Bearer | typed content chunks are joined, thinking chunks dropped |
| OpenRouter | `openrouter.ai/api/v1/chat/completions` | Bearer | optional `X-Title` and `HTTP-Referer`; an upstream error inside a 200 is treated as an error |
| Cloudflare Workers AI | `api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions` | Bearer | needs the **Account ID** as well as the token |

Model ids are never hard-coded. **Add models** lists what each provider's own endpoint returns for your key (`GET /v1/models` for Mistral, `/api/v1/models` for OpenRouter, `/openai/v1/models` for Groq, `/v1beta/models` for Gemini, `/accounts/{id}/ai/models/search` for Cloudflare). **Test** sends one tiny real request to that exact model.

## Keys
Entered on **AI models** (stored AES-GCM encrypted in `platform_settings`, write-only, overriding `.env`) or set in `backend/.env`. They never reach the frontend, logs, audit entries or API responses; provider errors carry the HTTP status only. `TOKEN_ENCRYPTION_KEY` stays in `.env`.

## Routing
- **Tasks:** Writing posts (`content`), Repurposing (`adapt`), Short rewrites and replies (`short`), Post ideas (`ideas`), Content planning (`plan`), Analysis and strategy (`analysis`), and "Everything else" (`default`). Each has a short hint about what to weigh; the hint is guidance for you, not an assumption about any model.
- **A route** is an ordered list of your models plus an order rule: *in my order*, *cheapest first* (by prices you entered) or *fastest first* (by speed observed in this process).
- **Resolution:** the task's route, else the "Everything else" route, else the single provider from `AI_PROVIDER` (exactly the old behaviour). With nothing configured the error says so.
- **One model per request.** The first model answers. A later model is tried only if the first fails **and** the route allows fallback **and** that model is marked *Fallback*. Models you did not list or mark are never used, so costs and preferences are never silently overridden.
- **Failure handling:** timeouts retry once; 5xx and connection errors retry up to `AI_MAX_RETRIES` (default 2) with backoff; a rate limit with `Retry-After` up to 5 s is waited out once. Rate limits, rejected keys and exhausted retries move on to the next allowed model; a rejected request (HTTP 400/404/422, for example a prompt too long) is not retried elsewhere. A model that was rate limited or failed rests (60 s / 30 s; 5 min for a rejected key) so it is not hammered, unless it is the only choice.
- **Timeouts:** `AI_TIMEOUT_SECONDS` (default 60).

## Usage and cost
Each call is stored with the provider that answered, the model, tokens and, when fallback happened, the trail (`mistral:ratelimited`). Cost uses the model's own prices when you entered them, else the global `AI_PRICE_*` values, else it shows Unavailable. Nothing is guessed.

## Tested, and not
- Unit-tested with mock HTTP: every provider's request and response format, typed errors without key leakage, model lists, retries, fallback rules, rest periods, strategies, route resolution, the settings API, task wiring, usage records.
- Live on 2026-11-29 with the supplied keys: model lists for Mistral, OpenRouter, Gemini, Groq; a one-word reply from OpenRouter (a free model) and Groq. **Mistral** listed models but answered HTTP 402 (the account has no credit). **Cloudflare** is not checked: it needs the Account ID, and the token is rejected by the user-token verify endpoint (which does not apply to account tokens, so this is inconclusive). **Gemini**: the model list includes models the key cannot call (a 404 for `gemini-2.5-flash`); use Test to find ones that work.
- Not built: streaming, per-request user model choice in the Studio UI, long-form as a separate task (long outputs are covered by the plan and content routes), cross-process cooldown sharing (state is per backend process).
