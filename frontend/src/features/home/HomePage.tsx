import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Check, Circle, Info, Target } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { Tooltip } from '../../components/ui/Tooltip'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { cn } from '../../lib/cn'
import { useAccounts, useCalendar, useFacts, useProfile } from '../../lib/queries'
import { addDays, startOfWeek } from '../calendar/dates'
import { useWorkspace } from '../../lib/session'

const NO_ACCOUNT = 'No social account is connected yet. Metrics appear after account connection and the first metrics sync.'
const NO_LEADS = 'Leads and revenue are recorded in the Leads and Revenue modules, which are not built yet. Nothing is estimated.'

const AUDIENCE = ['Total followers', 'Followers gained this month']
const REACH = ['Total impressions', 'Total reach', 'Average engagement rate', 'Profile visits', 'Website clicks']

/** Charts from the spec. Each shows an honest empty frame until real data exists. */
const CHARTS = [
  { id: 'followers', label: 'Follower growth', source: 'account stats sync (daily snapshots)' },
  { id: 'reach', label: 'Reach & impressions', source: 'per-post metrics sync' },
  { id: 'engagement', label: 'Engagement', source: 'per-post metrics sync' },
  { id: 'frequency', label: 'Publishing frequency', source: 'your own publishing history' },
  { id: 'platforms', label: 'Platform comparison', source: 'metrics from two or more connected platforms' },
  { id: 'enquiries', label: 'Enquiry conversion', source: 'the Leads module' },
  { id: 'revenue', label: 'Revenue', source: 'the Revenue module' },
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

  const done = steps.length - remaining.length
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const SUPPORT = [...AUDIENCE, ...REACH]

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{active.name} · {active.type} workspace</p>
          <h1 className="mt-1.5 text-display-md sm:text-display-lg">{greet}, {user.display_name.split(' ')[0]}</h1>
        </div>
        <Badge tone="gray"><span className="size-1.5 rounded-full bg-ink-muted/60" aria-hidden />No data synced yet</Badge>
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
              {['New enquiries', 'Qualified leads', 'Clients acquired', 'Revenue attributed'].map((l) => (
                <Tooltip key={l} text={NO_LEADS}>
                  <div className="w-full rounded-lg border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
                    <p className="text-label uppercase opacity-75">{l}</p>
                    <p className="mt-2 inline-flex items-center gap-1.5 text-body-lg opacity-90">Unavailable <Info className="size-3.5" aria-label={NO_LEADS} /></p>
                  </div>
                </Tooltip>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Asymmetric: chart wide, supporting metrics as one compact list */}
      <section aria-label="Performance" className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4">
            <h2 className="text-h2">Performance</h2>
            <span className="text-caption text-ink-muted">Last 8 weeks</span>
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
            {chart === 'frequency' && weekly.total > 0 ? (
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
                    <p className="mt-1.5 text-small text-ink-muted">This chart plots {current.source}. It stays empty until that data exists; nothing is simulated.</p>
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
            {SUPPORT.map((l) => (
              <li key={l} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-small">{l}</span>
                <Tooltip text={NO_ACCOUNT}>
                  <span className="inline-flex items-center gap-1 text-small text-ink-muted">Unavailable <Info className="size-3.5" aria-label={NO_ACCOUNT} /></span>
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
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.dl initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
                        className="mt-3 space-y-2.5 overflow-hidden border-t border-line pt-3 text-caption">
                        <div><dt className="eyebrow">Reach metric</dt><dd className="mt-0.5 text-small">{pl.reach}</dd></div>
                        <div><dt className="eyebrow">Audience metric</dt><dd className="mt-0.5 text-small">{pl.growth}</dd></div>
                        <div><dt className="eyebrow">Access note</dt><dd className="mt-0.5 text-small">{pl.note}</dd></div>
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
          <div className="eyebrow mt-3 hidden grid-cols-5 gap-2 border-y border-line bg-surface-sunken/60 px-5 py-2 sm:grid">
            <span className="col-span-2">Post</span><span>Platform</span><span>Reach</span><span>Leads</span>
          </div>
          <EmptyState title="No published posts yet"
            body="Once posts publish through a connected account, they are ranked here by reach, engagement, enquiries and revenue. Missing metrics show as Unavailable."
            action={<Link to="/brand" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">Set up your brand profile <ArrowRight className="size-4" /></Link>} />
        </Card>
        <Card className="flex flex-col justify-between gap-4 p-5">
          <div>
            <h2 className="text-h2">Roadmap status</h2>
            <p className="mt-2 text-small text-ink-muted">Connected accounts, publishing and analytics come next, so this page fills with real numbers as each phase lands.</p>
          </div>
          <Link to="/roadmap" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">View roadmap <ArrowRight className="size-4" /></Link>
        </Card>
      </section>
    </div>
  )
}
