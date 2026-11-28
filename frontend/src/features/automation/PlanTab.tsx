import { AlertTriangle, ArrowRight, CheckCircle2, Circle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { ErrorState, Skeleton } from '../../components/ui/Feedback'
import { cn } from '../../lib/cn'
import type { PlanItem } from '../../lib/api'
import { usePlan } from '../../lib/queries'

/** The list itself, reused on the dashboard. */
export function PlanList({ items }: { items: PlanItem[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((i) => {
        const Icon = i.kind === 'clear' ? CheckCircle2 : i.priority === 'high' ? AlertTriangle : Circle
        const body = (
          <>
            <Icon className={cn('mt-0.5 size-4 shrink-0', i.priority === 'high' ? 'text-danger' : i.kind === 'clear' ? 'text-success' : 'text-ink-muted')} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-small font-medium">{i.title}</span>
              {i.detail && <span className="mt-0.5 block text-caption text-ink-muted">{i.detail}</span>}
            </span>
            {i.link && <ArrowRight className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />}
          </>
        )
        return (
          <li key={`${i.kind}:${i.title}`}>
            {i.link
              ? <Link to={i.link} className="flex gap-3 px-5 py-3 transition-colors hover:bg-surface-sunken">{body}</Link>
              : <div className="flex gap-3 px-5 py-3">{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}

export function PlanTab() {
  const q = usePlan()
  if (q.isError) return <Card><ErrorState message="Could not load today's plan" onRetry={() => void q.refetch()} /></Card>
  if (!q.data) return <Skeleton className="h-64" />
  return (
    <div className="space-y-3">
      <Card className="overflow-hidden">
        <div className="border-b border-line px-5 py-3">
          <h2 className="text-h2">Today, {new Date(`${q.data.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        </div>
        <PlanList items={q.data.items} />
      </Card>
      <p className="text-caption text-ink-muted">Built from your own records: approvals, failures, messages, follow-ups and gaps in your schedule. No AI is involved, so nothing here is guessed.</p>
    </div>
  )
}
