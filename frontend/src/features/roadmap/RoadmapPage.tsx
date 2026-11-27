import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Feedback'

type Status = 'Built' | 'Next' | 'Planned'
const PHASES: { name: string; status: Status; items: string[] }[] = [
  { name: 'Phase 0 · Setup', status: 'Built', items: ['Repo layout, env templates, lint config', 'Health check endpoint', 'Docker Compose and CI skeleton still to do'] },
  { name: 'Phase 1 · Foundation', status: 'Built', items: ['Auth with refresh rotation, CSRF, password reset', 'Personal and agency workspaces with isolation', 'Brand profile and verified facts', 'Audit log, AI provider abstraction and context builder', 'Light/dark theme and app shell'] },
  { name: 'Phase 2 · Social integrations', status: 'Built', items: ['OAuth connect for LinkedIn, X, Facebook Pages, Instagram', 'Encrypted tokens, health checks, fallback mode', 'Live verification still needs developer apps and approvals'] },
  { name: 'Phase 3 · AI Content Studio', status: 'Built', items: ['Platform-specific drafts and repurposing', 'Claim check against verified facts', 'Routine / important / sensitive classification'] },
  { name: 'Phase 4 · Media and publishing', status: 'Built', items: ['Media library, approvals, calendar', 'Scheduler with idempotency, retries and pause', 'Publish calls are untested against live platforms'] },
  { name: 'Phase 5 · Analytics', status: 'Built', items: ['Metrics sync with history, gaps recorded with reasons', 'Raw platform metrics vs normalized KPIs with visible formulas', 'Ranking and best-time suggestions with sample-size rules', 'Metric calls are untested against live platforms'] },
  { name: 'Phase 6 · Engagement and leads', status: 'Next', items: ['Unified inbox with AI reply suggestions', 'Lead identification, pipeline and attribution'] },
  { name: 'Phase 7 · AI marketing automation', status: 'Planned', items: ['Daily planning and routine auto-publish rules', 'AI strategist (correlation vs causation) and email reports', 'In-app notifications'] },
  { name: 'Phase 8 · Revenue and optimization', status: 'Planned', items: ['Revenue and sponsorship tracking with eligibility', 'Marketing attribution, final testing and hardening'] },
]
const tone = { Built: 'green', Next: 'indigo', Planned: 'gray' } as const

export function RoadmapPage() {
  const [open, setOpen] = useState<number | null>(1)
  return (
    <>
      <PageHeader title="Roadmap" subtitle="What exists today and what each phase adds. Source of truth: IMPLEMENTATION_PLAN.md." />
      <div className="space-y-2">
        {PHASES.map((p, i) => (
          <Card key={p.name}>
            <button aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}
              className="flex w-full items-center justify-between gap-3 p-4 text-left">
              <span className="font-medium">{p.name}</span>
              <span className="flex items-center gap-3"><Badge tone={tone[p.status]}>{p.status}</Badge>
                <motion.span animate={{ rotate: open === i ? 180 : 0 }} transition={{ duration: 0.2 }}><ChevronDown className="size-4 text-muted" /></motion.span></span>
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }} className="overflow-hidden px-4">
                  {p.items.map((t) => <li key={t} className="border-t border-border py-2 text-muted">{t}</li>)}
                </motion.ul>
              )}
            </AnimatePresence>
          </Card>
        ))}
      </div>
    </>
  )
}
