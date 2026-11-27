import { AlertTriangle, Inbox, Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { Tooltip } from './Tooltip'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-input', className)} aria-hidden />
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="grid size-12 place-items-center rounded-full border border-line bg-brand-soft text-brand-ink"><Inbox className="size-5" /></div>
      <h3 className="text-h2">{title}</h3>
      <p className="max-w-sm text-muted">{body}</p>
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <AlertTriangle className="size-6 text-danger" />
      <p className="font-medium">Something went wrong</p>
      <p className="max-w-sm text-muted">{message}. Your saved data is not affected.</p>
      {onRetry && <Button variant="secondary" onClick={onRetry}>Retry</Button>}
    </div>
  )
}

const tones = {
  gray: 'bg-surface-sunken text-ink-muted',
  amber: 'bg-warning-soft text-warning-ink',
  green: 'bg-success-soft text-success-ink',
  red: 'bg-danger-soft text-danger-ink',
  indigo: 'bg-brand-soft text-brand-ink',
}
export function Badge({ tone = 'gray', icon, children }: { tone?: keyof typeof tones; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption', tones[tone])}>
      {icon}{children}
    </span>
  )
}

/** Metric tile. `value === null` renders the muted "Unavailable" state with a reason. */
export function MetricCard({ label, value, unavailableReason, updatedAt }: {
  label: string; value: string | null; unavailableReason?: string; updatedAt?: string
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-xs">
      <p className="eyebrow">{label}</p>
      {value !== null ? (
        <p className="tabular mt-2 font-display text-metric-sm">{value}</p>
      ) : (
        <Tooltip text={unavailableReason ?? 'No data source connected'}>
          <p className="mt-2 inline-flex items-center gap-1.5 text-body-lg text-ink-muted">
            Unavailable <Info className="size-3.5" aria-label={unavailableReason} />
          </p>
        </Tooltip>
      )}
      {updatedAt && <p className="mt-1 text-xs text-muted">Updated {updatedAt}</p>}
    </div>
  )
}
