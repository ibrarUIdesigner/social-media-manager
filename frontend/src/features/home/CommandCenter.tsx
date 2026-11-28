import { ArrowRight, Info, Lightbulb, PenLine, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { Skeleton } from '../../components/ui/Feedback'
import { Tooltip } from '../../components/ui/Tooltip'
import type { BusinessKpi, DailyPlan, PostMetricsRow } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useCalendar, useFollowUps, useInboxSummary, useLeads, useOverview, usePostRows, useStrategies } from '../../lib/queries'
import { fmtNum } from '../analytics/format'
import { addDays, sameDay, startOfWeek } from '../calendar/dates'
import { fmtMoney } from '../engagement/shared'
import { PlanList } from '../automation/PlanTab'
import { PLATFORM_DOT, PLATFORM_LABEL } from '../studio/badges'

const studioLink = (p: Record<string, string>) => `/studio?${new URLSearchParams(p).toString()}`

function CardHead({ title, to, toLabel, hint }: { title: string; to?: string; toLabel?: string; hint?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4">
      <div>
        <h2 className="text-h2">{title}</h2>
        {hint && <p className="mt-0.5 text-caption text-ink-muted">{hint}</p>}
      </div>
      {to && <Link to={to} className="inline-flex shrink-0 items-center gap-1 text-small font-medium text-brand-ink hover:underline">{toLabel} <ArrowRight className="size-3.5" aria-hidden /></Link>}
    </div>
  )
}

/** 1 · Everything that needs a decision or fix right now. */
export function NeedsAttention({ plan }: { plan: DailyPlan | undefined }) {
  if (!plan) return <Card><Skeleton className="m-5 h-40" /></Card>
  return (
    <Card className="overflow-hidden">
      <CardHead title="Needs you" hint="Decisions, failures and people waiting. From your own records." to="/automation" toLabel="Full plan" />
      <div className="mt-3 border-t border-line"><PlanList items={plan.items} /></div>
    </Card>
  )
}

