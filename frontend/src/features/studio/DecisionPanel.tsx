import { CheckCircle2, Copy, Send } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Field'
import { Select } from '../../components/ui/Controls'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type SocialAccount, type Variant } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useWorkflow } from '../../lib/queries'
import { PLATFORM_LABEL } from './badges'

const pad = (n: number) => String(n).padStart(2, '0')
/** Local `datetime-local` value (no zone), which is what the input and `new Date()` both expect. */
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

/** Plain shortcuts. They are conveniences, not recommendations: no performance data is implied. */
export function quickPicks(now = new Date()): { label: string; value: string }[] {
  const inTwo = new Date(now.getTime() + 2 * 3600_000)
  inTwo.setMinutes(Math.ceil(inTwo.getMinutes() / 5) * 5, 0, 0)
  const at9 = (days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(9, 0, 0, 0); return d }
  const picks = [{ label: 'In 2 hours', value: toLocalInput(inTwo) }]
  if (now.getHours() < 8) picks.push({ label: 'Today 09:00', value: toLocalInput(at9(0)) })
  picks.push({ label: 'Tomorrow 09:00', value: toLocalInput(at9(1)) })
  const nextMon = at9(((8 - now.getDay()) % 7) || 7)
  picks.push({ label: 'Next Monday 09:00', value: toLocalInput(nextMon) })
  return picks
}

const DEFAULT_WRAP = '-mx-5 -mb-5 mt-5 space-y-3 border-t border-line bg-surface-sunken/50 px-5 py-4 pl-6'

/**
 * The decision step for one platform version: approve (with flag acknowledgement), then schedule,
 * publish now, or hand off for manual posting. Used by Approvals and by the Studio so the same
 * rules apply in both places.
 */
