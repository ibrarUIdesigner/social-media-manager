# AI_PROVIDERS — providers, models and routing

## What exists
Seven providers behind one interface (`generate(system, prompt, max_tokens)`): **Gemini, Groq, Mistral, Cloudflare Workers AI, OpenRouter, Eden AI, AI/ML API** (Claude remains available through `AI_PROVIDER=claude`). Every AI feature (Studio, repurposing, ideas, image prompts, Planner, Strategist, reply suggestions) calls `get_ai_provider(task)` and gets a `RoutedProvider` that behaves like a single provider.

| Provider | Endpoint | Auth | Notes |
|---|---|---|---|
| Gemini | `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | `x-goog-api-key` | unchanged |
| Groq | `api.groq.com/openai/v1/chat/completions` | Bearer | unchanged |
| Mistral | `api.mistral.ai/v1/chat/completions` | Bearer | typed content chunks are joined, thinking chunks dropped |
| OpenRouter | `openrouter.ai/api/v1/chat/completions` | Bearer | optional `X-Title` and `HTTP-Referer`; an upstream error inside a 200 is treated as an error |
| Eden AI | `api.edenai.run/v3/chat/completions` | Bearer | `vendor/model` ids; list from `/v3/models` (prices per token, so zero-priced models show as free); many reasoning models |
| AI/ML API | `api.aimlapi.com/v1/chat/completions` | Bearer | list from `/v1/models` (chat models only; no prices given); needs account credit |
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

## Current routes (set 2026-11-29 from a live benchmark)
One realistic call per model: the planner's strict JSON format for three ideas, timed, then read for writing. Results (free models, Facebook-page style prompt): `gpt-oss-120b` 2.3 s, `gpt-oss-20b` 1.9 s, `allam-2-7b` 1.2 s (generic writing), `particle-1` 5 s, `ernie-5.5-flash` 10 s, `lfm-3-1.7b` 9 s (hashtag-stuffed, generic), `nemotron-3.5-super-vl` 10 s, `nemotron-3-ultra` 19 s, `nemotron-3.5-lightning` 18 s, `flint` 58 s. All returned valid JSON once given token headroom. **Not usable yet:** `gemma-4-26b/31b` (OpenRouter) and `qwen3.8-27b` (Groq) answered HTTP 429 on every try, so they are in the catalog but in no route.

| Job | Primary | Fallbacks (in order) |
|---|---|---|
| Writing posts | Groq gpt-oss-120b | ernie-5.5-flash, particle-1 |
| Repurposing | Groq gpt-oss-120b | particle-1, ernie-5.5-flash |
| Short rewrites and replies | Groq gpt-oss-20b (fastest good) | gpt-oss-120b, particle-1 |
| Post ideas | particle-1 | ernie-5.5-flash, gpt-oss-120b |
| Content planning | Groq gpt-oss-120b | ernie-5.5-flash, nemotron-3.5-super-vl |
| Analysis and strategy | Groq gpt-oss-120b | nemotron-3-ultra, ernie-5.5-flash |
| Everything else | Groq gpt-oss-120b | gpt-oss-20b, particle-1 |

This is one small sample read by eye, not a quality ranking: change the order on the AI models page whenever your own results say otherwise. Fallbacks send your prompt to a second provider (OpenRouter), which is why each fallback model has to be switched on.

Reasoning models can spend the whole output budget thinking and return nothing (seen on OpenRouter's free models). Mistral, OpenRouter and Cloudflare therefore get x2, x4 and x2 token headroom, like Gemini and Groq already had; it is a ceiling, not extra spend.

## Eden AI and AI/ML API (added 2026-11-29)
Both are gateways to many vendors' models through one OpenAI-style endpoint. Some models behind them reject a system message, so on a 400/422 the request is retried once with the system text folded into the user message (only for these two). Out-of-credit responses are reported as "out of credit" without echoing the provider's message.
- **Eden AI** (key works): 1,317 text models listed, only 11 zero-priced. Added the general ones: `google/gemma-4-31b-it` and `google/gemma-4-26b-a4b-it` (valid JSON in 29-35 s, reasoning-heavy), `ovhcloud/Olala-v1.0-mini-7A1B` (8 s, weak writing, unrouted). `cohere/command-a-reasoning` answered 429 and `together_ai/Prism-ML/Ternary-Bonsai-27B` timed out at 60 s, so both are unrouted. Gemma 4 31B and 26B are appended as last-resort fallbacks (these two also gave 429 through OpenRouter).
- **AI/ML API** (key valid, models listed, **account out of funds**: HTTP 403 "run out of funds"). Configured but nothing is routed to it until the account has credit.

## Image prompts and image generation (added 2026-11-29)
- **Image prompt** (`image-prompt-v3`): written from the full post, its topic, pillar, CTA and hashtags, plus the brand (name, tone), the Page (name, audience, focus) and the visual identity: hex colours (Page overrides brand) and style notes. A fixed set of composition rules (one focal point, headline > subline > CTA hierarchy, 8% margins, 4.5:1 text contrast, fixed colour roles) keeps every image in the same family. On-image text only uses words from the post.
- **Generate image** (`POST /api/variants/{id}/generate-image`, `GET /api/image-models`): Gemini (`generateContent` with IMAGE output), OpenRouter (`modalities: [image, text]`), AI/ML API (`/images/generations`), Cloudflare Workers AI (`ai/run/@cf/...`). Eden AI, Mistral and Groq are not wired for images. The owner picks the model; there is no silent fallback between image models. Results are saved to the media library (category `generated`) and attached to the version, which sends an approved or scheduled post back to review.
- **Untested live**: with the keys available on 2026-11-29 none could produce an image (Gemini image models: quota 429; OpenRouter image models: need at least $1 credit; AI/ML API: no funds; Cloudflare token rejected). Request and response shapes follow provider documentation and are covered by mocked tests only.

## Tested, and not
- Unit-tested with mock HTTP: every provider's request and response format, typed errors without key leakage, model lists, retries, fallback rules, rest periods, strategies, route resolution, the settings API, task wiring, usage records.
- Live on 2026-11-29 with the supplied keys: model lists for Mistral, OpenRouter, Gemini, Groq; a one-word reply from OpenRouter (a free model) and Groq. **Mistral** listed models but answered HTTP 402 (the account has no credit). **Cloudflare** is not checked: it needs the Account ID, and the token is rejected by the user-token verify endpoint (which does not apply to account tokens, so this is inconclusive). **Gemini**: the model list includes models the key cannot call (a 404 for `gemini-2.5-flash`); use Test to find ones that work.
- Not built: streaming, per-request user model choice in the Studio UI, long-form as a separate task (long outputs are covered by the plan and content routes), cross-process cooldown sharing (state is per backend process).
