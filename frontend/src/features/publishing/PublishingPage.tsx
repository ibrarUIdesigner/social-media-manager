import { motion } from 'framer-motion'
import { CircleCheck, CirclePause, CirclePlay, RotateCcw, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Select, Switch, controlCls } from '../../components/ui/Controls'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type Attempt, type AutomationRow, type Platform, type ReviewEntry } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
import { useAutomation, useAutomationMutation, useHistory, usePublishingQueue, useWorkflow } from '../../lib/queries'
import { PLATFORM_DOT, PLATFORM_LABEL, StatusBadge } from '../studio/badges'

const OUTCOME: Record<Attempt['outcome'], { label: string; tone: 'green' | 'amber' | 'red' | 'gray' | 'indigo' }> = {
  success: { label: 'Success', tone: 'green' },
  transient_error: { label: 'Retryable error', tone: 'amber' },
  permanent_error: { label: 'Failed', tone: 'red' },
  skipped: { label: 'Skipped (duplicate)', tone: 'gray' },
  started: { label: 'In progress', tone: 'indigo' },
}

export function PublishingPage() {
  const auto = useAutomation()
  const set = useAutomationMutation()
  const toast = useToast()
  const [confirmResume, setConfirmResume] = useState(false)
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')

  if (auto.isError) return <ErrorState message="Could not load publishing settings" error={auto.error} onRetry={() => void auto.refetch()} />
  if (!auto.data) return <div className="space-y-3"><Skeleton className="h-8 w-56" /><Skeleton className="h-32" /><Skeleton className="h-48" /></div>
  const g = auto.data.workspace
  const paused = g.is_paused

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Publishing" title="Control room" subtitle="Pause or resume, see what is queued, and review every attempt." />

      <motion.div layout className={cn('relative -mt-2 flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-card border p-5 shadow-xs', paused ? 'border-warning/50 bg-warning-soft' : 'border-success/40 bg-success-soft')}>
        <div className="flex items-center gap-4">
          <span className={cn('relative grid size-12 place-items-center rounded-full', paused ? 'bg-warning/20 text-warning-ink' : 'bg-success/20 text-success-ink')}>
            {!paused && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-success/20" />}
            {paused ? <CirclePause className="relative size-6" aria-hidden /> : <CirclePlay className="relative size-6" aria-hidden />}
          </span>
          <div>
            <p className="font-display text-xl">{paused ? 'Publishing is paused' : 'Publishing is running'}</p>
            <p className="text-sm text-ink-muted">{paused ? `${g.paused_reason || 'Nothing will be posted.'} Scheduled posts wait safely and are not lost.` : auto.data.external_cron ? 'Due posts are published by an external scheduler about every 5 minutes.' : 'Due posts are published automatically about every 30 seconds.'}</p>
            {!auto.data.scheduler_enabled && !auto.data.external_cron && <p className="mt-1 text-sm text-danger-ink">The background scheduler is disabled (SCHEDULER_ENABLED=false). Scheduled posts will not go out.</p>}
          </div>
        </div>
        {paused
          ? <Button icon={<CirclePlay className="size-4" />} onClick={() => setConfirmResume(true)}>Resume publishing</Button>
          : <Button variant="danger" loading={set.isPending} icon={<CirclePause className="size-4" />}
              onClick={() => set.mutate({ platform: null, patch: { is_paused: true, paused_reason: 'Paused by you.' } }, { onSuccess: () => toast.success('Publishing paused'), onError: fail })}>Pause all publishing</Button>}
      </motion.div>

      <section aria-label="Platforms">
        <h2 className="mb-3 text-h2">Platforms</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {auto.data.platforms.map((r) => <PlatformRow key={r.platform} row={r} />)}
        </div>
      </section>

      <Queue />
      <History />

      <ConfirmDialog open={confirmResume} tone="primary" onClose={() => setConfirmResume(false)} title="Resume publishing?"
        body="Posts that are due will be published to your connected accounts. Anything scheduled for later still waits for its time."
        confirmLabel="Resume publishing"
        onConfirm={() => set.mutate({ platform: null, patch: { is_paused: false } }, { onSuccess: () => toast.success('Publishing resumed'), onError: fail })} />
    </div>
  )
}

