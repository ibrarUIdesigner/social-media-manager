export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined) return 'Unavailable'
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (a >= 10_000) return `${(n / 1_000).toFixed(1)}K`
  return Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1)
}

export function fmtPct(n: number | null | undefined): string {
  return n === null || n === undefined ? 'Unavailable' : `${n.toFixed(n >= 10 ? 1 : 2)}%`
}

/** Plain-language reasons for a metric a platform did not return. */
export const REASON: Record<string, string> = {
  permission: 'Needs a permission or approval this account does not have yet.',
  tier: 'Not included in the API tier this app is on.',
  unsupported: 'This platform does not offer this metric for this post.',
  not_yet_available: 'The platform has not produced this value yet.',
  not_yet_synced: 'Not synced yet.',
}

export const reasonText = (code: string | undefined): string => (code ? (REASON[code] ?? code) : 'No data source yet.')

export function ago(iso: string | null): string {
  if (!iso) return 'never'
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}
