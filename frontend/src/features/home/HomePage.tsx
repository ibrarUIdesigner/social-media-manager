import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight, Check, Circle, Info, PenLine, Target } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { Tooltip } from '../../components/ui/Tooltip'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { usePlan, useAccounts, useCalendar, useFacts, useOverview, usePostRows, useProfile, useSync } from '../../lib/queries'
import { useToast } from '../../components/ui/Toast'
import { DayBars, FollowersChart } from '../analytics/charts'
import { ago, fmtNum, fmtPct, reasonText } from '../analytics/format'
import { PLATFORM_LABEL } from '../studio/badges'
import { addDays, startOfWeek } from '../calendar/dates'
import { useWorkspace } from '../../lib/session'
import type { BusinessKpi } from '../../lib/api'
import { fmtMoney } from '../engagement/shared'
import { PlanList } from '../automation/PlanTab'

const NO_ACCOUNT = 'No social account is connected yet. Metrics appear after account connection and the first metrics sync.'
const NO_LEADS = 'Waiting for data. Leads and revenue come from the records you keep on the Leads page. Nothing is estimated.'
const FALLBACK_BUSINESS: BusinessKpi[] = ['New enquiries', 'Qualified leads', 'Clients acquired', 'Revenue attributed'].map((label) => ({
  name: label, label, value: null, unit: 'count', formula: '', reason: null, coverage: null,
}))

/** Charts from the spec. Each shows an honest empty frame until real data exists. */
const CHARTS = [
  { id: 'followers', label: 'Follower growth', source: 'account stats sync (daily snapshots)' },
  { id: 'reach', label: 'Reach & impressions', source: 'per-post metrics sync' },
  { id: 'engagement', label: 'Engagement', source: 'per-post metrics sync' },
  { id: 'frequency', label: 'Publishing frequency', source: 'your own publishing history' },
  { id: 'platforms', label: 'Platform comparison', source: 'metrics from two or more connected platforms' },
  { id: 'enquiries', label: 'Enquiry conversion', source: 'your lead records (a trend chart is not built yet; totals are in the cards above)' },
  { id: 'revenue', label: 'Revenue', source: 'deal values you enter on leads (a trend chart is not built yet)' },
]

/** Metric definitions differ per platform; never present them as identical. */
const PLATFORMS = [
  { key: 'linkedin', name: 'LinkedIn', dot: 'var(--platform-linkedin)', reach: 'Impressions (total views, repeat views counted)', growth: 'Followers', note: 'Analytics scope may need extra app approval.' },
  { key: 'x', name: 'X', dot: 'var(--platform-x)', reach: 'Impressions (times a post was shown)', growth: 'Followers', note: 'Reliable posting and metrics need a paid API tier.' },
  { key: 'facebook', name: 'Facebook', dot: 'var(--platform-facebook)', reach: 'Reach (unique accounts) and impressions are separate', growth: 'Page followers', note: 'Pages only, not personal profiles.' },
  { key: 'instagram', name: 'Instagram', dot: 'var(--platform-instagram)', reach: 'Reach (unique accounts); views reported separately', growth: 'Followers', note: 'Needs a Business or Creator account linked to a Page.' },
]

