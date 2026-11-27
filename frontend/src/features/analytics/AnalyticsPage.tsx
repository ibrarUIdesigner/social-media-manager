import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Info, RefreshCw } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Tooltip } from '../../components/ui/Tooltip'
import { useToast } from '../../components/ui/Toast'
import { type Kpi, type Platform, type PlatformStats, type PostMetricsRow } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useBestTimes, useKpiHistory, useOverview, usePostRows, useSync } from '../../lib/queries'
import { PLATFORM_DOT, PLATFORM_LABEL } from '../studio/badges'
import { ago, fmtNum, fmtPct, reasonText } from './format'

const sel = 'h-9 rounded-input border border-border bg-surface px-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30'
const SORTS: [string, string][] = [
  ['engagement_rate_impressions', 'Engagement rate (per impression)'], ['engagement_rate_reach', 'Engagement rate (per reach)'],
  ['impressions', 'Impressions'], ['reach', 'Reach'], ['views', 'Views'], ['engagements', 'Engagements'],
  ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['saves', 'Saves'], ['link_clicks', 'Link clicks'],
]
const fmtKpi = (k: Kpi) => (k.value === null ? null : k.unit === 'percent' ? fmtPct(k.value) : fmtNum(k.value))

export function AnalyticsPage() {
  const [tab, setTab] = useState<'platform' | 'business'>('platform')
  const [days, setDays] = useState(30)
  const ov = useOverview(days)
  const sync = useSync()
  const toast = useToast()

  const runSync = () => sync.mutate(undefined, {
    onSuccess: (r) => {
      if (r.errors.length) toast.error(`${r.errors.length} problem(s): ${r.errors[0]}`)
      else toast.success(`Synced ${r.accounts_synced} account(s) and ${r.posts_synced} post(s)`)
    },
    onError: () => toast.error('Sync failed'),
  })

  return (
    <>
      <PageHeader title="Analytics" subtitle="Only numbers a platform actually returned, or that your own records produce. Anything else says Unavailable and why."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-caption text-ink-muted">Last synced: {ov.data ? ago(ov.data.last_synced) : '...'}</span>
            <select aria-label="Period" className={sel} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
            </select>
            <Button variant="secondary" loading={sync.isPending} icon={<RefreshCw className="size-4" />} onClick={runSync}>Sync now</Button>
          </div>} />

      {sync.data && (sync.data.errors.length > 0 || sync.data.skipped.length > 0) && (
        <ul role="alert" className="mb-4 space-y-1 rounded-card border border-warning/40 bg-warning/10 p-3 text-sm">
          {[...sync.data.errors, ...sync.data.skipped].map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}

      <div role="tablist" aria-label="Analytics views" className="mb-5 inline-flex rounded-input bg-surface-2 p-1">
        {([['platform', 'Platform metrics'], ['business', 'Business KPIs']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={cn('relative rounded-[5px] px-4 py-1.5 text-sm font-medium', tab === id ? 'text-text' : 'text-muted')}>
            {tab === id && <motion.span layoutId="an-tab" className="absolute inset-0 rounded-[5px] bg-surface shadow-card" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      {ov.isError ? <ErrorState message="Could not load analytics" onRetry={() => void ov.refetch()} /> : !ov.data ? (
        <div className="space-y-3"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
      ) : tab === 'platform' ? <PlatformView platforms={ov.data.platforms} days={days} /> : <BusinessView kpis={ov.data.kpis} business={ov.data.business} />}
    </>
  )
}

// ------------------------------------------------------------------ platform metrics (raw)
function PlatformView({ platforms, days }: { platforms: PlatformStats[]; days: number }) {
  return (
    <div className="space-y-8">
      <section aria-label="Platforms">
        <h2 className="mb-1 text-base">Platforms</h2>
        <p className="mb-3 text-sm text-muted">Raw numbers as each platform reports them. Impressions, reach and views are different measurements and are never added together.</p>
        <div className="grid gap-3 lg:grid-cols-2">{platforms.map((p) => <PlatformCard key={p.platform} p={p} />)}</div>
      </section>
      <Ranking days={days} />
    </div>
  )
}

function Stat({ label, value, sub, reason }: { label: string; value: string | null; sub?: string; reason?: string }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-0.5">
        {value !== null ? <span className="tabular font-display text-lg">{value}</span> : (
          <Tooltip text={reason ?? 'No data yet'}><span className="inline-flex items-center gap-1 text-sm text-muted">Unavailable <Info className="size-3.5" aria-label={reason} /></span></Tooltip>
        )}
        {sub && <span className="block text-caption text-muted">{sub}</span>}
      </dd>
    </div>
  )
}

function PlatformCard({ p }: { p: PlatformStats }) {
  const [open, setOpen] = useState(false)
  const none = p.connected_accounts === 0
  const agg = (m: PlatformStats['impressions'], name: string) => ({
    value: m.value === null ? null : fmtNum(m.value),
    sub: m.posts_total ? `${m.posts_with} of ${m.posts_total} posts` : undefined,
    reason: none ? 'No connected account.' : m.posts_total === 0 ? 'No published posts in this period.' : `${name} was not returned for these posts. ${p.definitions._note ?? ''}`,
  })
  const imp = agg(p.impressions, 'Impressions'), rea = agg(p.reach, 'Reach'), vw = agg(p.views, 'Views'), eng = agg(p.engagements, 'Engagements')
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base"><span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[p.platform] }} aria-hidden />{PLATFORM_LABEL[p.platform]}</h3>
        <Badge tone={none ? 'gray' : 'green'}>{none ? 'Not connected' : `${p.connected_accounts} connected`}</Badge>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        <Stat label="Followers" value={p.followers === null ? null : fmtNum(p.followers)} reason={none ? 'No connected account.' : p.definitions._note} />
        <Stat label="Posts" value={String(p.posts_published)} />
        <Stat label="Impressions" {...imp} />
        <Stat label="Reach" {...rea} />
        <Stat label="Views" {...vw} />
        <Stat label="Engagements" {...eng} />
        <Stat label="Rate / impression" value={p.engagement_rate_impressions === null ? null : fmtPct(p.engagement_rate_impressions)} reason="Needs impressions and an interaction metric." />
        <Stat label="Rate / reach" value={p.engagement_rate_reach === null ? null : fmtPct(p.engagement_rate_reach)} reason="Needs reach and an interaction metric." />
      </dl>
      <button aria-expanded={open} onClick={() => setOpen(!open)} className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
        What does {PLATFORM_LABEL[p.platform]} measure? <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.dl initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mt-2 space-y-2 overflow-hidden text-sm">
            {Object.entries(p.definitions).filter(([k]) => k !== '_note').map(([k, v]) => <div key={k}><dt className="font-medium capitalize">{k}</dt><dd className="text-muted">{v}</dd></div>)}
            {p.definitions._note && <p className="rounded-input bg-surface-2 p-2 text-muted">{p.definitions._note}</p>}
          </motion.dl>
        )}
      </AnimatePresence>
    </Card>
  )
}

function Ranking({ days }: { days: number }) {
  const [sort, setSort] = useState('engagement_rate_impressions')
  const [platform, setPlatform] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const q = usePostRows(days, platform, sort)
  const m = (r: PostMetricsRow, k: string) => r.metrics[k]
  const cell = (r: PostMetricsRow, k: string, f: (n: number) => string = fmtNum) => m(r, k) !== undefined ? f(m(r, k)) : null
  const Cell = ({ r, k }: { r: PostMetricsRow; k: string }) => cell(r, k) !== null
    ? <span className="tabular">{cell(r, k)}</span>
    : <span className="text-muted" title={reasonText(r.unavailable[k])}>Unavailable</span>
  return (
    <section aria-label="Content ranking">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-base">Content ranking</h2><p className="text-sm text-muted">Posts lacking the chosen metric are listed last and unranked.</p></div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Rank by" className={sel} value={sort} onChange={(e) => setSort(e.target.value)}>{SORTS.map(([v, l]) => <option key={v} value={v}>Rank by {l.toLowerCase()}</option>)}</select>
          <select aria-label="Platform" className={sel} value={platform} onChange={(e) => setPlatform(e.target.value)}>
            <option value="">All platforms</option>{(['linkedin', 'x', 'facebook', 'instagram'] as Platform[]).map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
          </select>
        </div>
      </div>
      {q.isError ? <ErrorState message="Could not load posts" onRetry={() => void q.refetch()} /> : !q.data ? <Skeleton className="h-40" /> : q.data.rows.length === 0 ? (
        <Card><EmptyState title="No published posts in this period" body="Posts published through connected accounts appear here once their metrics are synced."
          action={<Link to="/approvals"><Button>Review drafts</Button></Link>} /></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-border text-xs text-muted">
              <th className="px-4 py-2 font-medium">#</th><th className="px-2 py-2 font-medium">Post</th><th className="px-2 py-2 font-medium">Platform</th>
              <th className="px-2 py-2 font-medium">Impressions</th><th className="px-2 py-2 font-medium">Reach</th><th className="px-2 py-2 font-medium">Views</th>
              <th className="px-2 py-2 font-medium">Engagements</th><th className="px-2 py-2 font-medium">Rate / impr.</th><th className="px-2 py-2 font-medium">Rate / reach</th>
              <th className="px-4 py-2 font-medium">Leads</th></tr></thead>
            <tbody>
              {q.data.rows.map((r) => (
                <Fragment key={r.variant_id}>
                  <tr className="cursor-pointer border-b border-border hover:bg-surface-2" onClick={() => setOpen(open === r.variant_id ? null : r.variant_id)}>
                    <td className="px-4 py-2 text-muted">{r.rank ?? '–'}</td>
                    <td className="max-w-56 truncate px-2 py-2 font-medium">{r.title}</td>
                    <td className="px-2 py-2">{PLATFORM_LABEL[r.platform]}</td>
                    <td className="px-2 py-2"><Cell r={r} k="impressions" /></td>
                    <td className="px-2 py-2"><Cell r={r} k="reach" /></td>
                    <td className="px-2 py-2"><Cell r={r} k="views" /></td>
                    <td className="px-2 py-2">{r.derived.engagements !== null ? <span className="tabular">{fmtNum(r.derived.engagements)}</span> : <span className="text-muted">Unavailable</span>}</td>
                    <td className="px-2 py-2">{r.derived.engagement_rate_impressions !== null ? <span className="tabular">{fmtPct(r.derived.engagement_rate_impressions)}</span> : <span className="text-muted">Unavailable</span>}</td>
                    <td className="px-2 py-2">{r.derived.engagement_rate_reach !== null ? <span className="tabular">{fmtPct(r.derived.engagement_rate_reach)}</span> : <span className="text-muted">Unavailable</span>}</td>
                    <td className="px-4 py-2 text-muted" title="Recorded by the Leads module (not built yet).">Unavailable</td>
                  </tr>
                  {open === r.variant_id && (
                    <tr className="border-b border-border bg-bg"><td colSpan={10} className="px-4 py-3">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div><p className="eyebrow mb-1">Returned by the platform {r.captured_at ? `(${ago(r.captured_at)})` : ''}</p>
                          {Object.keys(r.metrics).length === 0 ? <p className="text-muted">Nothing returned yet.</p> : <ul className="space-y-0.5">{Object.entries(r.metrics).map(([k, v]) => <li key={k} className="flex justify-between"><span className="capitalize">{k.replace('_', ' ')}</span><span className="tabular">{fmtNum(v)}</span></li>)}</ul>}</div>
                        <div><p className="eyebrow mb-1">Unavailable and why</p>
                          {Object.keys(r.unavailable).length === 0 ? <p className="text-muted">Nothing is missing.</p> : <ul className="space-y-1">{Object.entries(r.unavailable).map(([k, v]) => <li key={k}><span className="font-medium capitalize">{k.replace('_', ' ')}</span><span className="block text-xs text-muted">{reasonText(v)}</span></li>)}</ul>}</div>
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ business / normalized KPIs
function BusinessView({ kpis, business }: { kpis: Kpi[]; business: Kpi[] }) {
  const groups: [string, string][] = [['audience', 'Audience'], ['reach', 'Reach'], ['engagement', 'Engagement'], ['activity', 'Activity'], ['quality', 'Data quality']]
  return (
    <div className="space-y-8">
      <section aria-label="Business outcomes">
        <h2 className="mb-1 text-base">Business outcomes</h2>
        <p className="mb-3 text-sm text-muted">The north star. These come from your own lead and revenue records, which are not built yet, so nothing is estimated.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {business.map((b) => (
            <Card key={b.name} className="p-4"><p className="eyebrow">{b.label}</p>
              <Tooltip text={b.reason ?? ''}><p className="mt-2 inline-flex items-center gap-1.5 text-muted">Unavailable <Info className="size-3.5" aria-label={b.reason ?? ''} /></p></Tooltip></Card>
          ))}
        </div>
      </section>
      {groups.map(([g, title]) => {
        const items = kpis.filter((k) => k.group === g)
        return items.length === 0 ? null : (
          <section key={g} aria-label={title}>
            <h2 className="mb-3 text-base">{title}</h2>
            <div className="grid gap-3 lg:grid-cols-2">{items.map((k) => <KpiCard key={k.name} k={k} />)}</div>
          </section>
        )
      })}
      <BestTimes />
    </div>
  )
}

function KpiCard({ k }: { k: Kpi }) {
  const [open, setOpen] = useState(false)
  const hist = useKpiHistory(k.name, open)
  const v = fmtKpi(k)
  return (
    <Card className="p-5">
      <p className="eyebrow">{k.label}</p>
      <div className="mt-1.5 flex items-baseline justify-between gap-3">
        {v !== null ? <span className="tabular font-display text-metric-sm">{v}</span> : (
          <Tooltip text={k.reason ?? ''}><span className="inline-flex items-center gap-1.5 text-body-lg text-muted">Unavailable <Info className="size-3.5" aria-label={k.reason ?? ''} /></span></Tooltip>
        )}
        {k.coverage && <span className="text-caption text-muted">{k.coverage.with} of {k.coverage.total} posts</span>}
      </div>
      {v === null && k.reason && <p className="mt-1 text-sm text-muted">{k.reason}</p>}
      <button aria-expanded={open} onClick={() => setOpen(!open)} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
        How is this calculated? <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 space-y-3 rounded-input bg-surface-2 p-3 text-sm">
              <div><p className="eyebrow">Formula ({k.formula_version})</p><p>{k.formula}</p></div>
              <div><p className="eyebrow mb-1">Inputs used</p><Inputs value={k.inputs ?? {}} /></div>
              <div><p className="eyebrow mb-1">History (one snapshot per day)</p>
                {!hist.data ? <p className="text-muted">Loading...</p> : hist.data.length < 2 ? <p className="text-muted">{hist.data.length === 0 ? 'No snapshots yet.' : 'One snapshot so far. A trend needs snapshots on two or more days.'}</p> : <Spark points={hist.data.map((h) => h.value)} />}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  )
}

function Inputs({ value }: { value: unknown }) {
  if (Array.isArray(value)) return value.length === 0 ? <p className="text-muted">None</p> : <ul className="space-y-1">{value.slice(0, 20).map((x, i) => <li key={i} className="border-l-2 border-border pl-2"><Inputs value={x} /></li>)}</ul>
  if (value && typeof value === 'object') {
    const e = Object.entries(value as Record<string, unknown>)
    return e.length === 0 ? <p className="text-muted">None</p> : <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">{e.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k.replace(/_/g, ' ')}</dt><dd>{typeof v === 'object' && v !== null ? <Inputs value={v} /> : String(v)}</dd></Fragment>)}</dl>
  }
  return <span>{String(value)}</span>
}

function Spark({ points }: { points: (number | null)[] }) {
  const v = points.filter((p): p is number => p !== null)
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1
  const d = v.map((p, i) => `${(i / (v.length - 1)) * 100},${28 - ((p - lo) / span) * 24}`).join(' ')
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-full" role="img" aria-label={`Trend from ${fmtNum(v[0])} to ${fmtNum(v[v.length - 1])}`}><polyline points={d} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
}

function BestTimes() {
  const q = useBestTimes()
  if (!q.data) return <Skeleton className="h-32" />
  const b = q.data
  return (
    <section aria-label="Best time to post">
      <h2 className="mb-1 text-base">Best time to post</h2>
      <p className="mb-3 text-sm text-muted">Needs at least {b.min_total} posts with engagement data, and {b.min_per_bucket} per time slot, before suggesting anything.</p>
      <Card className="p-5">
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={b.min_total} aria-valuenow={Math.min(b.samples, b.min_total)} aria-label="Posts with engagement data">
          <motion.div className="h-full bg-accent" initial={{ width: 0 }} animate={{ width: `${Math.min(100, (b.samples / b.min_total) * 100)}%` }} />
        </div>
        <p className="text-sm text-muted">{b.samples >= b.min_total ? `${b.samples} posts with engagement data (minimum ${b.min_total} reached)` : `${b.samples} of ${b.min_total} posts with engagement data`}</p>
        {!b.sufficient ? <p className="mt-3">{b.reason}</p> : (
          <div className="mt-4 grid gap-6 sm:grid-cols-2">
            {[['Time of day', b.hours], ['Day of week', b.days]].map(([label, rows]) => (
              <div key={label as string}><p className="eyebrow mb-2">{label as string}</p>
                {(rows as typeof b.hours).length === 0 ? <p className="text-muted">No slot has enough posts yet.</p> : (
                  <ol className="space-y-1.5">{(rows as typeof b.hours).map((r, i) => <li key={r.label} className="flex items-center justify-between gap-3"><span><span className="mr-2 text-muted">{i + 1}.</span>{r.label}</span><span className="tabular text-sm text-muted">{fmtPct(r.avg_engagement_rate)} · {r.posts} posts</span></li>)}</ol>
                )}</div>
            ))}
          </div>
        )}
        <p className="mt-4 rounded-input bg-surface-2 p-2 text-xs text-muted">{b.caveat} Measured as {b.metric}.</p>
      </Card>
    </section>
  )
}
