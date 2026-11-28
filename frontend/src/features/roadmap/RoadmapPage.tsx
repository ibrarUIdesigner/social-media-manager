import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Feedback'
import { cn } from '../../lib/cn'

type Status = 'Built' | 'Next' | 'Planned'
const PHASES: { name: string; status: Status; items: string[] }[] = [
  { name: 'Phase 0 · Setup', status: 'Built', items: ['Repo layout, env templates, lint config', 'Health check endpoint', 'Docker Compose and CI skeleton still to do'] },
  { name: 'Phase 1 · Foundation', status: 'Built', items: ['Auth with refresh rotation, CSRF, password reset', 'Personal and agency workspaces with isolation', 'Brand profile and verified facts', 'Audit log, AI provider abstraction and context builder', 'Light/dark theme and app shell'] },
  { name: 'Phase 2 · Social integrations', status: 'Built', items: ['OAuth connect for LinkedIn, X, Facebook Pages, Instagram', 'Encrypted tokens, health checks, fallback mode', 'Live verification still needs developer apps and approvals'] },
  { name: 'Phase 3 · AI Content Studio', status: 'Built', items: ['Platform-specific drafts and repurposing', 'Claim check against verified facts', 'Routine / important / sensitive classification'] },
  { name: 'Phase 4 · Media and publishing', status: 'Built', items: ['Media library, approvals, calendar', 'Scheduler with idempotency, retries and pause', 'Publish calls are untested against live platforms'] },
  { name: 'Phase 5 · Analytics', status: 'Built', items: ['Metrics sync with history, gaps recorded with reasons', 'Raw platform metrics vs normalized KPIs with visible formulas', 'Ranking and best-time suggestions with sample-size rules', 'Metric calls are untested against live platforms'] },
  { name: 'Phase 6 · Engagement and leads', status: 'Built', items: ['Unified inbox with approval-gated AI reply suggestions', 'Lead pipeline with first-touch attribution and visible formulas', 'Business KPIs on the dashboard from your own lead records', 'Comment reads and replies are untested against live platforms'] },
  { name: 'Phase 7 · AI marketing automation', status: 'Built', items: ['Daily plan from your own records', 'Opt-in auto-publish for queued routine drafts only', 'AI strategist that cites measured data and labels correlations', 'Weekly email report to you and an in-app notification bell', 'Auto-publish, SMTP and the live-model strategist are untested live'] },
  { name: 'Phase 8 · Revenue and optimization', status: 'Next', items: ['Revenue and sponsorship tracking with eligibility', 'Marketing attribution, final testing and hardening'] },
]
const tone = { Built: 'green', Next: 'indigo', Planned: 'gray' } as const

export function RoadmapPage() {
  const [open, setOpen] = useState<number | null>(null)
  const built = PHASES.filter((p) => p.status === 'Built').length
  const pct = Math.round((built / PHASES.length) * 100)
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Roadmap" title="Where BrandPilot is, and where it goes"
        subtitle="What exists today and what each phase adds. Source of truth: IMPLEMENTATION_PLAN.md."
        actions={(
          <div className="w-56">
            <div className="flex items-baseline justify-between"><span className="eyebrow">Phases built</span><span className="tabular text-small font-semibold">{built} / {PHASES.length}</span></div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Roadmap progress">
              <motion.div className="h-full rounded-full" style={{ background: 'linear-gradient(90deg, var(--brand), var(--gold))' }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: 'easeOut' }} />
            </div>
          </div>
        )} />

      <ol className="relative space-y-3 before:absolute before:bottom-6 before:left-[19px] before:top-6 before:w-px before:bg-line">
        {PHASES.map((p, i) => {
          const isOpen = open === i
          return (
            <li key={p.name} className="relative pl-12">
              <span className={cn('absolute left-0 top-3 grid size-10 place-items-center rounded-full ring-4 ring-canvas',
                p.status === 'Built' ? 'bg-brand text-brand-on' : p.status === 'Next' ? 'border-2 border-brand bg-surface text-brand-ink' : 'border border-line bg-surface text-ink-muted')}>
                {p.status === 'Built' ? <Check className="size-4" aria-hidden /> : <span className="tabular text-caption font-semibold">{i}</span>}
              </span>
              <Card interactive={false} className={cn(p.status === 'Next' && 'border-brand/40')}>
                <button aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : i)} className="flex w-full items-center justify-between gap-3 p-4 text-left">
                  <span className="font-semibold">{p.name}</span>
                  <span className="flex items-center gap-3"><Badge tone={tone[p.status]}>{p.status}</Badge>
                    <motion.span animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}><ChevronDown className="size-4 text-ink-muted" /></motion.span></span>
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }} className="overflow-hidden px-4 pb-1">
                      {p.items.map((t) => <li key={t} className="flex gap-2.5 border-t border-line py-2.5 text-ink-muted"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand/50" aria-hidden />{t}</li>)}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </Card>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
