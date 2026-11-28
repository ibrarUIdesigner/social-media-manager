import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Lightbulb, RefreshCw, Sparkles } from 'lucide-react'
import { Skeleton } from '../../components/ui/Feedback'
import { ApiError, post, type IdeasResult, type PostIdea, type Platform } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useWorkspace } from '../../lib/session'

const TTL_MS = 6 * 3600_000 // ideas cost tokens, so they are reused for six hours unless refreshed
const cacheKey = (ws: string, acct = '') => `bp-ideas:${ws}:${acct}`

interface Cached { at: number; data: IdeasResult }
const readCache = (ws: string, acct: string): Cached | null => {
  try {
    const c = JSON.parse(localStorage.getItem(cacheKey(ws, acct)) ?? 'null') as Cached | null
    return c && Date.now() - c.at < TTL_MS ? c : null
  } catch { return null }
}
const writeCache = (ws: string, acct: string, data: IdeasResult) => { try { localStorage.setItem(cacheKey(ws, acct), JSON.stringify({ at: Date.now(), data })) } catch { /* ignore */ } }

/** Three AI ideas on arrival, cached per workspace. A refresh is always an explicit click. */
/** Ideas follow the page being written for: each page keeps its own cached set. */
export function useDefaultIdeas(platforms: Platform[], enabled: boolean, accountId = '') {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const key = ['ideas-default', active.id, accountId]
  const q = useQuery({
    queryKey: key,
    enabled: enabled && platforms.length > 0,
    staleTime: Infinity,
    gcTime: TTL_MS,
    retry: false,
    retryOnMount: false,
    queryFn: async () => {
      const hit = readCache(active.id, accountId)
      if (hit) return hit.data
      const data = await post<IdeasResult>('/studio/ideas', { count: 3, platforms, focus: '', ...(accountId ? { account_id: accountId } : {}) })
      writeCache(active.id, accountId, data)
      return data
    },
  })
  const refresh = () => {
    try { localStorage.removeItem(cacheKey(active.id, accountId)) } catch { /* ignore */ }
    void qc.invalidateQueries({ queryKey: key })
  }
  return { ...q, refresh }
}

/** Offline starters from the owner's own pillars, shown only when AI ideas are unavailable. */
function pillarStarters(pillars: string[], audience: string): PostIdea[] {
  return pillars.slice(0, 3).map((p) => ({
    title: p,
    brief: `A practical, specific post about ${p}${audience ? ` for ${audience}` : ''}. Teach one useful thing the reader can apply this week.`,
    pillar: p,
    why: 'Starter from your content pillars',
  }))
}

/** A single quiet line of ideas: three short chips and a refresh. The full brief shows on hover. */
export function IdeaPills({ ideas, pillars, audience, selectedBrief, onPick }: {
  ideas: ReturnType<typeof useDefaultIdeas>
  pillars: string[]
  audience: string
  selectedBrief: string
  onPick: (idea: PostIdea) => void
}) {
  const err = ideas.error instanceof ApiError ? ideas.error : ideas.error ? new ApiError(0, 'Could not get ideas') : null
  const fallback = !!err
  const list: PostIdea[] = fallback ? pillarStarters(pillars, audience) : (ideas.data?.ideas ?? []).slice(0, 3)
  const loading = ideas.isLoading || ideas.isFetching
  if (!loading && list.length === 0) return null

  return (
    <div aria-label="Suggested ideas" className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 text-caption font-medium text-ink-muted" title={fallback ? (err?.status === 503 ? 'AI is not configured, so these come from your pillars.' : 'AI ideas could not load, so these come from your pillars.') : 'Written by AI from your brand profile, facts and earlier posts. Nothing is saved until you generate.'}>
        {fallback ? <Lightbulb className="size-3.5" aria-hidden /> : <Sparkles className="size-3.5 text-brand-ink" aria-hidden />}
        {fallback ? 'From your pillars' : 'Ideas'}
      </span>
      {loading && list.length === 0 ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-40 rounded-full" />)
      ) : list.map((i) => {
        const on = selectedBrief.trim() !== '' && selectedBrief.trim() === i.brief.trim()
        return (
          <button key={i.title} type="button" onClick={() => onPick(i)} aria-pressed={on} title={`${i.brief}${i.why ? `

${i.why}` : ''}`}
            className={cn('inline-flex h-8 max-w-[18rem] items-center rounded-full border px-3 text-small transition-colors',
              on ? 'border-brand/50 bg-brand-soft font-medium text-brand-ink' : 'border-line bg-surface text-ink hover:border-brand/40 hover:bg-brand-soft/40')}>
            <span className="truncate">{i.title}</span>
          </button>
        )
      })}
      <button type="button" onClick={ideas.refresh} disabled={loading} aria-label={fallback ? 'Try AI ideas again' : 'Get new ideas'} title={fallback ? 'Try AI ideas again' : 'Get new ideas'}
        className="grid size-8 place-items-center rounded-full text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink disabled:opacity-50">
        <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />
      </button>
    </div>
  )
}
