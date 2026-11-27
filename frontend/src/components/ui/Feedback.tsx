import { AlertTriangle, Inbox, Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { Tooltip } from './Tooltip'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-input bg-surface-2', className)} aria-hidden />
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="grid size-11 place-items-center rounded-full bg-surface-2 text-muted"><Inbox className="size-5" /></div>
      <h3 className="text-base">{title}</h3>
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
  gray: 'bg-surface-2 text-muted',
  amber: 'bg-warning/15 text-warning',
  green: 'bg-success/15 text-success',
  red: 'bg-danger/15 text-danger',
  indigo: 'bg-accent/15 text-accent',
}
export function Badge({ tone = 'gray', icon, children }: { tone?: keyof typeof tones; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', tones[tone])}>
      {icon}{children}
    </span>
  )
}

/** Metric tile. `value === null` renders the muted "Unavailable" state with a reason. */
export function MetricCard({ label, value, unavailableReason, updatedAt }: {
  label: string; value: string | null; unavailableReason?: string; updatedAt?: string
}) {
  return (
    <div className="rounded-card border border-border bg-surface p-4">
      <p className="text-xs text-muted">{label}</p>
      {value !== null ? (
        <p className="mt-1 text-2xl font-semibold">{value}</p>
      ) : (
        <Tooltip text={unavailableReason ?? 'No data source connected'}>
          <p className="mt-1 inline-flex items-center gap-1.5 text-lg text-muted">
            Unavailable <Info className="size-3.5" aria-label={unavailableReason} />
          </p>
        </Tooltip>
      )}
      {updatedAt && <p className="mt-1 text-xs text-muted">Updated {updatedAt}</p>}
    </div>
  )
}