function PlatformRow({ row }: { row: AutomationRow }) {
  const p = row.platform as Platform
  const set = useAutomationMutation()
  const toast = useToast()
  const [limit, setLimit] = useState(row.daily_post_limit?.toString() ?? '')
  const [qs, setQs] = useState(row.quiet_start ?? '')
  const [qe, setQe] = useState(row.quiet_end ?? '')
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')
  const save = () => {
    const patch: Record<string, unknown> = limit ? { daily_post_limit: Number(limit) } : { clear_daily_limit: true }
    if (qs && qe) Object.assign(patch, { quiet_start: qs, quiet_end: qe })
    else Object.assign(patch, { clear_quiet_hours: true })
    set.mutate({ platform: p, patch }, { onSuccess: () => toast.success(`${PLATFORM_LABEL[p]} limits saved`), onError: fail })
  }
  const field = controlCls
  return (
    <Card className="relative overflow-hidden p-4 pl-5">
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1 transition-opacity', row.is_paused && 'opacity-30')} style={{ background: PLATFORM_DOT[p] }} />
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-semibold"><span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />{PLATFORM_LABEL[p]}</span>
        <Switch tone="success" checked={!row.is_paused} label={`${row.is_paused ? 'Resume' : 'Pause'} ${PLATFORM_LABEL[p]}`}
          onChange={() => set.mutate({ platform: p, patch: { is_paused: !row.is_paused } }, { onError: fail })} />
      </div>
      <p className="mt-1 text-xs text-ink-muted">{row.is_paused ? 'Paused: posts for this platform are held.' : 'Active when workspace publishing is running.'}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs text-muted">Daily limit<input type="number" min={1} max={200} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="None" className={cn(field, 'mt-1 block w-24')} /></label>
        <label className="text-xs text-muted">Quiet from<input type="time" value={qs} onChange={(e) => setQs(e.target.value)} className={cn(field, 'mt-1 block')} /></label>
        <label className="text-xs text-muted">Until<input type="time" value={qe} onChange={(e) => setQe(e.target.value)} className={cn(field, 'mt-1 block')} /></label>
        <Button variant="secondary" loading={set.isPending} onClick={save}>Save</Button>
      </div>
      <p className="mt-2 text-xs text-muted">Quiet hours use the workspace time zone. Leave blank for none.</p>
    </Card>
  )
}

function Queue() {
  const q = usePublishingQueue()
  const w = useWorkflow()
  const toast = useToast()
  const [needConfirm, setNeedConfirm] = useState<string | null>(null)
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')
  const retry = (id: string, confirm: boolean) =>
    w.retry.mutate({ id, confirm }, {
      onSuccess: () => toast.success('Retry queued'),
      onError: (e) => { if (e instanceof ApiError && e.message.includes('may already be on the platform')) setNeedConfirm(id); else fail(e) },
    })
  return (
    <section aria-label="Queue">
      <h2 className="mb-3 text-h2">Queue</h2>
      {q.isError ? <ErrorState message="Could not load the queue" error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <Skeleton className="h-24" /> : q.data.length === 0 ? (
        <Card><EmptyState title="Nothing queued" body="Scheduled, publishing and failed posts show here." action={<Link to="/approvals"><Button>Review drafts</Button></Link>} /></Card>
      ) : (
        <ul className="space-y-2">
          {q.data.map((e: ReviewEntry) => (
            <Card key={e.variant.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[e.variant.platform] }} aria-hidden />
                <span className="font-medium">{e.title}</span><span className="text-sm text-muted">{PLATFORM_LABEL[e.variant.platform]}{e.account_handle ? ` · ${e.account_handle}` : ''}</span>
                <StatusBadge status={e.variant.status} />
                {e.variant.scheduled_for && e.variant.status === 'scheduled' && <span className="text-xs text-muted">{new Date(e.variant.next_attempt_at ?? e.variant.scheduled_for).toLocaleString()}</span>}
                <span className="ml-auto flex gap-2">
                  {e.variant.status === 'scheduled' && <Button variant="secondary" className="h-8" onClick={() => w.cancel.mutate(e.variant.id, { onSuccess: () => toast.success('Cancelled'), onError: fail })}>Cancel</Button>}
                  {e.variant.status === 'failed' && <>
                    <Button className="h-8" icon={<RotateCcw className="size-3.5" />} onClick={() => retry(e.variant.id, false)}>Retry</Button>
                    <Button variant="ghost" className="h-8" onClick={() => w.reopen.mutate(e.variant.id, { onSuccess: () => toast.success('Reopened as draft'), onError: fail })}>Reopen as draft</Button>
                  </>}
                </span>
              </div>
              {e.variant.last_error && <p className={cn('mt-2 text-sm', e.variant.status === 'failed' ? 'text-danger-ink' : 'text-ink-muted')}>{e.variant.last_error}</p>}
            </Card>
          ))}
        </ul>
      )}
      <ConfirmDialog open={!!needConfirm} tone="primary" onClose={() => setNeedConfirm(null)} title="Is it really not posted?"
        body="This attempt was interrupted, so the post may already be live. Check the platform first. Only continue if you have confirmed it is not there; otherwise it would be posted twice."
        confirmLabel="It is not posted, retry" onConfirm={() => { if (needConfirm) retry(needConfirm, true) }} />
    </section>
  )
}

