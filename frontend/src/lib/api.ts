export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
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
  return fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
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
export const del = (p: string) => api<void>('DELETE', p)

export interface User { id: string; email: string; display_name: string }
export interface Workspace { id: string; type: 'personal' | 'agency'; name: string; slug: string; timezone: string }
export interface BrandProfile {
  display_name: string; headline: string; bio: string; tone: string; audience: string
  services: string[]; pillars: string[]; ctas: string[]; banned_topics: string[]; links: string[]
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
}
export interface PlatformInfo { platform: Platform; label: string; configured: boolean; env_vars: string[] }
export interface PlatformsResponse { platforms: PlatformInfo[]; encryption_ready: boolean }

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
  platforms: Platform[]; instruction: string
}
export interface AIUsage {
  calls: number; failed_calls: number; input_tokens: number; output_tokens: number
  cost_usd: number | null; cost_note: string
  by_feature: { feature: string; calls: number; input_tokens: number; output_tokens: number }[]
}

export async function upload<T>(path: string, form: FormData): Promise<T> {
  const headers: Record<string, string> = { 'X-CSRF-Token': csrf() }
  if (workspaceId) headers['X-Workspace-Id'] = workspaceId
  const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'include', headers, body: form })
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, messageOf(data, `Upload failed (${res.status})`))
  return data as T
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
export interface Automation { workspace: AutomationRow; platforms: AutomationRow[]; scheduler_enabled: boolean }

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
  days: number; last_synced: string | null; kpis: Kpi[]; business: Kpi[]
  followers_series: FollowerPoint[]; posts_series: PostDay[]; platforms: PlatformStats[]
}
export interface PostMetricsRow {
  variant_id: string; item_id: string; title: string; platform: Platform; published_at: string
  platform_post_id: string; metrics: Record<string, number>; unavailable: Record<string, string>
  derived: { engagements: number | null; engagement_rate_impressions: number | null; engagement_rate_reach: number | null }
  captured_at: string | null; rank: number | null; leads: number | null
}
export interface BestTimes {
  sufficient: boolean; samples: number; min_total: number; min_per_bucket: number; metric: string; caveat: string
  reason: string | null; hours: { label: string; posts: number; avg_engagement_rate: number }[]
  days: { label: string; posts: number; avg_engagement_rate: number }[]
}
export interface SyncSummary { accounts_synced: number; posts_synced: number; gaps: number; errors: string[]; skipped: string[]; last_synced: string | null }
