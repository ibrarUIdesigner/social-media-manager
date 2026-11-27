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
  if (res.status === 401 && !path.startsWith('/auth/')) {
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
