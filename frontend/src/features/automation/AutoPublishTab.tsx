import { Info, ListPlus, ListX, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select, Switch } from '../../components/ui/Controls'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type AutoCandidate } from '../../lib/api'
import { useAutoActions, useAutoStatus } from '../../lib/queries'
import { PLATFORM_DOT, PLATFORM_LABEL } from '../studio/badges'

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong')

export function AutoPublishTab() {
  const q = useAutoStatus()
  const act = useAutoActions()
  const toast = useToast()
  if (q.isError) return <Card><ErrorState message="Could not load auto-publish settings" onRetry={() => void q.refetch()} /></Card>
  if (!q.data) return <Skeleton className="h-64" />
  const d = q.data
  const fail = (e: unknown) => toast.error(errText(e))

  return (
    <div className="space-y-5">
      <Card className="flex items-start gap-3 border-brand/30 bg-brand-soft/40 p-4 text-small">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
        <div className="space-y-1">
          <p className="font-medium">Off until you turn it on, platform by platform.</p>
          <p className="text-ink-muted">Only routine drafts that you add to the queue below are ever published automatically: no review flags, every claim verified, no approval needed. Editing a draft removes it from the queue. Anything important or sensitive always waits for your approval. Pauses, quiet hours and daily limits still apply.</p>
        </div>
      </Card>

      {d.workspace_paused && (
        <Card className="flex items-start gap-3 border-warning/40 bg-warning-soft/50 p-4 text-small text-warning-ink">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>Publishing is paused for this workspace, so nothing is scheduled automatically. <Link to="/publishing" className="font-medium underline">Resume publishing</Link> when you are ready.</p>
        </Card>
      )}

      <section aria-label="Platforms" className="grid gap-3 md:grid-cols-2">
        {d.platforms.map((p) => (
          <Card key={p.platform} className="p-4">
            <div className="flex items-center gap-3">
              <span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[p.platform] }} aria-hidden />
              <h3 className="flex-1 text-base font-semibold">{PLATFORM_LABEL[p.platform]}</h3>
              <Switch tone="success" checked={p.enabled} label={`Auto-publish routine posts on ${PLATFORM_LABEL[p.platform]}`}
                onChange={() => act.platform.mutate({ platform: p.platform, enabled: !p.enabled }, { onError: fail })} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-small text-ink-muted">
              {!p.account_connected && <Badge tone="gray">No connected account</Badge>}
              {p.paused && <Badge tone="amber">Platform paused</Badge>}
              {p.enabled && p.account_connected && !p.paused && <Badge tone="green">On</Badge>}
              <span className="ml-auto flex items-center gap-2">
                <label htmlFor={`cap-${p.platform}`}>Posts per day</label>
                <Select id={`cap-${p.platform}`} value={String(p.daily_cap)} className="h-8 w-20"
                  onChange={(e) => act.platform.mutate({ platform: p.platform, daily_cap: Number(e.target.value) }, { onError: fail })}>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              </span>
            </div>
          </Card>
        ))}
      </section>
      <p className="text-caption text-ink-muted">The daily number counts every post scheduled or published that day on the platform, not only automatic ones.</p>

      <section aria-label="Auto-queue">
        <h2 className="mb-2 text-base">Auto-queue ({d.queue.length})</h2>
        {d.queue.length === 0 ? (
          <Card><EmptyState title="Nothing queued" body="Add routine drafts from the list below. They publish in order, oldest first, within your daily limit." /></Card>
        ) : <DraftList items={d.queue} action={(i) => (
          <Button variant="ghost" icon={<ListX className="size-4" />} loading={act.queue.isPending && act.queue.variables?.id === i.id}
            onClick={() => act.queue.mutate({ id: i.id, queued: false }, { onError: fail })}>Remove</Button>
        )} />}
      </section>

      <section aria-label="Routine drafts">
        <h2 className="mb-2 text-base">Routine drafts you can queue ({d.candidates.length})</h2>
        {d.candidates.length === 0 ? (
          <Card><EmptyState title="No routine drafts" body="Write drafts in Content Studio. Drafts that pass the routine checks appear here." action={<Link to="/studio"><Button variant="secondary">Open Content Studio</Button></Link>} /></Card>
        ) : <DraftList items={d.candidates} action={(i) => i.blockers.length > 0 ? (
          <span className="max-w-56 text-right text-caption text-ink-muted">{i.blockers[0]}</span>
        ) : (
          <Button variant="secondary" icon={<ListPlus className="size-4" />} loading={act.queue.isPending && act.queue.variables?.id === i.id}
            onClick={() => act.queue.mutate({ id: i.id, queued: true }, { onSuccess: () => toast.success('Added to the auto-queue'), onError: fail })}>Add to queue</Button>
        )} />}
      </section>
    </div>
  )
}

function DraftList({ items, action }: { items: AutoCandidate[]; action: (i: AutoCandidate) => React.ReactNode }) {
  return (
    <Card>
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_DOT[i.platform] }} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-small font-medium">{i.title} <span className="font-normal text-ink-muted">· {PLATFORM_LABEL[i.platform]}</span></p>
              <p className="line-clamp-2 text-caption text-ink-muted">{i.body}</p>
            </div>
            {action(i)}
          </li>
        ))}
      </ul>
    </Card>
  )
}