/** 2 · What to write next. Deterministic nudges from the plan plus the latest strategist recommendation. */
export function CreateNext({ plan }: { plan: DailyPlan | undefined }) {
  const strategies = useStrategies()
  const top = strategies.data?.[0]?.recommendations[0]
  const nudges = plan?.create_next ?? []
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHead title="Create next" hint="Gaps in your own schedule and the strategist's latest suggestion." />
      <div className="mt-3 flex-1 border-t border-line">
        {!plan ? <Skeleton className="m-5 h-24" /> : (
          <ul className="divide-y divide-line">
            {top && (
              <li>
                <Link to={studioLink({ brief: top.action, from: 'a strategist recommendation' })} className="flex gap-3 px-5 py-3 transition-colors hover:bg-surface-sunken">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-small font-medium">{top.action}</span>
                    <span className="mt-0.5 block text-caption text-ink-muted">Strategist, {top.confidence} confidence. Draft it in the studio.</span>
                  </span>
                  <PenLine className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            )}
            {nudges.map((n) => (
              <li key={`${n.kind}:${n.title}`}>
                <Link to={n.link} className="flex gap-3 px-5 py-3 transition-colors hover:bg-surface-sunken">
                  <Lightbulb className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-small font-medium">{n.title}</span>
                    {n.detail && <span className="mt-0.5 block text-caption text-ink-muted">{n.detail}</span>}
                  </span>
                  <PenLine className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            ))}
            {!top && nudges.length === 0 && (
              <li className="px-5 py-4 text-small text-ink-muted">Your schedule and pillars look covered. Use Suggest ideas in the studio to get ahead.</li>
            )}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-5 py-3 text-small">
        <Link to="/studio" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">Suggest ideas <ArrowRight className="size-3.5" aria-hidden /></Link>
        <Link to="/strategist" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">Strategist <ArrowRight className="size-3.5" aria-hidden /></Link>
      </div>
    </Card>
  )
}

/** 3 · Seven days at a glance: where the posts are and where the holes are. */
export function WeekStrip() {
  const start = useMemo(() => startOfWeek(new Date()), [])
  const end = useMemo(() => addDays(start, 7), [start])
  const cal = useCalendar(start.toISOString(), end.toISOString(), '')
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const today = new Date()
  const entries = (cal.data ?? []).filter((e) => e.when && e.status !== 'cancelled' && e.status !== 'draft' && e.status !== 'needs_review')
  const scheduled = entries.filter((e) => e.status === 'scheduled' || e.status === 'approved' || e.status === 'publishing').length
  const published = entries.filter((e) => e.status === 'published').length
  const failed = entries.filter((e) => e.status === 'failed').length
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-h2">This week</h2>
          <p className="mt-0.5 text-caption text-ink-muted">
            {!cal.data ? 'Loading...' : `${published} published, ${scheduled} scheduled${failed ? `, ${failed} failed` : ''}. Empty days are open slots.`}
          </p>
        </div>
        <Link to="/calendar" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Calendar <ArrowRight className="size-3.5" aria-hidden /></Link>
      </div>
      <ol className="mt-4 grid grid-cols-7 gap-1.5 sm:gap-2" aria-label="Posts this week">
        {days.map((d) => {
          const mine = entries.filter((e) => e.when && sameDay(new Date(e.when), d))
          const isToday = sameDay(d, today)
          const past = d < new Date(today.getFullYear(), today.getMonth(), today.getDate())
          const label = `${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}: ${mine.length === 0 ? 'nothing planned' : `${mine.length} post${mine.length === 1 ? '' : 's'}`}`
          return (
            <li key={d.toISOString()}>
              <Link to={mine.length || past ? '/calendar' : studioLink({ from: 'an empty day in your week' })} aria-label={label}
                className={cn('flex h-24 flex-col items-center justify-between rounded-input border p-1.5 text-center transition-colors sm:p-2',
                  isToday ? 'border-brand/50 bg-brand-soft/50' : mine.length ? 'border-line bg-surface hover:border-line-strong' : past ? 'border-line bg-surface-sunken/40' : 'border-dashed border-line hover:border-brand/40')}>
                <span className="text-caption text-ink-muted">{d.toLocaleDateString(undefined, { weekday: 'short' })}<span className="block tabular text-small font-medium text-ink">{d.getDate()}</span></span>
                {mine.length ? (
                  <span className="flex flex-wrap items-center justify-center gap-1" aria-hidden>
                    {mine.slice(0, 4).map((e) => <span key={e.variant_id} className={cn('size-2 rounded-full', e.status === 'failed' && 'ring-2 ring-danger/60', e.status === 'published' && 'opacity-60')} style={{ background: PLATFORM_DOT[e.platform] }} />)}
                    {mine.length > 4 && <span className="text-caption text-ink-muted">+{mine.length - 4}</span>}
                  </span>
                ) : <span className="text-caption text-ink-muted" aria-hidden>{past ? '' : 'Open'}</span>}
              </Link>
            </li>
          )
        })}
      </ol>
      <p className="mt-3 text-caption text-ink-muted">Dots are platforms; faded dots are published, a red ring is a failure.</p>
    </Card>
  )
}

