import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/Feedback'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Tooltip } from '../../components/ui/Tooltip'
import { useToast } from '../../components/ui/Toast'
import { cn } from '../../lib/cn'
import { useAccounts, useCalendar, useOverview, useSync } from '../../lib/queries'
import { DayBars, FollowersChart } from '../analytics/charts'
import { ago, fmtNum, fmtPct, reasonText } from '../analytics/format'
import { addDays, startOfWeek } from '../calendar/dates'

const NO_ACCOUNT = 'No social account is connected yet. Metrics appear after account connection and the first metrics sync.'

/** Only charts that have a real data path. Others are added when their data exists. */
const CHARTS = [
  { id: 'followers', label: 'Follower growth', source: 'account stats sync (daily snapshots)' },
  { id: 'reach', label: 'Reach & impressions', source: 'per-post metrics sync' },
  { id: 'engagement', label: 'Engagement', source: 'per-post metrics sync' },
  { id: 'frequency', label: 'Publishing frequency', source: 'your own publishing history' },
]

/** Metric definitions differ per platform; never present them as identical. */
const PLATFORMS = [
  { key: 'linkedin', name: 'LinkedIn', dot: 'var(--platform-linkedin)', reach: 'Impressions (total views, repeat views counted)', growth: 'Followers', note: 'Analytics scope may need extra app approval.' },
  { key: 'x', name: 'X', dot: 'var(--platform-x)', reach: 'Impressions (times a post was shown)', growth: 'Followers', note: 'Reliable posting and metrics need a paid API tier.' },
  { key: 'facebook', name: 'Facebook', dot: 'var(--platform-facebook)', reach: 'Reach (unique accounts) and impressions are separate', growth: 'Page followers', note: 'Pages only, not personal profiles.' },
  { key: 'instagram', name: 'Instagram', dot: 'var(--platform-instagram)', reach: 'Reach (unique accounts); views reported separately', growth: 'Followers', note: 'Needs a Business or Creator account linked to a Page.' },
]

/** The charts, supporting metrics and platform definitions. Mounted only when opened, so the
 *  Command Center does not pay for their requests on every visit. */
export function PerformanceDetails() {
  const accounts = useAccounts()
  const overview = useOverview(30)
  const sync = useSync()
  const toast = useToast()
  const weeksStart = useMemo(() => addDays(startOfWeek(new Date()), -7 * 7), [])
  const weeksEnd = useMemo(() => addDays(startOfWeek(new Date()), 7), [])
  const posted = useCalendar(weeksStart.toISOString(), weeksEnd.toISOString(), '')
  const [chart, setChart] = useState(CHARTS[0].id)
  const [openPlatform, setOpenPlatform] = useState<string | null>(null)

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={ov?.last_synced ? 'green' : 'gray'}><span className={cn('size-1.5 rounded-full', ov?.last_synced ? 'bg-success' : 'bg-ink-muted/60')} aria-hidden />{ov?.last_synced ? `Metrics synced ${ago(ov.last_synced)}` : 'No data synced yet'}</Badge>
        <Button variant="secondary" className="h-8" loading={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: (r) => (r.errors.length ? toast.error(r.errors[0]) : toast.success(`Synced ${r.accounts_synced} account(s), ${r.posts_synced} post(s)`)), onError: () => toast.error('Sync failed') })}>Sync now</Button>
        <Link to="/analytics" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Full analytics <ArrowRight className="size-3.5" /></Link>
      </div>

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
    </div>
  )
}
