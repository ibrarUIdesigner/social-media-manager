export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Thrown when the request never got a response (offline, backend down, DNS, CORS). */
export class NetworkError extends ApiError {
  constructor() {
    super(0, typeof navigator !== 'undefined' && !navigator.onLine
      ? "You're offline. Check your connection and try again."
      : "Can't reach the server. Check your connection and try again.")
  }
}
export type ErrorKind = 'offline' | 'network' | 'auth' | 'forbidden' | 'notfound' | 'server' | 'generic'
/** Gateway errors mean the backend is down behind the proxy. */
export const isNetworkError = (e: unknown): boolean => e instanceof ApiError && (e.status === 0 || e.status === 502 || e.status === 504)
export function errorKind(e: unknown): ErrorKind {
  if (!(e instanceof ApiError)) return 'generic'
  if (isNetworkError(e)) return typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'network'
  if (e.status === 401) return 'auth'
  if (e.status === 403) return 'forbidden'
  if (e.status === 404) return 'notfound'
  if (e.status >= 500) return 'server'
  return 'generic'
}

let workspaceId: string | null = null
export function setActiveWorkspace(id: string | null) {
  workspaceId = id
}

function csrf(): string {
  const m = document.cookie.match(/(?:^|; )bp_csrf=([^;]+)/)
  return m ? decodeURIComponent(m[1]) : ''
}

function messageOf(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const d = (body as { detail: unknown }).detail
    if (typeof d === 'string') return d
    if (Array.isArray(d) && d[0] && typeof d[0] === 'object' && 'msg' in d[0]) {
      return String((d[0] as { msg: unknown }).msg)
    }
  }
  return fallback
}

async function raw(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'X-CSRF-Token': csrf() }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (workspaceId) headers['X-Workspace-Id'] = workspaceId
  try {
    return await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new NetworkError()
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await raw(method, path, body)
  // Retry once after refreshing the session. /auth/me must be included (it is how an
  // expired access token is detected on page load); login/refresh/logout must not loop.
  if (res.status === 401 && (!path.startsWith('/auth/') || path === '/auth/me')) {
    const r = await raw('POST', '/auth/refresh')
    if (r.ok) res = await raw(method, path, body)
  }
  if (res.status === 204) return undefined as T
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, messageOf(data, `Request failed (${res.status})`))
  return data as T
}

export const get = <T>(p: string) => api<T>('GET', p)
export const post = <T>(p: string, b?: unknown) => api<T>('POST', p, b)
export const put = <T>(p: string, b: unknown) => api<T>('PUT', p, b)
export const patch = <T>(p: string, b: unknown) => api<T>('PATCH', p, b)
export const del = <T = void>(p: string) => api<T>('DELETE', p)

export interface User { id: string; email: string; display_name: string }
export interface Workspace { id: string; type: 'personal' | 'agency'; name: string; slug: string; timezone: string }
export interface BrandProfile {
  display_name: string; headline: string; bio: string; tone: string; audience: string
  services: string[]; pillars: string[]; ctas: string[]; banned_topics: string[]; links: string[]
  visual_style: string; brand_colors: string[]
  is_confirmed: boolean; updated_at: string
}
export interface Fact { id: string; statement: string; source_note: string; verified_at: string; is_active: boolean }
export interface AuditEntry { id: string; action: string; entity_type: string; entity_id: string; details: Record<string, unknown>; created_at: string }
export interface AITestResult { text: string; model: string; input_tokens: number | null; output_tokens: number | null; facts_in_context: number }

export type Platform = 'linkedin' | 'x' | 'facebook' | 'instagram'
export type AccountStatus = 'connected' | 'expired' | 'error' | 'disconnected' | 'fallback'
export interface SocialAccount {
  id: string; platform: Platform; mode: 'api' | 'fallback'; handle: string; display_name: string
  status: AccountStatus; status_detail: string; capabilities: Record<string, unknown>
  connected_at: string | null; last_checked_at: string | null
  audience: string; pillars: string[]; focus: string
  visual_style: string; brand_colors: string[]
}
export interface ImageModelOption { provider: string; model_id: string; label: string }
export interface ImageModels { models: ImageModelOption[]; unsupported: string[]; note: string }
export interface PlatformInfo { platform: Platform; label: string; configured: boolean; env_vars: string[] }
export interface PlatformsResponse { platforms: PlatformInfo[]; encryption_ready: boolean }

