import { ChevronDown, ExternalLink, Flame, Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Controls'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import type { Platform, PostMetricsRow } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useAccounts, usePostRows } from '../../lib/queries'
import { PLATFORM_DOT, PLATFORM_LABEL } from '../studio/badges'
import { ago, fmtNum, fmtPct, reasonText } from './format'

const SORTS: [string, string][] = [
  ['engagement_rate_impressions', 'Engagement rate (per impression)'], ['engagement_rate_reach', 'Engagement rate (per reach)'],
  ['views', 'Views'], ['reach', 'Reach'], ['engagements', 'Engagements'], ['shares', 'Shares'], ['comments', 'Comments'],
  ['likes', 'Reactions or likes'], ['link_clicks', 'Link clicks'], ['impressions', 'Impressions'], ['saves', 'Saves'],
]
const SHOWN: [string, string][] = [['views', 'Views'], ['reach', 'Reach'], ['likes', 'Reactions'], ['comments', 'Comments'], ['shares', 'Shares'], ['link_clicks', 'Clicks']]

function Metric({ r, k, label }: { r: PostMetricsRow; k: string; label: string }) {
  const v = r.metrics[k]
  return (
    <div className="min-w-0" title={v === undefined ? reasonText(r.unavailable[k]) : undefined}>
      <dt className="text-caption text-ink-muted">{label}</dt>
      <dd className={cn('tabular text-small', v === undefined ? 'text-ink-muted' : 'font-semibold')}>{v === undefined ? 'Unavailable' : fmtNum(v)}</dd>
    </div>
  )
}

/** Sum of the values the platform returned, with how many posts that covers. Unavailable when none returned it. */
function total(rows: PostMetricsRow[], k: string): { sum: number | null; of: string } {
  const have = rows.filter((r) => r.metrics[k] !== undefined)
  return { sum: have.length ? have.reduce((a, r) => a + r.metrics[k], 0) : null, of: `${have.length} of ${rows.length} posts` }
}

function PostCard({ r, rankBy }: { r: PostMetricsRow; rankBy: string }) {
  const [open, setOpen] = useState(false)
  const missing = Object.entries(r.unavailable)
  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <span className={cn('tabular mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-caption font-semibold', r.rank && r.rank <= 3 ? 'bg-brand-soft text-brand-ink' : 'bg-surface-sunken text-ink-muted')} aria-label={r.rank ? `Rank ${r.rank}` : 'Not ranked'}>{r.rank ?? '–'}</span>
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-small font-semibold">{r.title}</p>
            {r.standout && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-caption font-medium text-warning-ink" title="At least twice the median of the posts shown, for the metric you are ranking by. A pattern in your own numbers, not a prediction.">
                <Flame className="size-3" aria-hidden />{r.vs_median}x typical
              </span>
            )}
            {!r.standout && r.vs_median !== null && r.vs_median < 0.5 && <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-caption text-ink-muted">{r.vs_median}x typical</span>}
          </div>
          {r.excerpt && <p className="mt-0.5 line-clamp-2 text-small text-ink-muted">{r.excerpt}</p>}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[r.platform] }} aria-hidden />{r.account_name || PLATFORM_LABEL[r.platform]}</span>
            <span>Published {new Date(r.published_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
            {r.captured_at && <span>numbers from {ago(r.captured_at)}</span>}
          </p>
        </div>
        <dl className="grid shrink-0 grid-cols-3 gap-x-5 gap-y-1.5 sm:grid-cols-6">
          {SHOWN.map(([k, l]) => <Metric key={k} r={r} k={k} label={l} />)}
        </dl>
        <div className="flex shrink-0 items-center gap-1">
          {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-input px-2 text-small font-medium text-brand-ink hover:bg-surface-sunken" aria-label={`Open ${r.title} on ${PLATFORM_LABEL[r.platform]}`}>Open <ExternalLink className="size-3.5" aria-hidden /></a>}
          <Button variant="ghost" className="h-8 px-2" aria-expanded={open} aria-label="Details" onClick={() => setOpen(!open)}><ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} /></Button>
        </div>
      </div>
      {open && (
        <div className="mt-3 grid gap-4 rounded-card bg-surface-sunken/50 p-3.5 text-small sm:grid-cols-3">
          <div>
            <p className="eyebrow mb-1">Rates</p>
            <ul className="space-y-0.5">
              <li className="flex justify-between gap-3"><span>Engagements</span><span className="tabular">{r.derived.engagements !== null ? fmtNum(r.derived.engagements) : 'Unavailable'}</span></li>
              <li className="flex justify-between gap-3"><span>Rate per impression</span><span className="tabular">{r.derived.engagement_rate_impressions !== null ? fmtPct(r.derived.engagement_rate_impressions) : 'Unavailable'}</span></li>
              <li className="flex justify-between gap-3"><span>Rate per reach</span><span className="tabular">{r.derived.engagement_rate_reach !== null ? fmtPct(r.derived.engagement_rate_reach) : 'Unavailable'}</span></li>
              {r.leads !== null && <li className="flex justify-between gap-3"><span>Leads from this post</span><span className="tabular">{r.leads}</span></li>}
            </ul>
          </div>
          <div>
            <p className="eyebrow mb-1">Everything the platform returned</p>
            {Object.keys(r.metrics).length === 0 ? <p className="text-ink-muted">Nothing yet.</p> : <ul className="space-y-0.5">{Object.entries(r.metrics).map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span className="capitalize">{k.replace('_', ' ')}</span><span className="tabular">{fmtNum(v)}</span></li>)}</ul>}
          </div>
          <div>
            <p className="eyebrow mb-1">Unavailable, and why</p>
            {missing.length === 0 ? <p className="text-ink-muted">Nothing is missing.</p> : <ul className="space-y-1">{missing.map(([k, v]) => <li key={k}><span className="font-medium capitalize">{k.replace('_', ' ')}</span><span className="block text-caption text-ink-muted">{reasonText(v)}</span></li>)}</ul>}
          </div>
        </div>
      )}
      {r.rank === null && <p className="mt-1.5 pl-11 text-caption text-ink-muted">Not ranked: this post has no {SORTS.find(([k]) => k === rankBy)?.[1].toLowerCase() ?? 'value'} yet.</p>}
    </li>
  )
}

