import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Lightbulb, RefreshCw, Sparkles } from 'lucide-react'
import { Skeleton } from '../../components/ui/Feedback'
import { ApiError, post, type IdeasResult, type PostIdea, type Platform } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useWorkspace } from '../../lib/session'

const TTL_MS = 6 * 3600_000 // ideas cost tokens, so they are reused for six hours unless refreshed
const cacheKey = (ws: string) => `bp-ideas:${ws}`

interface Cached { at: number; data: IdeasResult }
const readCache = (ws: string): Cached | null => {
  try {
    const c = JSON.parse(localStorage.getItem(cacheKey(ws)) ?? 'null') as Cached | null
    return c && Date.now() - c.at < TTL_MS ? c : null
  } catch { return null }
}
const writeCache = (ws: string, data: IdeasResult) => { try { localStorage.setItem(cacheKey(ws), JSON.stringify({ at: Date.now(), data })) } catch { /* ignore */ } }

/** Three AI ideas on arrival, cached per workspace. A refresh is always an explicit click. */
export function useDefaultIdeas(platforms: Platform[], enabled: boolean) {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const key = ['ideas-default', active.id]
  const q = useQuery({
    queryKey: key,
    enabled: enabled && platforms.length > 0,
    staleTime: Infinity,
    gcTime: TTL_MS,
    retry: false,
    retryOnMount: false,
    queryFn: async () => {
      const hit = readCache(active.id)
      if (hit) return hit.data
      const data = await post<IdeasResult>('/studio/ideas', { count: 3, platforms, focus: '' })
      writeCache(active.id, data)
      return data
    },
  })
  const refresh = () => {
    try { localStorage.removeItem(cacheKey(active.id)) } catch { /* ignore */ }
    void qc.invalidateQueries({ queryKey: key })
  }
  return { ...q, refresh }
}

const ACCENTS = ['var(--brand)', 'var(--gold)', 'var(--platform-linkedin)']

/** Offline starters from the owner's own pillars, shown only when AI ideas are unavailable. */
function pillarStarters(pillars: string[], audience: string): PostIdea[] {
  return pillars.slice(0, 3).map((p) => ({
    title: p,
    brief: `A practical, specific post about ${p}${audience ? ` for ${audience}` : ''}. Teach one useful thing the reader can apply this week.`,
    pillar: p,
    why: 'Starter from your content pillars',
  }))
}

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

  return (
    <div aria-label="Suggested ideas" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow inline-flex items-center gap-1.5">
          {fallback ? <Lightbulb className="size-3.5" aria-hidden /> : <Sparkles className="size-3.5 text-brand-ink" aria-hidden />}
          {fallback ? 'Starters from your pillars' : 'Suggested for you'}
        </p>
        <button type="button" onClick={ideas.refresh} disabled={loading}
          className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-caption font-medium text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink disabled:opacity-50">
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />{fallback ? 'Try AI again' : 'New ideas'}
        </button>
      </div>

      {loading && list.length === 0 ? (
        <div className="grid gap-2.5 md:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-card" />)}
        </div>
      ) : list.length === 0 ? (
        <p className="rounded-card border border-dashed border-line px-4 py-3 text-small text-ink-muted">Add content pillars on the Brand profile page and ideas will appear here.</p>
      ) : (
        <ul className="grid gap-2.5 md:grid-cols-3">
          {list.map((i, n) => {
            const on = selectedBrief.trim() !== '' && selectedBrief.trim() === i.brief.trim()
            return (
              <li key={i.title} className="min-w-0">
                <button type="button" onClick={() => onPick(i)} aria-pressed={on}
                  className={cn('group relative flex h-full w-full flex-col overflow-hidden rounded-card border p-3.5 pl-4 text-left shadow-xs transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-px hover:shadow-sm',
                    on ? 'border-brand/60 bg-brand-soft/60' : 'border-line bg-surface hover:border-line-strong')}>
                  <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: ACCENTS[n % ACCENTS.length] }} />
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate rounded-full bg-surface-sunken px-2 py-0.5 text-caption text-ink-muted">{i.pillar || 'Idea'}</span>
                    <ArrowUpRight className="size-3.5 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </span>
                  <span className="mt-2 line-clamp-2 text-small font-semibold leading-snug">{i.title}</span>
                  <span className="mt-1 line-clamp-2 text-caption text-ink-muted">{i.why || i.brief}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <p className="text-caption text-ink-muted">
        {fallback
          ? `${err?.status === 503 ? 'AI is not configured, so these come straight from your pillars.' : 'AI ideas could not load right now.'} Pick one to fill the brief.`
          : ideas.data
            ? `From your brand profile, ${ideas.data.based_on.verified_facts} verified fact(s) and ${ideas.data.based_on.recent_posts} earlier post(s)${ideas.data.based_on.audience_questions ? `, plus ${ideas.data.based_on.audience_questions} audience question(s)` : ''}. Pick one to fill the brief; nothing is saved.`
            : 'Reading your profile...'}
      </p>
    </div>
  )
}
