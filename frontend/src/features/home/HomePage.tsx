import { motion } from 'framer-motion'
import { Check, ChevronDown, Circle, PenLine } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Skeleton, ErrorState } from '../../components/ui/Feedback'
import { cn } from '../../lib/cn'
import { useAccounts, useFacts, usePlan, useProfile } from '../../lib/queries'
import { useWorkspace } from '../../lib/session'
import { BusinessStrip, CreateNext, NeedsAttention, Opportunities, WeekStrip, Working } from './CommandCenter'
import { PerformanceDetails } from './PerformanceDetails'

const PERF_KEY = 'bp-perf-open'
const readOpen = () => { try { return localStorage.getItem(PERF_KEY) === '1' } catch { return false } }

/** The daily command center: what needs me, what to write, what is planned, who might hire me, what worked. */
export function HomePage() {
  const { active, user } = useWorkspace()
  const profile = useProfile()
  const facts = useFacts()
  const accounts = useAccounts()
  const plan = usePlan()
  const [perfOpen, setPerfOpen] = useState(readOpen)

  if (profile.isError || facts.isError) {
    return <ErrorState message="Could not load your workspace data" onRetry={() => { void profile.refetch(); void facts.refetch() }} />
  }
  if (!profile.data || !facts.data) {
    return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
  }

  const p = profile.data
  const activeFacts = facts.data.filter((f) => f.is_active).length
  const hasAccount = (accounts.data ?? []).some((a) => a.status === 'connected' || a.status === 'fallback')
  const steps = [
    { done: p.services.length > 0 && p.pillars.length > 0, label: 'Define services and pillars', to: '/brand' },
    { done: p.is_confirmed, label: 'Confirm your brand profile', to: '/brand' },
    { done: activeFacts >= 1, label: 'Add a verified fact', to: '/facts' },
    { done: !accounts.data || hasAccount, label: 'Connect an account', to: '/accounts' },
  ]
  const remaining = steps.filter((s) => !s.done)
  const done = steps.length - remaining.length
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const attention = plan.data ? plan.data.items.filter((i) => i.priority !== 'low' && i.kind !== 'clear').length : null
  const summary = attention === null ? '' : attention === 0 ? 'Nothing needs you right now.' : `${attention} thing${attention === 1 ? '' : 's'} need${attention === 1 ? 's' : ''} you today.`

  const togglePerf = () => setPerfOpen((o) => { try { localStorage.setItem(PERF_KEY, o ? '0' : '1') } catch { /* ignore */ } return !o })

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{active.name} · {active.type} workspace</p>
          <h1 className="mt-1.5 text-display-md sm:text-display-lg">{greet}, {user.display_name.split(' ')[0]}</h1>
          {summary && <p className="mt-1 text-small text-ink-muted" aria-live="polite">{summary}</p>}
        </div>
        <Link to="/studio" className="hairline-top inline-flex h-10 items-center gap-2 rounded-input bg-brand px-4 text-small font-medium text-brand-on shadow-sm transition-colors hover:bg-brand-hover"><PenLine className="size-4" aria-hidden />New post</Link>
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

      <section aria-label="Today" className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <NeedsAttention plan={plan.data} />
        <CreateNext plan={plan.data} />
      </section>

      <WeekStrip />

      <BusinessStrip />

      <section aria-label="Opportunities and results" className="grid gap-6 lg:grid-cols-2">
        <Opportunities />
        <Working />
      </section>

      <section aria-label="Performance details">
        <button type="button" aria-expanded={perfOpen} onClick={togglePerf}
          className="flex w-full items-center justify-between rounded-card border border-line bg-surface px-5 py-3.5 text-left shadow-xs transition-colors hover:border-line-strong">
          <span>
            <span className="block text-h2">Performance details</span>
            <span className="block text-caption text-ink-muted">Follower, reach and engagement charts, supporting metrics and what each platform's numbers mean.</span>
          </span>
          <ChevronDown className={cn('size-5 shrink-0 text-ink-muted transition-transform', perfOpen && 'rotate-180')} aria-hidden />
        </button>
        {perfOpen && <div className="mt-6"><PerformanceDetails /></div>}
      </section>
    </div>
  )
}