/** 4 · People who might become clients. */
export function Opportunities() {
  const inbox = useInboxSummary()
  const due = useFollowUps()
  const leads = useLeads()
  const open = (leads.data ?? []).filter((l) => ['new', 'contacted', 'qualified', 'proposal'].includes(l.stage))
  const proposals = open.filter((l) => l.stage === 'proposal').length
  const loading = !inbox.data || !due.data || !leads.data
  const enquiries = inbox.data?.possible_enquiries ?? 0
  const dueList = due.data ?? []
  const nothing = !loading && enquiries === 0 && dueList.length === 0 && open.length === 0
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHead title="Opportunities" hint="Enquiries to answer and leads to move forward." to="/leads" toLabel="Leads" />
      <div className="mt-3 flex-1 border-t border-line">
        {loading ? <Skeleton className="m-5 h-24" /> : nothing ? (
          <p className="px-5 py-4 text-small text-ink-muted">No open enquiries or leads. When someone asks about your services, turn the message into a lead from the Inbox. Nothing is created for you.</p>
        ) : (
          <ul className="divide-y divide-line text-small">
            <li>
              <Link to="/inbox" className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-sunken">
                <span><span className="font-medium">{enquiries}</span> possible enquir{enquiries === 1 ? 'y' : 'ies'} in the inbox
                  <span className="block text-caption text-ink-muted">Rule-based guess from message wording. Check before replying.</span></span>
                <ArrowRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
              </Link>
            </li>
            {dueList.slice(0, 3).map((l) => (
              <li key={l.id}>
                <Link to={`/leads?lead=${l.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-sunken">
                  <span>Follow up with <span className="font-medium">{l.name}</span><span className="block text-caption text-ink-muted">{l.service_interest || l.stage}</span></span>
                  <ArrowRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            ))}
            <li className="px-5 py-3 text-ink-muted">
              {open.length} open lead{open.length === 1 ? '' : 's'}{proposals ? `, ${proposals} at proposal stage` : ''}.
            </li>
          </ul>
        )}
      </div>
    </Card>
  )
}

/** 5 · What worked, with the next move attached. Ranking is by measured engagement rate; it is not proof of cause. */
export function Working() {
  const top = usePostRows(30, '', 'engagement_rate_impressions')
  const rows: PostMetricsRow[] = (top.data?.rows ?? []).filter((r) => r.rank !== null).slice(0, 3)
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHead title="What is working" hint="Top posts, last 30 days, by measured engagement rate." to="/analytics" toLabel="Analytics" />
      <div className="mt-3 flex-1 border-t border-line">
        {!top.data ? <Skeleton className="m-5 h-24" /> : rows.length === 0 ? (
          <p className="px-5 py-4 text-small text-ink-muted">Posts are ranked once they have published and their metrics have synced. Unavailable metrics are never ranked as zero.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.variant_id} className="flex items-center gap-3 px-5 py-3">
                <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_DOT[r.platform] }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-medium">{r.title}</span>
                  <span className="block text-caption text-ink-muted">
                    {PLATFORM_LABEL[r.platform]} · reach {r.metrics.reach !== undefined ? fmtNum(r.metrics.reach) : 'Unavailable'} · engagements {r.derived.engagements !== null ? fmtNum(r.derived.engagements) : 'Unavailable'}
                    {r.leads ? ` · ${r.leads} lead${r.leads === 1 ? '' : 's'}` : ''}
                  </span>
                </span>
                <Link to={studioLink({ platform: r.platform, from: 'a top post', brief: `Write a follow-up to my earlier ${PLATFORM_LABEL[r.platform]} post "${r.title}". Go deeper on the same topic with a new angle or example. Do not repeat the original.` })}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-input border border-line px-2.5 text-small font-medium hover:border-line-strong">
                  <PenLine className="size-3.5" aria-hidden />Follow up
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

/** Business outcomes, calm and compact. Followers, reach and engagement live under Performance details. */
export function BusinessStrip() {
  const ov = useOverview(30)
  const items: BusinessKpi[] = ov.data?.business ?? ['New enquiries', 'Qualified leads', 'Clients acquired', 'Revenue attributed'].map((label) => ({
    name: label, label, value: null, unit: 'count', formula: '', reason: null, coverage: null }))
  return (
    <section aria-label="Business results" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((b) => {
        const shown = b.value === null ? null : b.unit === 'count' ? fmtNum(b.value) : fmtMoney(b.value, b.unit)
        const why = b.reason ?? 'Waiting for data. Leads and revenue come from the records you keep on the Leads page. Nothing is estimated.'
        return (
          <Tooltip key={b.name} text={shown === null ? why : (b.coverage ?? b.formula)}>
            <Link to="/leads" className="block w-full rounded-card border border-line bg-surface px-4 py-3 shadow-xs transition-colors hover:border-line-strong">
              <p className="eyebrow">{b.label}</p>
              {shown !== null ? <p className="tabular mt-1 font-display text-metric-sm">{shown}</p>
                : <p className="mt-1.5 inline-flex items-center gap-1.5 text-body text-ink-muted">Unavailable <Info className="size-3.5" aria-label={why} /></p>}
              <p className="mt-0.5 text-caption text-ink-muted">last 30 days</p>
            </Link>
          </Tooltip>
        )
      })}
    </section>
  )
}
