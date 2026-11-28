import { AlertTriangle, ChevronDown, Info, PenLine, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select } from '../../components/ui/Controls'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ApiError, type Evidence, type Recommendation, type StrategyReport } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useStrategies, useStrategyGenerate } from '../../lib/queries'
import { ago, fmtNum } from '../analytics/format'

const TYPE = {
  correlation: { label: 'Correlation, not proof', tone: 'amber' as const },
  observation: { label: 'Observation', tone: 'gray' as const },
  experiment: { label: 'Experiment to try', tone: 'indigo' as const },
}
const CONF = { low: 'Low confidence', medium: 'Medium confidence', high: 'High confidence' }

const show = (e: Evidence) => (e.value === null ? 'Unavailable' : typeof e.value === 'number' ? fmtNum(e.value) : e.value)

export function StrategistTab() {
  const q = useStrategies()
  const gen = useStrategyGenerate()
  const [days, setDays] = useState('30')
  const err = gen.error instanceof ApiError ? gen.error : null

  return (
    <div className="space-y-5">
      <Card className="flex items-start gap-3 border-brand/30 bg-brand-soft/40 p-4 text-small">
        <Info className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
        <p className="text-ink-muted"><span className="font-medium text-ink">Written by AI from your measured data only.</span> Every recommendation lists the numbers it rests on, and anything without real evidence is thrown away. Patterns are shown as correlations. It needs at least 5 posts with engagement data, and it names the metrics that are missing.</p>
      </Card>

      <div className="flex flex-wrap items-end gap-3">
        <Select label="Look at the last" value={days} onChange={(e) => setDays(e.target.value)} className="w-40">
          {[14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
        </Select>
        <Button icon={<Sparkles className="size-4" />} loading={gen.isPending} onClick={() => gen.mutate(Number(days))}>{q.data?.length ? 'Analyse again' : 'Analyse my data'}</Button>
      </div>
      {err && (
        <div role="alert" className="rounded-card border border-line bg-surface-sunken p-4 text-small">
          <p className="font-medium">{err.status === 409 ? 'Not enough data yet' : err.status === 503 ? 'AI is not configured' : 'Could not analyse'}</p>
          <p className="mt-1 text-ink-muted">{err.message}</p>
        </div>
      )}

      {q.isError ? <Card><ErrorState message="Could not load analyses" onRetry={() => void q.refetch()} /></Card>
        : !q.data ? <Skeleton className="h-48" />
        : q.data.length === 0 ? <Card><EmptyState title="No analysis yet" body="Run one once you have at least 5 published posts with synced metrics." /></Card>
        : (
          <div className="space-y-6">
            <Report r={q.data[0]} />
            {q.data.length > 1 && (
              <details className="rounded-card border border-line bg-surface p-4">
                <summary className="cursor-pointer text-small font-medium">Earlier analyses ({q.data.length - 1})</summary>
                <div className="mt-4 space-y-6">{q.data.slice(1).map((r) => <Report key={r.id} r={r} />)}</div>
              </details>
            )}
          </div>
        )}
    </div>
  )
}

function Report({ r }: { r: StrategyReport }) {
  return (
    <section aria-label={`Analysis from ${new Date(r.created_at).toLocaleDateString()}`} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
        <Badge tone="indigo" icon={<Sparkles className="size-3" aria-hidden />}>AI analysis</Badge>
        <span>{ago(r.created_at)}, last {r.period_days} days, {r.sample.measured_posts} measured posts</span>
        {r.sample.recommendations_dropped > 0 && <span>{r.sample.recommendations_dropped} suggestion(s) discarded for lacking evidence</span>}
      </div>
      <p className="text-body">{r.summary}</p>
      <ul className="space-y-3">{r.recommendations.map((rec) => <Rec key={rec.action} rec={rec} />)}</ul>
      {r.missing_data.length > 0 && (
        <details className="rounded-card border border-line bg-surface-sunken/40 p-3 text-small">
          <summary className="cursor-pointer font-medium">{r.missing_data.length} metrics were not available to the analysis</summary>
          <ul className="mt-2 space-y-1 text-ink-muted">{r.missing_data.map((m) => <li key={m.id}>{m.label}: {m.reason}</li>)}</ul>
        </details>
      )}
    </section>
  )
}

function Rec({ rec }: { rec: Recommendation }) {
  const [open, setOpen] = useState(true)
  const t = TYPE[rec.type]
  return (
    <li>
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={t.tone}>{t.label}</Badge>
          <Badge tone="gray">{CONF[rec.confidence]}</Badge>
        </div>
        <p className="mt-2 font-medium">{rec.action}</p>
        <p className="mt-1 text-small text-ink-muted">{rec.rationale}</p>
        {rec.causal_language && (
          <p className="mt-2 flex items-start gap-1.5 rounded-input bg-warning-soft px-3 py-2 text-caption text-warning-ink">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />The wording suggests a cause. The data only shows an association, so read it as a pattern, not proof.
          </p>
        )}
        <Link to={`/studio?${new URLSearchParams({ brief: rec.action, from: 'a strategist recommendation' }).toString()}`}
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-input bg-brand px-3 text-small font-medium text-brand-on hover:bg-brand-hover">
          <PenLine className="size-3.5" aria-hidden />Draft a post from this
        </Link>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-4 mt-3 inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">
          Evidence ({rec.evidence.length})<ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        {open && (
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {rec.evidence.map((e) => (
              <li key={e.id} className="rounded-input border border-line px-3 py-2 text-small">
                <span className="block text-caption text-ink-muted">{e.label}</span>
                <span className="tabular font-medium">{show(e)}</span>
                {e.coverage && <span className="ml-2 text-caption text-ink-muted">{e.coverage}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </li>
  )
}
