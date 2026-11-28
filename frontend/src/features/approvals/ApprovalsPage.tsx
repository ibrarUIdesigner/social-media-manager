import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Send, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { Select } from '../../components/ui/Controls'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type ReviewEntry, type SocialAccount } from '../../lib/api'
import { useAccounts, useReviewQueue, useWorkflow } from '../../lib/queries'
import { MediaThumb } from '../media/MediaThumb'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge } from '../studio/badges'

export function ApprovalsPage() {
  const q = useReviewQueue()
  const accounts = useAccounts()
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Approvals" title="Your decision queue" subtitle="Review drafts, approve what is ready, then schedule or publish. Nothing is posted until you do."
        actions={q.data && q.data.length > 0 ? <span className="rounded-full bg-surface-sunken px-3 py-1 text-caption text-ink-muted"><span className="tabular font-semibold text-ink">{q.data.length}</span> waiting</span> : undefined} />
      {q.isError ? <ErrorState message="Could not load the review queue" error={q.error} onRetry={() => void q.refetch()} /> : !q.data || !accounts.data ? (
        <div className="space-y-3"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
      ) : q.data.length === 0 ? (
        <Card><EmptyState title="Nothing waiting" body="Generate drafts in the Content Studio. Drafts that need a decision or a schedule appear here."
          action={<Link to="/studio"><Button>Open Content Studio</Button></Link>} /></Card>
      ) : (
        <ul className="space-y-4">
          <AnimatePresence initial={false}>
            {q.data.map((e) => (
              <motion.li key={e.variant.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -24 }}>
                <Entry e={e} accounts={accounts.data} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  )
}

function Entry({ e, accounts }: { e: ReviewEntry; accounts: SocialAccount[] }) {
  const v = e.variant
  const w = useWorkflow()
  const toast = useToast()
  const [comment, setComment] = useState('')
  const [ack, setAck] = useState(false)
  const [when, setWhen] = useState('')
  const [accountId, setAccountId] = useState('')
  const [confirmNow, setConfirmNow] = useState(false)
  const [expanded, setExpanded] = useState(false)

  const mine = accounts.filter((a) => a.platform === v.platform)
  const live = mine.filter((a) => a.mode === 'api' && a.status === 'connected')
  const fallback = mine.filter((a) => a.mode === 'fallback')
  const chosen = accountId || live[0]?.id || ''
  const needsApproval = v.requires_approval && v.status !== 'approved'
  const flagged = v.flags.length > 0 || !v.claims_verified
  const blocked = v.problems.length > 0
  const fail = (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Something went wrong')
  const iso = when ? new Date(when).toISOString() : null
  const minLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)

  const copy = async () => {
    const text = [v.body, v.hashtags.map((t) => `#${t}`).join(' ')].filter(Boolean).join('\n\n')
    try { await navigator.clipboard.writeText(text); toast.success('Copied for manual posting') } catch { toast.error('Clipboard is not available here') }
  }

  return (
    <Card className="relative overflow-hidden">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: PLATFORM_DOT[v.platform] }} />
      <div className="p-5 pl-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-h2">{e.title}</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-caption text-ink-muted"><span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />{PLATFORM_LABEL[v.platform]}</span>
        <StatusBadge status={v.status} /><ImportanceBadge importance={v.importance} />
        <Link to={`/studio?item=${e.item_id}`} className="ml-auto inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">Edit in Studio <ExternalLink className="size-3.5" /></Link>
      </div>

      <div className="mt-4 flex gap-4">
        <div className="min-w-0 flex-1">
          <p className={`whitespace-pre-wrap break-words ${expanded ? '' : 'line-clamp-6'}`}>{v.body}</p>
          {v.body.length > 280 && <button className="mt-1 text-xs font-medium text-brand-ink hover:underline" onClick={() => setExpanded((x) => !x)}>{expanded ? 'Show less' : 'Show all'}</button>}
          {v.hashtags.length > 0 && <p className="mt-2 text-brand-ink">{v.hashtags.map((t) => `#${t}`).join(' ')}</p>}
        </div>
        {v.media[0] && <MediaThumb id={v.media[0].id} mime={v.media[0].mime} alt={v.media[0].alt || v.media[0].name} className="size-24 shrink-0 rounded-card" />}
      </div>

      {(v.flags.length > 0 || v.claims.length > 0) && (
        <div className="mt-4 space-y-1.5 rounded-lg bg-surface-sunken p-3.5 text-sm">
          {v.claims.map((c, i) => (
            <p key={i} className="flex gap-2">{c.verified ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Verified" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Unverified" />}
              <span>{c.text}<span className="block text-xs text-muted">{c.verified ? `Backed by: ${c.fact_statement}` : 'No matching verified fact'}</span></span></p>
          ))}
          {v.flags.filter((f) => !f.startsWith('Unverified claim')).map((f) => <p key={f} className="flex gap-2 text-warning-ink"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />{f}</p>)}
        </div>
      )}
      {blocked && <ul role="alert" className="mt-3 space-y-1 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-ink">{v.problems.map((p) => <li key={p}>{p}</li>)}</ul>}

      {needsApproval ? (
        <div className="-mx-5 -mb-5 mt-5 space-y-3 border-t border-line bg-surface-sunken/50 px-5 py-4 pl-6">
          {flagged && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={ack} onChange={(ev) => setAck(ev.target.checked)} className="mt-1 size-4 accent-[var(--brand)]" />
              I have reviewed the flags above and accept responsibility for publishing this.
            </label>
          )}
          <Input label="Comment (optional)" value={comment} onChange={(ev) => setComment(ev.target.value)} maxLength={1000} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={flagged && !ack} loading={w.approve.isPending} icon={<CheckCircle2 className="size-4" />}
              onClick={() => w.approve.mutate({ id: v.id, comment, acknowledge: ack }, { onSuccess: () => toast.success('Approved'), onError: fail })}>Approve</Button>
            <Button variant="secondary" loading={w.reject.isPending}
              onClick={() => w.reject.mutate({ id: v.id, comment }, { onSuccess: () => toast.success('Sent back to draft'), onError: fail })}>Send back</Button>
          </div>
        </div>
      ) : (
        <div className="-mx-5 -mb-5 mt-5 space-y-3 border-t border-line bg-surface-sunken/50 px-5 py-4 pl-6">
          {live.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Select label="Account" value={chosen} onChange={(ev) => setAccountId(ev.target.value)}>
                {live.map((a) => <option key={a.id} value={a.id}>{a.handle || a.display_name}</option>)}
              </Select>
              <Input label="Publish at" type="datetime-local" min={minLocal} value={when} onChange={(ev) => setWhen(ev.target.value)} />
              <div className="flex gap-2">
                <Button variant="secondary" disabled={!iso || blocked} loading={w.schedule.isPending && !!iso}
                  onClick={() => w.schedule.mutate({ id: v.id, account_id: chosen, scheduled_for: iso }, { onSuccess: () => toast.success('Scheduled'), onError: fail })}>Schedule</Button>
                <Button disabled={blocked} icon={<Send className="size-4" />} onClick={() => setConfirmNow(true)}>Publish now</Button>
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
        </div>
      )}

      <ConfirmDialog open={confirmNow} tone="primary" onClose={() => setConfirmNow(false)} title="Publish now?"
        body={`This posts publicly to ${live.find((a) => a.id === chosen)?.handle ?? PLATFORM_LABEL[v.platform]} as soon as publishing is running. If publishing is paused, it waits until you resume.`}
        confirmLabel="Publish now"
        onConfirm={() => w.schedule.mutate({ id: v.id, account_id: chosen, scheduled_for: null }, { onSuccess: () => toast.success('Queued for publishing'), onError: fail })} />
      </div>
    </Card>
  )
}