export function HomePage() {
  const { active, user } = useWorkspace()
  const profile = useProfile()
  const facts = useFacts()
  const accounts = useAccounts()
  const overview = useOverview(30)
  const plan = usePlan()
  const top = usePostRows(30, '', 'engagement_rate_impressions')
  const sync = useSync()
  const toast = useToast()
  const weeksStart = useMemo(() => addDays(startOfWeek(new Date()), -7 * 7), [])
  const weeksEnd = useMemo(() => addDays(startOfWeek(new Date()), 7), [])
  const posted = useCalendar(weeksStart.toISOString(), weeksEnd.toISOString(), '')
  const [chart, setChart] = useState(CHARTS[0].id)
  const [openPlatform, setOpenPlatform] = useState<string | null>(null)

  if (profile.isError || facts.isError) {
    return <ErrorState message="Could not load your workspace data" onRetry={() => { void profile.refetch(); void facts.refetch() }} />
  }
  if (!profile.data || !facts.data) {
    return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
  }

  const p = profile.data
  const activeFacts = facts.data.filter((f) => f.is_active).length
  const steps = [
    { done: p.services.length > 0 && p.pillars.length > 0, label: 'Define services and pillars', to: '/brand' },
    { done: p.is_confirmed, label: 'Confirm your brand profile', to: '/brand' },
    { done: activeFacts >= 1, label: 'Add a verified fact', to: '/facts' },
  ]
  const remaining = steps.filter((s) => !s.done)
  const current = CHARTS.find((c) => c.id === chart) ?? CHARTS[0]
  const weekly = (() => {
    const counts = Array<number>(8).fill(0)
    for (const e of posted.data ?? []) {
      if (e.status !== 'published' || !e.when) continue
      const idx = Math.floor((startOfWeek(new Date(e.when)).getTime() - weeksStart.getTime()) / (7 * 86400000))
      if (idx >= 0 && idx < 8) counts[idx] += 1
    }
    const labels = counts.map((_, i) => addDays(weeksStart, i * 7).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))
    return { counts, labels, total: counts.reduce((a, b) => a + b, 0) }
  })()

  const ov = overview.data
  const kpi = (name: string) => ov?.kpis.find((k) => k.name === name)
  const liveChart = !ov ? null : chart === 'followers' && ov.followers_series.length > 0
    ? <FollowersChart series={ov.followers_series} />
    : chart === 'reach' && ov.posts_series.some((d) => d.impressions !== null || d.reach !== null)
      ? <DayBars series={ov.posts_series} bars={[{ key: 'impressions', label: 'Impressions', color: 'var(--brand)' }, { key: 'reach', label: 'Reach', color: 'var(--gold)' }]} note="By publish day, from each post's latest metrics. Different measurements, never added together." />
      : chart === 'engagement' && ov.posts_series.some((d) => d.engagements !== null)
        ? <DayBars series={ov.posts_series} bars={[{ key: 'engagements', label: 'Engagements', color: 'var(--brand)' }]} note="Sum of the interactions each platform reports, by publish day." />
        : null

  const done = steps.length - remaining.length
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const upcoming = (posted.data ?? [])
    .filter((e) => e.status === 'scheduled' && e.when && new Date(e.when).getTime() >= Date.now())
    .sort((x, y) => new Date(x.when as string).getTime() - new Date(y.when as string).getTime())
    .slice(0, 5)

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{active.name} · {active.type} workspace</p>
          <h1 className="mt-1.5 text-display-md sm:text-display-lg">{greet}, {user.display_name.split(' ')[0]}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-3">
          <Badge tone={overview.data?.last_synced ? 'green' : 'gray'}><span className={cn('size-1.5 rounded-full', overview.data?.last_synced ? 'bg-success' : 'bg-ink-muted/60')} aria-hidden />{overview.data?.last_synced ? `Metrics synced ${ago(overview.data.last_synced)}` : 'No data synced yet'}</Badge>
          <Button variant="secondary" className="h-8" loading={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: (r) => (r.errors.length ? toast.error(r.errors[0]) : toast.success(`Synced ${r.accounts_synced} account(s), ${r.posts_synced} post(s)`)), onError: () => toast.error('Sync failed') })}>Sync now</Button>
          <Link to="/analytics" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Analytics <ArrowRight className="size-3.5" /></Link>
        </div>
          <Link to="/approvals" className="inline-flex h-9 items-center rounded-input border border-line bg-surface px-3.5 text-small font-medium shadow-xs transition-colors hover:border-line-strong/60">Review approvals</Link>
          <Link to="/studio" className="hairline-top inline-flex h-9 items-center gap-2 rounded-input bg-brand px-3.5 text-small font-medium text-brand-on shadow-sm transition-colors hover:bg-brand-hover"><PenLine className="size-4" aria-hidden />New post</Link>
        </div>
      </header>

      {remaining.length > 0 && (
        <motion.section initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} aria-label="Setup"
          className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-card border border-brand/25 bg-brand-soft px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="tabular font-display text-xl text-brand-ink">{done}/{steps.length}</span>
            <span className="font-semibold text-brand-ink">Finish setup so the AI can write as you</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {steps.map((s) => (
              <Link key={s.label} to={s.to} className={cn('inline-flex items-center gap-1.5 text-small', s.done ? 'text-ink-muted line-through' : 'font-medium text-brand-ink hover:underline')}>
                {s.done ? <Check className="size-4 text-success" aria-label="Done" /> : <Circle className="size-4" aria-label="To do" />}{s.label}
              </Link>
            ))}
          </div>
        </motion.section>
      )}

      {plan.data && plan.data.items.length > 0 && (
        <section aria-label="Today">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <h2 className="text-h2">Today</h2>
              <Link to="/automation" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Open plan <ArrowRight className="size-4" aria-hidden /></Link>
            </div>
            <PlanList items={plan.data.items.slice(0, 4)} />
          </Card>
        </section>
      )}

      {/* North-star: the one panel allowed to be loud */}
      <section aria-label="North-star metric">
        <div className="hairline-top relative overflow-hidden rounded-card border border-brand/30 p-6 shadow-md sm:p-7"
          style={{ background: 'linear-gradient(135deg, var(--brand) 0%, color-mix(in srgb, var(--brand) 70%, #000) 100%)', color: 'var(--on-brand)' }}>
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full opacity-30 blur-3xl" style={{ background: 'var(--gold)' }} />
          <div className="relative grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-caption"><Target className="size-3.5" aria-hidden />North star</div>
              <h2 className="mt-3 font-display text-[22px] leading-7 !font-medium sm:text-display-md">Qualified business opportunities and revenue from social media</h2>
              <p className="mt-2 max-w-md text-small opacity-80">Followers, reach and engagement are supporting metrics. Success is measured here.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(overview.data?.business ?? FALLBACK_BUSINESS).map((b) => {
                const shown = b.value === null ? null : b.unit === 'count' ? fmtNum(b.value) : fmtMoney(b.value, b.unit)
                const why = b.reason ?? NO_LEADS
                return (
                  <Tooltip key={b.name} text={shown === null ? why : (b.coverage ?? b.formula)}>
                    <Link to="/leads" className="group relative block w-full rounded-lg border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm transition-[background-color,border-color] duration-150 hover:border-white/35 hover:bg-white/[0.14] focus-visible:border-white/60">
                      <ArrowUpRight className="absolute right-3 top-3 size-3.5 -translate-x-1 translate-y-1 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-80" aria-hidden />
                      <p className="text-label uppercase opacity-75">{b.label}</p>
                      {shown !== null ? <p className="tabular mt-2 font-display text-metric-sm">{shown}</p>
                        : <p className="mt-2 inline-flex items-center gap-1.5 text-body-lg opacity-90">Unavailable <Info className="size-3.5" aria-label={why} /></p>}
                      {b.coverage && shown !== null && <p className="mt-1 text-caption opacity-75">{b.coverage}</p>}
                    </Link>
                  </Tooltip>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Asymmetric: chart wide, supporting metrics as one compact list */}
      <section aria-label="Performance" className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4">
            <h2 className="text-h2">Performance</h2>
            <span className="text-caption text-ink-muted">{chart === 'frequency' ? 'Last 8 weeks' : 'Last 30 days'}</span>
          </div>
          <div role="tablist" aria-label="Charts" className="scroll-thin flex gap-1 overflow-x-auto border-b border-line px-3 pb-2 pt-3">
            {CHARTS.map((c) => (
              <button key={c.id} role="tab" aria-selected={chart === c.id} onClick={() => setChart(c.id)}
                className={cn('relative shrink-0 rounded-input px-3 py-1.5 text-small font-medium transition-colors', chart === c.id ? 'text-ink' : 'text-ink-muted hover:text-ink')}>
                {chart === c.id && <motion.span layoutId="chart-tab" className="absolute inset-0 rounded-input bg-surface-sunken" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span className="relative">{c.label}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" className="relative h-72 p-5">
            <svg className="absolute inset-5 h-[calc(100%-2.5rem)] w-[calc(100%-2.5rem)] text-line" aria-hidden>
              {[0, 1, 2, 3, 4].map((i) => <line key={i} x1="0" x2="100%" y1={`${i * 25}%`} y2={`${i * 25}%`} stroke="currentColor" strokeDasharray={i === 4 ? undefined : '3 6'} />)}
            </svg>
            {liveChart ? liveChart : chart === 'frequency' && weekly.total > 0 ? (
              <div className="relative flex h-full flex-col justify-end">
                <div className="flex h-48 items-end gap-3" role="img" aria-label={`Posts published per week, ${weekly.total} in total over 8 weeks`}>
                  {weekly.counts.map((n, i) => (
                    <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1">
                      <span className="tabular text-caption text-ink-muted">{n}</span>
                      <motion.div initial={{ height: 0 }} animate={{ height: `${(n / Math.max(...weekly.counts, 1)) * 100}%` }} transition={{ duration: 0.5, delay: i * 0.04, ease: 'easeOut' }}
                        className="w-full rounded-t-sm" style={{ minHeight: n ? 4 : 0, background: 'linear-gradient(to top, var(--brand), color-mix(in srgb, var(--brand) 55%, var(--gold)))' }} />
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex gap-3 text-center text-caption text-ink-muted">{weekly.labels.map((l) => <span key={l} className="flex-1">{l}</span>)}</div>
                <p className="mt-2 text-caption text-ink-muted">Counted from your own publishing history (weeks start Monday).</p>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div key={current.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
                  className="relative grid h-full place-items-center">
                  <div className="max-w-sm rounded-card border border-line bg-surface/95 px-6 py-5 text-center shadow-sm backdrop-blur">
                    <p className="font-semibold">{current.label}: Unavailable</p>
                    <p className="mt-1.5 text-small text-ink-muted">This chart plots {current.source}. It stays empty until that data exists; nothing is simulated.{['followers', 'reach', 'engagement'].includes(chart) && ' Run a sync from the Analytics page once an account is connected and has published.'}</p>
                  </div>
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="px-5 pt-4">
            <h2 className="text-h2">Supporting metrics</h2>
            <p className="mt-0.5 text-caption text-ink-muted">Audience, reach and engagement</p>
          </div>
          <ul className="mt-2 flex-1 divide-y divide-line px-5 pb-2">
            {([
              ['Total followers', 'followers_total', fmtNum],
              ['Followers gained (30 days)', 'followers_gained', fmtNum],
              ['Total impressions', 'impressions_total', fmtNum],
              ['Total reach', 'reach_total', fmtNum],
              ['Engagement rate (per impression)', 'engagement_rate_impressions', fmtPct],
              ['Engagement rate (per reach)', 'engagement_rate_reach', fmtPct],
            ] as const).map(([label, name, f]) => {
              const k = kpi(name)
              return (
                <li key={name} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-small">{label}{k?.coverage && k.value !== null && <span className="block text-caption text-ink-muted">{k.coverage.with} of {k.coverage.total} posts</span>}</span>
                  {k && k.value !== null ? <span className="tabular font-display text-lg">{f(k.value)}</span> : (
                    <Tooltip text={k?.reason ?? NO_ACCOUNT}>
                      <span className="inline-flex items-center gap-1 text-small text-ink-muted">Unavailable <Info className="size-3.5" aria-label={k?.reason ?? NO_ACCOUNT} /></span>
                    </Tooltip>
                  )}
                </li>
              )
            })}
            {['Profile visits', 'Website clicks'].map((l) => (
              <li key={l} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-small">{l}</span>
                <Tooltip text="Not collected yet. Platforms report these only for some account and post types, so they are not synced into a KPI.">
                  <span className="inline-flex items-center gap-1 text-small text-ink-muted">Unavailable <Info className="size-3.5" aria-label="Not collected yet" /></span>
                </Tooltip>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      {/* Platform comparison */}
      <section aria-label="Platform comparison">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-h2">Platforms</h2>
          <p className="text-small text-ink-muted">Each platform defines its numbers differently. Open one to see what its metrics mean.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {PLATFORMS.map((pl) => {
            const open = openPlatform === pl.name
            const mine = (accounts.data ?? []).filter((a) => a.platform === pl.key)
            const live = mine.filter((a) => a.status === 'connected').length
            const stat = overview.data?.platforms.find((x) => x.platform === pl.key)
            const label = !accounts.data ? '...' : live ? `${live} connected` : mine.some((a) => a.status === 'fallback') ? 'Fallback mode' : mine.some((a) => a.status === 'expired') ? 'Needs reconnect' : 'Not connected'
            return (
              <Card key={pl.name} interactive>
                <button aria-expanded={open} onClick={() => setOpenPlatform(open ? null : pl.name)} className="w-full p-4 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2.5 font-semibold">
                      <span className="grid size-7 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${pl.dot} 14%, transparent)` }}>
                        <span className="size-2.5 rounded-full" style={{ background: pl.dot }} aria-hidden />
                      </span>{pl.name}
                    </span>
                    <Badge tone={live ? 'green' : label === 'Needs reconnect' ? 'red' : 'gray'}>{label}</Badge>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-small">
                    <div><dt className="eyebrow">Followers</dt><dd className="tabular mt-0.5 font-display text-lg">{stat?.followers != null ? fmtNum(stat.followers) : <span className="font-sans text-small text-ink-muted" title={reasonText('permission')}>Unavailable</span>}</dd></div>
                    <div><dt className="eyebrow">Posts (30 d)</dt><dd className="tabular mt-0.5 font-display text-lg">{stat ? stat.posts_published : '...'}</dd></div>
                  </dl>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.dl initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
                        className="mt-3 space-y-2.5 overflow-hidden border-t border-line pt-3 text-caption">
                        <div><dt className="eyebrow">Reach metric</dt><dd className="mt-0.5 text-small">{pl.reach}</dd></div>
                        <div><dt className="eyebrow">Audience metric</dt><dd className="mt-0.5 text-small">{pl.growth}</dd></div>
                        <div><dt className="eyebrow">Access note</dt><dd className="mt-0.5 text-small">{stat?.definitions._note ?? pl.note}</dd></div>
                        <Link to="/accounts" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Manage accounts <ArrowRight className="size-3" /></Link>
                      </motion.dl>
                    )}
                  </AnimatePresence>
                </button>
              </Card>
            )
          })}
        </div>
      </section>

      {/* Content performance */}
      <section aria-label="Content performance" className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <div className="flex items-center justify-between px-5 pt-4"><h2 className="text-h2">Content performance</h2></div>
          <div className="eyebrow mt-3 hidden grid-cols-6 gap-2 border-y border-line bg-surface-sunken/60 px-5 py-2 sm:grid">
            <span className="col-span-2">Post</span><span>Platform</span><span>Reach</span><span>Engagement</span><span>Leads</span>
          </div>
          {!top.data || top.data.rows.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="font-medium">No published posts yet</p>
              <p className="mx-auto mt-1 max-w-sm text-small text-ink-muted">Once posts publish through a connected account and metrics are synced, they are ranked here. Missing metrics show as Unavailable.</p>
              <Link to="/approvals" className="mt-3 inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">Review drafts <ArrowRight className="size-4" /></Link>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {top.data.rows.slice(0, 5).map((r) => (
                <li key={r.variant_id} className="grid grid-cols-2 items-center gap-2 px-5 py-3 text-small sm:grid-cols-6">
                  <span className="col-span-2 truncate font-medium">{r.title}</span>
                  <span>{PLATFORM_LABEL[r.platform]}</span>
                  <span className="tabular" title={r.metrics.reach === undefined ? reasonText(r.unavailable.reach) : undefined}>{r.metrics.reach !== undefined ? fmtNum(r.metrics.reach) : <span className="text-ink-muted">Unavailable</span>}</span>
                  <span className="tabular" title={r.derived.engagements === null ? 'No interaction metrics were returned for this post.' : undefined}>{r.derived.engagements !== null ? fmtNum(r.derived.engagements) : <span className="text-ink-muted">Unavailable</span>}</span>
                  {r.leads === null ? <span className="text-ink-muted" title="No leads recorded yet. Add leads on the Leads page.">Unavailable</span> : <span className="tabular" title="Leads whose first recorded or reported source was this post. An association, not proof of cause.">{r.leads}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="flex flex-col">
          <div className="flex items-center justify-between px-5 pt-4">
            <h2 className="text-h2">Up next</h2>
            <Link to="/calendar" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Calendar <ArrowRight className="size-3.5" /></Link>
          </div>
          {upcoming.length === 0 ? (
            <div className="flex flex-1 flex-col items-start justify-center gap-3 p-5">
              <p className="text-small text-ink-muted">Nothing is scheduled. Write a post and approve it to see it queue up here.</p>
              <Link to="/studio" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">Open Content Studio <ArrowRight className="size-4" /></Link>
            </div>
          ) : (
            <ul className="mt-2 divide-y divide-line px-5 pb-2">
              {upcoming.map((e) => (
                <li key={e.variant_id} className="flex items-center gap-3 py-2.5">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: `var(--platform-${e.platform})` }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-small">{e.title}</span>
                  <time className="tabular shrink-0 text-caption text-ink-muted" dateTime={e.when ?? undefined}>
                    {new Date(e.when as string).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, {new Date(e.when as string).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  )
}