function History() {
  const [outcome, setOutcome] = useState('')
  const h = useHistory(outcome)
  return (
    <section aria-label="Publishing history">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-h2">History</h2>
        <Select aria-label="Filter by outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} className="w-44">
          <option value="">All attempts</option><option value="success">Success</option><option value="transient_error">Retryable errors</option>
          <option value="permanent_error">Failed</option><option value="skipped">Skipped</option>
        </Select>
      </div>
      {h.isError ? <ErrorState message="Could not load history" error={h.error} onRetry={() => void h.refetch()} /> : !h.data ? <Skeleton className="h-32" /> : h.data.length === 0 ? (
        <Card><EmptyState title="No attempts yet" body="Every publishing attempt, successful or not, is recorded here and never deleted." /></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="eyebrow border-b border-line bg-surface-sunken/60">
              <th className="px-4 py-2 font-medium">When</th><th className="px-2 py-2 font-medium">Post</th><th className="px-2 py-2 font-medium">Platform</th>
              <th className="px-2 py-2 font-medium">Attempt</th><th className="px-2 py-2 font-medium">Outcome</th><th className="px-4 py-2 font-medium">Detail</th></tr></thead>
            <tbody>
              {h.data.map((a) => (
                <tr key={a.id} className="border-b border-line transition-colors last:border-0 hover:bg-surface-sunken/40">
                  <td className="whitespace-nowrap px-4 py-2 text-muted" title={new Date(a.started_at).toLocaleString()}>{timeAgo(a.started_at)}</td>
                  <td className="max-w-48 truncate px-2 py-2">{a.title}</td>
                  <td className="px-2 py-2">{PLATFORM_LABEL[a.platform]}</td>
                  <td className="px-2 py-2 text-muted">#{a.attempt_no}</td>
                  <td className="px-2 py-2">{(() => {
                    const o = a.error_code === 'retries_exhausted' ? { label: 'Failed (retries used up)', tone: 'red' as const } : OUTCOME[a.outcome]
                    return <Badge tone={o.tone} icon={a.outcome === 'success' ? <CircleCheck className="size-3" aria-hidden /> : a.outcome.endsWith('error') ? <XCircle className="size-3" aria-hidden /> : undefined}>{o.label}</Badge>
                  })()}</td>
                  <td className="px-4 py-2 text-xs text-muted">{[a.http_status ? `HTTP ${a.http_status}` : '', a.error_message || a.response_excerpt || (a.error_code === 'manual' ? 'Posted manually' : '')].filter(Boolean).join(' · ') || 'Unavailable'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  )
}