export interface ConfigField {
  key: string; label: string; kind: 'text' | 'secret' | 'url' | 'bool' | 'version'; help: string; placeholder: string
  source: 'app' | 'env' | 'unset'; is_set: boolean; value: string | boolean | null
}
export interface ConfigGroup {
  id: string; label: string; platforms: Platform[]; docs_url: string; steps: string[]; fields: ConfigField[]
  redirect_uris: { platform: Platform; uri: string }[]; configured: boolean | null
}
export interface PlatformConfig { encryption_ready: boolean; groups: ConfigGroup[] }

export type Importance = 'routine' | 'important' | 'sensitive'
export type VariantStatus = 'draft' | 'needs_review' | 'approved' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled'
export interface Claim { text: string; fact_id: string | null; fact_statement: string | null; verified: boolean }
export interface Variant {
  id: string; platform: Platform; body: string; hashtags: string[]; cta: string; media_suggestion: string
  status: VariantStatus; importance: Importance; requires_approval: boolean
  claims: Claim[]; claims_verified: boolean; flags: string[]; problems: string[]
  ai_metadata: Record<string, unknown>; scheduled_for: string | null; updated_at: string
  media: { id: string; name: string; mime: string; width: number | null; height: number | null; alt: string }[]
  social_account_id: string | null; platform_post_id: string | null; published_at: string | null
  next_attempt_at: string | null; last_error: string; attempt_count: number
}
export interface ContentItem {
  id: string; title: string; pillar: string; target_audience: string; brief: string
  mode: 'generate' | 'repurpose'; importance: Importance; created_at: string
  variants: Variant[]; missing_platforms: Platform[]
}
export interface PlatformRule {
  label: string; max_chars: number; thread: boolean; max_hashtags: number; ideal_hashtags: string
  media_required: boolean; style: string; cta_style: string; media_format: string; ideal_length: string
}
export interface GenerateRequest {
  mode: 'generate' | 'repurpose'; brief: string; pillar: string; audience: string
  platforms: Platform[]; instruction: string; accounts?: Record<string, string>
}
export interface AIUsage {
  calls: number; failed_calls: number; input_tokens: number; output_tokens: number
  cost_usd: number | null; cost_note: string
  by_feature: { feature: string; calls: number; input_tokens: number; output_tokens: number }[]
}

