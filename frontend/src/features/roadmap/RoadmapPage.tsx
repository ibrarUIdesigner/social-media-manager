import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Feedback'

type Status = 'Built' | 'Next' | 'Planned'
const PHASES: { name: string; status: Status; items: string[] }[] = [
  { name: 'Phase 0 · Setup', status: 'Built', items: ['Repo layout, env templates, lint config', 'Health check endpoint', 'Docker Compose and CI skeleton still to do'] },
  { name: 'Phase 1 · Foundation', status: 'Built', items: ['Auth with refresh rotation, CSRF, password reset', 'Personal and agency workspaces with isolation', 'Brand profile and verified facts', 'Audit log, AI provider abstraction and context builder', 'Light/dark theme and app shell'] },
  { name: 'Phase 2 · Content Studio', status: 'Next', items: ['Ideas ingestion (RSS, Hacker News, Reddit)', 'Platform-specific generation with claim check', 'Media library, calendar, approvals'] },
  { name: 'Phase 3 · Publishing (LinkedIn, X)', status: 'Planned', items: ['Adapters, OAuth, encrypted tokens', 'Scheduler with idempotency and retries', 'Automation settings and pause/resume'] },
  { name: 'Phase 4 · Meta', status: 'Planned', items: ['Facebook Page and Instagram adapters'] },
  { name: 'Phase 5 · Analytics', status: 'Planned', items: ['Raw platform metrics and business KPIs', 'Best-time suggestions from real data'] },
  { name: 'Phase 6 · Growth', status: 'Planned', items: ['Inbox, leads, campaigns, revenue', 'AI Marketing Strategist and email reports'] },
  { name: 'Phase 7 · Hardening', status: 'Planned', items: ['Security review, accessibility, backups, deployment'] },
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