/** Published posts with their numbers, per Page, so it is clear which ones perform and which stand out. */
export function PostsView({ days }: { days: number }) {
  const accounts = useAccounts()
  const [sort, setSort] = useState('engagements')
  const [accountId, setAccountId] = useState('')
  const q = usePostRows(days, '', sort, accountId)
  const everything = usePostRows(days, '', sort, '')  // for the Page cards, regardless of the filter
  const pages = useMemo(() => {
    const m = new Map<string, { id: string; name: string; platform: Platform; rows: PostMetricsRow[] }>()
    for (const r of everything.data?.rows ?? []) {
      const id = r.account_id ?? 'none'
      if (!m.has(id)) m.set(id, { id, name: r.account_name || PLATFORM_LABEL[r.platform], platform: r.platform, rows: [] })
      m.get(id)!.rows.push(r)
    }
    return [...m.values()]
  }, [everything.data])
  const connected = (accounts.data ?? []).filter((a) => a.mode === 'api' && (a.status === 'connected' || a.status === 'expired'))
  const cmp = q.data?.comparison

  return (
    <div className="space-y-5">
      {pages.length > 0 && (
        <section aria-label="Pages" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pages.map((p) => {
            const v = total(p.rows, 'views'), rc = total(p.rows, 'reach'), e = p.rows.filter((r) => r.derived.engagements !== null)
            const eng = e.length ? e.reduce((a, r) => a + (r.derived.engagements ?? 0), 0) : null
            const best = [...p.rows].filter((r) => r.rank !== null).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]
            const on = accountId !== '' && accountId === p.id
            return (
              <button key={p.id} type="button" aria-pressed={on} onClick={() => setAccountId(on ? '' : p.id === 'none' ? '' : p.id)}
                className={cn('rounded-card border p-4 text-left shadow-xs transition-[border-color,box-shadow] hover:shadow-sm', on ? 'border-brand/50 bg-brand-soft/40' : 'border-line bg-surface hover:border-line-strong')}>
                <p className="flex items-center gap-2 text-small font-semibold"><span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[p.platform] }} aria-hidden /><span className="truncate">{p.name}</span><span className="shrink-0 text-caption font-normal text-ink-muted">{PLATFORM_LABEL[p.platform]}</span></p>
                <p className="mt-0.5 text-caption text-ink-muted">{p.rows.length} {p.rows.length === 1 ? 'post' : 'posts'} in {days} days</p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-small">
                  <div title={v.of}><dt className="text-caption text-ink-muted">Views</dt><dd className={cn('tabular', v.sum === null ? 'text-ink-muted' : 'font-semibold')}>{v.sum === null ? 'Unavailable' : fmtNum(v.sum)}</dd></div>
                  <div title={rc.of}><dt className="text-caption text-ink-muted">Reach</dt><dd className={cn('tabular', rc.sum === null ? 'text-ink-muted' : 'font-semibold')}>{rc.sum === null ? 'Unavailable' : fmtNum(rc.sum)}</dd></div>
                  <div title={`${e.length} of ${p.rows.length} posts`}><dt className="text-caption text-ink-muted">Engagements</dt><dd className={cn('tabular', eng === null ? 'text-ink-muted' : 'font-semibold')}>{eng === null ? 'Unavailable' : fmtNum(eng)}</dd></div>
                </dl>
                {best && <p className="mt-2.5 truncate text-caption text-ink-muted">Top: {best.title}</p>}
              </button>
            )
          })}
        </section>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base">Published posts</h2>
          <p className="text-sm text-ink-muted">Totals add up only the posts where the platform returned that number. Impressions, reach and views are different measurements.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="w-52"><Select aria-label="Page" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">All pages and accounts</option>
            {connected.map((a) => <option key={a.id} value={a.id}>{a.display_name || a.handle} ({PLATFORM_LABEL[a.platform]})</option>)}
          </Select></div>
          <div className="w-64"><Select aria-label="Rank by" value={sort} onChange={(e) => setSort(e.target.value)}>{SORTS.map(([v, l]) => <option key={v} value={v}>Rank by {l.toLowerCase()}</option>)}</Select></div>
        </div>
      </div>

      {cmp && (
        <p className="flex items-start gap-2 rounded-card border border-line bg-surface-sunken/40 px-4 py-2.5 text-small text-ink-muted" role="note">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {cmp.enough
            ? <span>Posts marked <span className="font-medium text-warning-ink">x typical</span> are at least {cmp.standout_ratio}x the median of the {cmp.measured} measured posts shown, for the metric you rank by. It highlights what stood out in your own numbers; it does not predict what will go viral.</span>
            : <span>Posts are compared with each other once {cmp.needed} have a number for the chosen metric ({cmp.measured} so far). Until then nothing is marked as standing out.</span>}
        </p>
      )}

      {q.isError ? <ErrorState message="Could not load posts" error={q.error} onRetry={() => void q.refetch()} />
        : !q.data ? <Skeleton className="h-48" />
        : q.data.rows.length === 0 ? (
          <div className="rounded-card border border-line bg-surface"><EmptyState title="No published posts in this period" body="Posts published through a connected account appear here once their numbers are synced. Posts you marked as published by hand have no numbers to show."
            action={<Link to="/studio"><Button>Write a post</Button></Link>} /></div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-xs">
            {q.data.rows.map((r) => <PostCard key={r.variant_id} r={r} rankBy={sort} />)}
          </ul>
        )}
    </div>
  )
}