export function DecisionPanel({ v, accounts, className, onScheduled, plannedAt }: {
  v: Variant; accounts: SocialAccount[]; className?: string; onScheduled?: () => void; plannedAt?: string
}) {
  const w = useWorkflow()
  const toast = useToast()
  const [comment, setComment] = useState('')
  const [ack, setAck] = useState(false)
  const [when, setWhen] = useState('')
  const [accountId, setAccountId] = useState('')
  const [confirmNow, setConfirmNow] = useState(false)

  const mine = accounts.filter((a) => a.platform === v.platform)
  const live = mine.filter((a) => a.mode === 'api' && a.status === 'connected')
  const fallback = mine.filter((a) => a.mode === 'fallback')
  // Default to the page the post was written for, then the first connected account.
  const chosen = accountId || live.find((a) => a.id === v.social_account_id)?.id || live[0]?.id || ''
  const needsApproval = v.requires_approval && v.status !== 'approved'
  const flagged = v.flags.length > 0 || !v.claims_verified
  const blocked = v.problems.length > 0
  const fail = (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Something went wrong')
  const iso = when ? new Date(when).toISOString() : null
  const minLocal = toLocalInput(new Date())
  const wrap = className ?? DEFAULT_WRAP

  const copy = async () => {
    const text = [v.body, v.hashtags.map((t) => `#${t}`).join(' ')].filter(Boolean).join('\n\n')
    try { await navigator.clipboard.writeText(text); toast.success('Copied for manual posting') } catch { toast.error('Clipboard is not available here') }
  }

  if (v.status === 'scheduled' || v.status === 'published') {
    return (
      <div className={wrap}>
        <p className="text-small text-ink-muted">
          {v.status === 'published' ? 'Published.' : `Scheduled${v.scheduled_for ? ` for ${new Date(v.scheduled_for).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}.`}{' '}
          <Link to={v.status === 'published' ? '/publishing' : '/calendar'} className="font-medium text-brand-ink hover:underline">{v.status === 'published' ? 'See history' : 'Open calendar'}</Link>
        </p>
      </div>
    )
  }

  return (
    <div className={wrap}>
      {needsApproval ? (
        <>
          {flagged && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={ack} onChange={(ev) => setAck(ev.target.checked)} className="mt-1 size-4 accent-[var(--brand)]" />
              I have reviewed the flags above and accept responsibility for publishing this.
            </label>
          )}
          <Input label="Comment (optional)" value={comment} onChange={(ev) => setComment(ev.target.value)} maxLength={1000} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={flagged && !ack} loading={w.approve.isPending} icon={<CheckCircle2 className="size-4" />}
              onClick={() => w.approve.mutate({ id: v.id, comment, acknowledge: ack }, { onSuccess: () => toast.success('Approved. Pick a time next.'), onError: fail })}>Approve</Button>
            <Button variant="secondary" loading={w.reject.isPending}
              onClick={() => w.reject.mutate({ id: v.id, comment }, { onSuccess: () => toast.success('Sent back to draft'), onError: fail })}>Send back</Button>
          </div>
        </>
      ) : (
        <>
          {live.length > 0 ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label="Account" value={chosen} onChange={(ev) => setAccountId(ev.target.value)}>
                  {live.map((a) => <option key={a.id} value={a.id}>{a.handle || a.display_name}</option>)}
                </Select>
                <Input label="Publish at" type="datetime-local" min={minLocal} value={when} onChange={(ev) => setWhen(ev.target.value)} />
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <Button variant="secondary" disabled={!iso || blocked} loading={w.schedule.isPending && !!iso}
                    onClick={() => w.schedule.mutate({ id: v.id, account_id: chosen, scheduled_for: iso }, { onSuccess: () => { toast.success('Scheduled'); onScheduled?.() }, onError: fail })}>Schedule</Button>
                  <Button disabled={blocked} icon={<Send className="size-4" />} onClick={() => setConfirmNow(true)}>Publish now</Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick times">
                <span className="text-caption text-ink-muted">Quick pick</span>
                {[...(plannedAt && new Date(plannedAt).getTime() > Date.now() ? [{ label: `Planned: ${new Date(plannedAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`, value: toLocalInput(new Date(plannedAt)) }] : []), ...quickPicks()].map((q) => (
                  <button key={q.label} type="button" onClick={() => setWhen(q.value)}
                    className={cn('rounded-full border px-2.5 py-1 text-caption transition-colors', when === q.value ? 'border-brand/50 bg-brand-soft text-brand-ink' : 'border-line text-ink-muted hover:text-ink')}>
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No connected {PLATFORM_LABEL[v.platform]} account in this workspace. <Link to="/accounts" className="font-medium text-brand-ink hover:underline">Connect one</Link> to schedule, or post it yourself below.</p>
          )}
          {(fallback.length > 0 || live.length === 0) && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => void copy()}>Copy for manual posting</Button>
              {v.status === 'approved' || !v.requires_approval ? (
                <Button variant="ghost" onClick={() => w.markPublished.mutate({ id: v.id, note: 'Posted manually' }, { onSuccess: () => toast.success('Recorded as published'), onError: fail })}>I posted it myself</Button>
              ) : null}
            </div>
          )}
          {v.status === 'approved' && <Button variant="ghost" onClick={() => w.reject.mutate({ id: v.id, comment: 'Approval withdrawn' }, { onSuccess: () => toast.success('Approval withdrawn'), onError: fail })}>Withdraw approval</Button>}
        </>
      )}

      <ConfirmDialog open={confirmNow} tone="primary" onClose={() => setConfirmNow(false)} title="Publish now?"
        body={`This posts publicly to ${live.find((a) => a.id === chosen)?.handle ?? PLATFORM_LABEL[v.platform]} as soon as publishing is running. If publishing is paused, it waits until you resume.`}
        confirmLabel="Publish now"
        onConfirm={() => w.schedule.mutate({ id: v.id, account_id: chosen, scheduled_for: null }, { onSuccess: () => { toast.success('Queued for publishing'); onScheduled?.() }, onError: fail })} />
    </div>
  )
}