/** Multipart upload via XHR so the UI can show real byte progress (fetch cannot). */
export function upload<T>(path: string, form: FormData, onProgress?: (fraction: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api${path}`)
    xhr.withCredentials = true
    xhr.setRequestHeader('X-CSRF-Token', csrf())
    if (workspaceId) xhr.setRequestHeader('X-Workspace-Id', workspaceId)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total) }
    xhr.onerror = () => reject(new NetworkError())
    xhr.onload = () => {
      let data: unknown = null
      try { data = JSON.parse(xhr.responseText) } catch { /* non-JSON body */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T)
      else reject(new ApiError(xhr.status, messageOf(data, `Upload failed (${xhr.status})`)))
    }
    xhr.send(form)
  })
}

export type MediaCategory =
  | 'brand_graphics' | 'agency_graphics' | 'portfolio_screenshots' | 'project_videos' | 'carousels'
  | 'infographics' | 'logos' | 'templates' | 'generated' | 'uploaded'
export interface MediaAsset {
  id: string; category: MediaCategory; original_name: string; mime_type: string; size_bytes: number
  width: number | null; height: number | null; duration_seconds: number | null
  alt_text: string; tags: string[]; created_at: string; in_use: number
}
export interface ReviewEntry { item_id: string; title: string; pillar: string; account_handle: string | null; variant: Variant }
export interface CalendarEntry {
  variant_id: string; item_id: string; title: string; platform: Platform; status: VariantStatus
  importance: Importance; when: string | null; account_handle: string | null; account_id: string | null; last_error: string
}
export interface Attempt {
  id: string; variant_id: string; title: string; platform: Platform; attempt_no: number; started_at: string
  finished_at: string | null; outcome: 'started' | 'success' | 'transient_error' | 'permanent_error' | 'skipped'
  http_status: number | null; error_code: string; error_message: string; response_excerpt: string
}
export interface AutomationRow {
  platform: Platform | null; is_paused: boolean; paused_reason: string; daily_post_limit: number | null
  quiet_start: string | null; quiet_end: string | null; max_retries: number
}
export interface Automation { workspace: AutomationRow; platforms: AutomationRow[]; scheduler_enabled: boolean; external_cron: boolean }

// ---------------------------------------------------------------- analytics
export interface Kpi {
  name: string; label: string; group?: string; unit?: 'count' | 'percent'; value: number | null
  formula?: string; formula_version?: string; inputs?: Record<string, unknown>
  coverage?: { with: number; total: number } | null; reason: string | null
}
export interface FollowerPoint { date: string; platform: Platform; account: string; value: number }
export interface PostDay { date: string; posts: number; impressions: number | null; reach: number | null; engagements: number | null }
export interface AggMetric { value: number | null; posts_with: number; posts_total: number }
export interface PlatformStats {
  platform: Platform; connected_accounts: number; posts_published: number; followers: number | null
  impressions: AggMetric; reach: AggMetric; views: AggMetric; engagements: AggMetric
  engagement_rate_impressions: number | null; engagement_rate_reach: number | null
  definitions: Record<string, string>
}
export interface AnalyticsOverview {
  days: number; last_synced: string | null; kpis: Kpi[]; business: BusinessKpi[]
  followers_series: FollowerPoint[]; posts_series: PostDay[]; platforms: PlatformStats[]
}
export interface PostMetricsRow {
  variant_id: string; item_id: string; title: string; platform: Platform; published_at: string
  platform_post_id: string; metrics: Record<string, number>; unavailable: Record<string, string>
  derived: { engagements: number | null; engagement_rate_impressions: number | null; engagement_rate_reach: number | null }
  captured_at: string | null; rank: number | null; leads: number | null
  account_id: string | null; account_name: string; excerpt: string; url: string | null
  vs_median: number | null; standout: boolean
}
export interface PostsComparison { needed: number; standout_ratio: number; enough: boolean; measured: number }
export interface BestTimes {
  sufficient: boolean; samples: number; min_total: number; min_per_bucket: number; metric: string; caveat: string
  reason: string | null; hours: { label: string; posts: number; avg_engagement_rate: number }[]
  days: { label: string; posts: number; avg_engagement_rate: number }[]
}
export interface SyncSummary { accounts_synced: number; posts_synced: number; gaps: number; errors: string[]; skipped: string[]; last_synced: string | null }

// ---------------------------------------------------------------- engagement (inbox, leads)
export interface BusinessKpi {
  name: string; label: string; value: number | null; unit: string; formula: string
  reason: string | null; coverage: string | null
}
export type InboxIntent = 'question' | 'lead_signal' | 'complaint' | 'praise' | 'spam' | 'other'
export type InboxStatus = 'new' | 'replied' | 'ignored' | 'resolved'
export interface PostRef { id: string; title: string; body: string; platform: Platform }
export interface Reply {
  id: string; inbox_item_id: string; body: string; source: 'ai' | 'user'
  status: 'draft' | 'approved' | 'sending' | 'sent' | 'failed'; importance: Importance
  flags: string[]; claims: Claim[]; acknowledged_flags: string[]; problems: string[]; max_chars: number
  approved_at: string | null; sent_via: '' | 'platform' | 'manual'; platform_reply_id: string | null
  sent_at: string | null; last_error: string; outcome_unknown: boolean
  ai_metadata: { model?: string; needs_human?: boolean; reason?: string }; updated_at: string
}
export interface InboxItem {
  id: string; platform: Platform; account_handle: string | null; source: 'platform' | 'manual'
  kind: 'comment' | 'mention' | 'message'; author_handle: string; author_name: string; body: string
  received_at: string; status: InboxStatus; intent: InboxIntent; intent_source: 'rules' | 'user'
  priority: 'normal' | 'high'; flags: string[]; lead_id: string | null; post: PostRef | null
  replied_at: string | null; reply: Reply | null
}
export interface InboxDetail extends InboxItem { replies: Reply[]; earlier: InboxItem[]; can_send_on_platform: boolean }
export interface InboxAccountState {
  account_id: string; platform: Platform; handle: string; status: string; last_synced_at: string | null
  unavailable_reason: string; detail: string; last_new_items: number
}
export interface InboxSummary {
  open: number; high_priority: number; possible_enquiries: number; spam: number; total: number
  last_synced: string | null; accounts: InboxAccountState[]
}
export interface InboxSyncResult {
  accounts: number; new_items: number; errors: string[]; skipped: string[]
  unavailable: { platform: Platform; reason: string; detail: string }[]; last_synced: string | null
}
export type LeadStage = 'new' | 'contacted' | 'qualified' | 'proposal' | 'won' | 'lost'
export type LeadChannel = 'post' | 'dm' | 'mention' | 'referral' | 'search' | 'other'
export interface LeadEvent { id: string; kind: string; from_stage: string; to_stage: string; note: string; created_at: string }
export interface Lead {
  id: string; name: string; handle: string; platform: Platform | ''; company: string; service_interest: string
  stage: LeadStage; notes: string; value_amount: number | null; currency: string
  next_follow_up_at: string | null; follow_up_due: boolean; lost_reason: string; closed_at: string | null
  attribution_kind: 'recorded' | 'self_reported' | 'unknown'; attribution_channel: LeadChannel | ''
  attribution_note: string; source_post: PostRef | null; source_inbox_item_id: string | null
  first_touch_at: string | null; created_at: string; updated_at: string
}
export interface LeadDetail extends Lead { events: LeadEvent[] }
export interface FunnelRate { value: number | null; reason: string | null; n: number; of: number }
export interface LeadKpis {
  days: number; kpis: BusinessKpi[]
  funnel: { days: number; counts: Record<LeadStage, number>; total: number; rates: Record<string, FunnelRate> }
}
export interface Attribution {
  days: number; total_leads: number; unknown_source: number; caveat: string; note: string
  platforms: { platform: Platform | 'other'; leads: number; won: number; won_value: number | null; won_with_value: number }[]
  channels: { channel: string; leads: number; won: number }[]
  posts: { variant_id: string; title: string; platform: Platform; pillar: string; leads: number; won: number }[]
  pillars: { pillar: string; leads: number; won: number }[]
}

export interface PostIdea { title: string; brief: string; pillar: string; why: string }
export interface IdeasResult {
  ideas: PostIdea[]
  based_on: { verified_facts: number; recent_posts: number; measured_top_posts: number; audience_questions: number }
}

// ---------------------------------------------------------------- automation (phase 7)
export interface AppNotification {
  id: string; kind: string; severity: 'info' | 'warn' | 'urgent'; title: string; body: string
  link: string; created_at: string; read: boolean
}
export interface NotificationList { unread: number; items: AppNotification[] }
export interface PlanItem { kind: string; title: string; detail: string; link: string; priority: 'high' | 'normal' | 'low' }
export interface DailyPlan { date: string; items: PlanItem[]; create_next: PlanItem[]; generated_at: string }
export interface AutoCandidate { id: string; title: string; platform: Platform; body: string; queued: boolean; blockers: string[] }
export interface AutoStatus {
  workspace_paused: boolean
  platforms: { platform: Platform; enabled: boolean; daily_cap: number; account_connected: boolean; paused: boolean }[]
  queue: AutoCandidate[]; candidates: AutoCandidate[]
}
export interface Evidence { id: string; label: string; value: number | string | null; coverage: string | null }
export interface Recommendation {
  action: string; rationale: string; type: 'observation' | 'correlation' | 'experiment'
  confidence: 'low' | 'medium' | 'high'; causal_language: boolean; evidence: Evidence[]
}
export interface StrategyReport {
  id: string; created_at: string; period_days: number; summary: string; recommendations: Recommendation[]
  missing_data: { id: string; label: string; reason: string }[]
  sample: { measured_posts: number; days: number; metrics_given: number; metrics_missing: number; recommendations_dropped: number }
  model: string | null
}
export interface ReportSettings {
  enabled: boolean; weekday: number; weekday_name: string; include_strategy: boolean; last_sent_at: string | null
  last_error: string; smtp_configured: boolean; recipient: string; send_hour: number
}
export interface ReportPreview { subject: string; sections: { title: string; lines: string[]; note: string }[] }


// ---------------------------------------------------------------- content planner
export type PlanFormat = 'text' | 'photo' | 'link' | 'question' | 'list' | 'behind_the_scenes'
export type PlanItemStatus = 'suggested' | 'approved' | 'skipped' | 'drafted'
export interface PlannerAccount {
  id: string; platform: Platform; name: string; handle: string; mode: 'api' | 'fallback'; analysed: boolean
  plan: { total: number; approved: number; drafted: number; next: string | null } | null
}
export interface PageSnapshotInfo {
  read: boolean; platform_posts: number; pasted_posts: number; about: string; category: string
  fetched_at: string | null; unavailable_reason: string; detail: string; pasted_preview: string[]
}
export interface PageAnalysisInfo {
  id: string; created_at: string; model: string | null
  sample: { platform_posts: number; pasted_posts: number; brandpilot_posts: number; posts_used: number; has_about: boolean; has_owner_profile: boolean }
  niche: string; purpose: string; audience: string; themes: string[]
  style: { tone: string; typical_length: string; formats: string[]; hooks: string }
  strengths: string[]; gaps: string[]; opportunities: string[]; suggested_pillars: string[]
  confidence: 'low' | 'medium' | 'high'; caveats: string[]
}
export interface PlanItemInfo {
  id: string; plan_id: string; account_id: string; position: number; scheduled_for: string; time_note: string
  pillar: string; format: PlanFormat; title: string; brief: string; caption: string; description: string
  rationale: string; flags: string[]; similar_to: string; status: PlanItemStatus
  draft: { item_id: string; status: VariantStatus | null } | null
}
export interface ContentPlanInfo {
  id: string; account_id: string; period: 'week' | 'month'; start_date: string; posts_per_week: number
  focus: string; created_at: string; items: PlanItemInfo[]
}
export interface PlannerPageData {
  account: { id: string; platform: Platform; name: string; handle: string; mode: 'api' | 'fallback'; audience: string; pillars: string[]; focus: string }
  snapshot: PageSnapshotInfo; analysis: PageAnalysisInfo | null; plan: ContentPlanInfo | null
}
export interface PlannedCalendarEntry { id: string; account_id: string; platform: Platform; account_name: string; title: string; format: PlanFormat; status: PlanItemStatus; when: string }


// ---------------------------------------------------------------- AI models and routing
export interface AiProviderInfo {
  id: string; label: string; configured: boolean; group: string | null; is_legacy_default: boolean
  sources: Record<string, 'app' | 'env' | 'unset'>; missing: string[]
}
export interface AiModelInfo {
  id: string; provider: string; model_id: string; label: string; enabled: boolean; allow_fallback: boolean
  price_in_per_mtok: number | null; price_out_per_mtok: number | null; ready: boolean; observed_ms: number | null
}
export interface AiRouteInfo {
  task: string; label: string; hint: string; model_ids: string[]; strategy: 'manual' | 'cheapest' | 'fastest'; fallback: boolean
  effective: { source: string; chain: { provider: string; model: string; role: 'primary' | 'fallback' | 'unused' }[]; error?: string }
}
export interface AiConfig {
  providers: AiProviderInfo[]; models: AiModelInfo[]; routes: AiRouteInfo[]
  cooldowns: { provider: string; model: string; seconds: number; reason: string }[]
  legacy: { provider: string; model: string } | null
}
export interface AvailableModel { id: string; label: string; context: number | null; price_in?: number | null; price_out?: number | null; free?: boolean }
export interface AiTestResult { ok: boolean; error?: string; latency_ms?: number; input_tokens?: number | null; output_tokens?: number | null; reply?: string }
