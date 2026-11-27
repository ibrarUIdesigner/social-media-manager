import { Card } from '../../components/ui/Card'
import { MetricCard, Skeleton } from '../../components/ui/Feedback'
import { useUsage } from '../../lib/queries'

/** AI token usage for this workspace. Cost is only shown when prices are configured. */
export function UsageCard() {
  const q = useUsage()
  if (q.isError) return null
  if (!q.data) return <Skeleton className="mt-6 h-28" />
  const u = q.data
  return (
    <Card className="mt-6 p-5" aria-label="AI usage">
      <h2 className="mb-3 text-base">AI usage in this workspace</h2>
      <div className="grid gap-3 sm:grid-cols-4">
        <MetricCard label="Calls" value={String(u.calls)} />
        <MetricCard label="Failed calls" value={String(u.failed_calls)} />
        <MetricCard label="Tokens (in / out)" value={`${u.input_tokens.toLocaleString()} / ${u.output_tokens.toLocaleString()}`} />
        <MetricCard label="Estimated cost" value={u.cost_usd === null ? null : `$${u.cost_usd.toFixed(4)}`} unavailableReason={u.cost_note} />
      </div>
      {u.by_feature.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
          {u.by_feature.map((f) => <li key={f.feature}><span className="font-mono">{f.feature}</span>: {f.calls} calls</li>)}
        </ul>
      )}
    </Card>
  )
}
