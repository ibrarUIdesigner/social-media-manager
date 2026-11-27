import { Info } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { Skeleton } from '../../components/ui/Feedback'
import { Tooltip } from '../../components/ui/Tooltip'
import { useUsage } from '../../lib/queries'

/** AI token usage for this workspace. Cost is only shown when prices are configured. */
export function UsageCard() {
  const q = useUsage()
  if (q.isError) return null
  if (!q.data) return <Skeleton className="h-64" />
  const u = q.data
  const rows: Array<{ label: string; value: string | null; note?: string }> = [
    { label: 'Calls', value: String(u.calls) },
    { label: 'Failed calls', value: String(u.failed_calls) },
    { label: 'Tokens in', value: u.input_tokens.toLocaleString() },
    { label: 'Tokens out', value: u.output_tokens.toLocaleString() },
    { label: 'Estimated cost', value: u.cost_usd === null ? null : `$${u.cost_usd.toFixed(4)}`, note: u.cost_note ?? undefined },
  ]
  return (
    <Card className="overflow-hidden" aria-label="AI usage">
      <div className="px-5 pt-4">
        <h2 className="text-h2">AI usage</h2>
        <p className="mt-0.5 text-caption text-ink-muted">This workspace, all time</p>
      </div>
      <dl className="mt-3 divide-y divide-line px-5 pb-2">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-3 py-2.5">
            <dt className="text-small text-ink-muted">{r.label}</dt>
            <dd className="tabular font-display text-lg">
              {r.value !== null ? r.value : (
                <Tooltip text={r.note ?? 'Prices are not configured'}>
                  <span className="inline-flex items-center gap-1 font-sans text-small text-ink-muted">Unavailable <Info className="size-3.5" aria-label={r.note} /></span>
                </Tooltip>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {u.by_feature.length > 0 && (
        <ul className="space-y-1 border-t border-line bg-surface-sunken/50 px-5 py-3 text-caption text-ink-muted">
          {u.by_feature.map((f) => <li key={f.feature} className="flex justify-between"><span className="font-mono">{f.feature}</span><span className="tabular">{f.calls} calls</span></li>)}
        </ul>
      )}
    </Card>
  )
}
