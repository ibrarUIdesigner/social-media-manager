import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Check, Circle, Target } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { Badge, EmptyState, ErrorState, MetricCard, Skeleton } from '../../components/ui/Feedback'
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
  { key: 'linkedin', name: 'LinkedIn', dot: '#0a66c2', reach: 'Impressions (total views, repeat views counted)', growth: 'Followers', note: 'Analytics scope may need extra app approval.' },
  { key: 'x', name: 'X', dot: 'var(--text)', reach: 'Impressions (times a post was shown)', growth: 'Followers', note: 'Reliable posting and metrics need a paid API tier.' },
  { key: 'facebook', name: 'Facebook', dot: '#1877f2', reach: 'Reach (unique accounts) and impressions are separate', growth: 'Page followers', note: 'Pages only, not personal profiles.' },
  { key: 'instagram', name: 'Instagram', dot: '#d6249f', reach: 'Reach (unique accounts); views reported separately', growth: 'Followers', note: 'Needs a Business or Creator account linked to a Page.' },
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

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{active.name} · {active.type} workspace</p>
          <h1 className="text-2xl">Hello, {user.display_name.split(' ')[0]}</h1>
        </div>
        <Badge tone="gray">No data synced yet</Badge>
      </header>

      {remaining.length > 0 && (
        <motion.section initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} aria-label="Setup"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-accent/30 bg-accent/5 px-4 py-3">
          <span className="font-medium">Finish setup so the AI can write as you:</span>
          {steps.map((s) => (
            <Link key={s.label} to={s.to} className={cn('inline-flex items-center gap-1.5', s.done ? 'text-muted line-through' : 'text-accent hover:underline')}>
              {s.done ? <Check className="size-4 text-success" aria-label="Done" /> : <Circle className="size-4" aria-label="To do" />}{s.label}
            </Link>
          ))}
        </motion.section>
      )}

      {/* North-star */}
      <section aria-label="North-star metric">
        <Card interactive className="relative p-6" style={{ backgroundImage: 'linear-gradient(135deg, color-mix(in srgb, var(--accent) 9%, transparent), transparent 55%)' }}>
          <div className="flex items-center gap-2 text-accent"><Target className="size-4" aria-hidden /><span className="text-sm font-medium">North star</span></div>
          <h2 className="mt-1 text-lg">Qualified business opportunities and revenue from social media</h2>
          <div className="mt-4 grid gap-6 sm:grid-cols-4">
            {['New enquiries', 'Qualified leads', 'Clients acquired', 'Revenue attributed'].map((l) => (
              <MetricCard key={l} label={l} value={null} unavailableReason={NO_LEADS} />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Followers, reach and engagement below are supporting metrics. Success is measured here.</p>
        </Card>
      </section>

      <section aria-label="Audience and reach" className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        <div>
          <h2 className="mb-3 text-base">Audience</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            {AUDIENCE.map((l) => <MetricCard key={l} label={l} value={null} unavailableReason={NO_ACCOUNT} />)}
          </div>
        </div>
        <div>
          <h2 className="mb-3 text-base">Reach and engagement</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {REACH.map((l) => <MetricCard key={l} label={l} value={null} unavailableReason={NO_ACCOUNT} />)}
          </div>
        </div>
      </section>

      {/* Charts */}
      <section aria-label="Performance charts">
        <h2 className="mb-3 text-base">Performance</h2>
        <Card className="overflow-hidden">
          <div role="tablist" aria-label="Charts" className="flex gap-1 overflow-x-auto border-b border-border p-2">
            {CHARTS.map((c) => (
              <button key={c.id} role="tab" aria-selected={chart === c.id} onClick={() => setChart(c.id)}
                className={cn('relative shrink-0 rounded-input px-3 py-1.5 text-sm transition-colors', chart === c.id ? 'text-text' : 'text-muted hover:text-text')}>
                {chart === c.id && <motion.span layoutId="chart-tab" className="absolute inset-0 rounded-input bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span className="relative">{c.label}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" className="relative h-64 p-4">
            <svg className="absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)] text-border" aria-hidden>
              {[0, 1, 2, 3].map((i) => <line key={i} x1="0" x2="100%" y1={`${i * 33}%`} y2={`${i * 33}%`} stroke="currentColor" strokeDasharray="4 6" />)}
            </svg>
            {chart === 'frequency' && weekly.total > 0 ? (
              <div className="relative flex h-full flex-col justify-end">
                <div className="flex h-44 items-end gap-3" role="img" aria-label={`Posts published per week, ${weekly.total} in total over 8 weeks`}>
                  {weekly.counts.map((n, i) => (
                    <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1">
                      <span className="text-xs text-muted">{n}</span>
                      <motion.div initial={{ height: 0 }} animate={{ height: `${(n / Math.max(...weekly.counts, 1)) * 100}%` }} transition={{ duration: 0.4, delay: i * 0.03 }}
                        className="w-full rounded-t bg-accent" style={{ minHeight: n ? 4 : 0 }} />
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex gap-3 text-center text-xs text-muted">{weekly.labels.map((l) => <span key={l} className="flex-1">{l}</span>)}</div>
                <p className="mt-2 text-xs text-muted">Counted from your own publishing history (weeks start Monday).</p>
              </div>
            ) : (
            <AnimatePresence mode="wait">
              <motion.div key={current.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
                className="relative grid h-full place-items-center">
                <div className="max-w-sm rounded-card bg-surface/90 px-5 py-4 text-center backdrop-blur">
                  <p className="font-medium">{current.label}: Unavailable</p>
                  <p className="mt-1 text-muted">This chart plots {current.source}. It stays empty until that data exists; nothing is simulated.</p>
                </div>
              </motion.div>
            </AnimatePresence>
            )}
          </div>
        </Card>
      </section>

      {/* Platform comparison */}
      <section aria-label="Platform comparison">
        <h2 className="mb-1 text-base">Platforms</h2>
        <p className="mb-3 text-muted">Each platform defines its numbers differently. Open one to see what its metrics mean before comparing.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {PLATFORMS.map((pl) => {
            const open = openPlatform === pl.name
            const mine = (accounts.data ?? []).filter((a) => a.platform === pl.key)
            const live = mine.filter((a) => a.status === 'connected').length
            const label = !accounts.data ? '...' : live ? `${live} connected` : mine.some((a) => a.status === 'fallback') ? 'Fallback mode' : mine.some((a) => a.status === 'expired') ? 'Needs reconnect' : 'Not connected'
            return (
              <Card key={pl.name} interactive>
                <button aria-expanded={open} onClick={() => setOpenPlatform(open ? null : pl.name)} className="w-full p-4 text-left">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: pl.dot }} aria-hidden />{pl.name}</span>
                    <Badge tone={live ? 'green' : label === 'Needs reconnect' ? 'red' : 'gray'}>{label}</Badge>
                  </div>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.dl initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
                        className="mt-3 space-y-2 overflow-hidden text-xs">
                        <div><dt className="text-muted">Reach metric</dt><dd>{pl.reach}</dd></div>
                        <div><dt className="text-muted">Audience metric</dt><dd>{pl.growth}</dd></div>
                        <div><dt className="text-muted">Access note</dt><dd>{pl.note}</dd></div>
                        <Link to="/accounts" className="inline-flex items-center gap-1 text-accent hover:underline">Manage accounts <ArrowRight className="size-3" /></Link>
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
      <section aria-label="Content performance" className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <h2 className="mb-3 text-base">Content performance</h2>
          <Card>
            <div className="hidden grid-cols-5 gap-2 border-b border-border px-4 py-2 text-xs font-medium text-muted sm:grid">
              <span className="col-span-2">Post</span><span>Platform</span><span>Reach</span><span>Leads</span>
            </div>
            <EmptyState title="No published posts yet"
              body="Once posts publish through a connected account, they are ranked here by reach, engagement, enquiries and revenue. Missing metrics show as Unavailable."
              action={<Link to="/brand" className="inline-flex items-center gap-1 text-accent hover:underline">Set up your brand profile <ArrowRight className="size-4" /></Link>} />
          </Card>
        </div>
        <div>
          <h2 className="mb-3 text-base">Roadmap status</h2>
          <Card className="space-y-2 p-4">
            <p className="text-muted">Connected accounts, publishing and analytics come next, so this page fills with real numbers as each phase lands.</p>
            <Link to="/roadmap" className="inline-flex items-center gap-1 text-accent hover:underline">View roadmap <ArrowRight className="size-4" /></Link>
          </Card>
        </div>
      </section>
    </div>
  )
}
