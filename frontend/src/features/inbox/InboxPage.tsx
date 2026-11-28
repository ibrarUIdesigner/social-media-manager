import {
  ArrowLeft, Check, CheckCheck, ChevronDown, Copy, EyeOff, Info, MessageSquarePlus, PenLine, RefreshCw,
  Send, ShieldAlert, Sparkles, UserPlus, X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { FilterChip, Segmented, SearchInput, Select } from '../../components/ui/Controls'
import { EmptyState, ErrorState, Badge, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { ConfirmDialog, Modal, ModalActions } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { Tooltip } from '../../components/ui/Tooltip'
import { ApiError, type InboxDetail, type InboxIntent, type InboxItem, type Platform, type Reply } from '../../lib/api'
import { useEngagement, useInbox, useInboxItem, useInboxSummary, type InboxFilters } from '../../lib/queries'
import { cn } from '../../lib/cn'
import { ago } from '../analytics/format'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, ALL_PLATFORMS } from '../studio/badges'
import { INTENT, IntentBadge } from './../engagement/shared'

const STATUS_OPTIONS = [
  { value: 'open', label: 'Needs attention' },
  { value: 'replied', label: 'Replied' },
  { value: 'ignored', label: 'Ignored' },
  { value: '', label: 'All' },
] as const

const SYNC_REASON: Record<string, string> = {
  needs_scope: 'Needs a permission',
  permission: 'Platform refused access',
  tier: 'Not in your API tier',
  unsupported: 'Not supported',
  error: 'Last sync failed',
}

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong')

export function InboxPage() {
  const [params, setParams] = useSearchParams()
  const [filters, setFilters] = useState<InboxFilters>({ status: 'open', intent: '', platform: '', q: '' })
  const [logOpen, setLogOpen] = useState(false)
  const selected = params.get('item')
  const list = useInbox(filters)
  const summary = useInboxSummary()
  const eng = useEngagement()
  const toast = useToast()

  const select = (id: string | null) => setParams(id ? { item: id } : {}, { replace: true })

  const sync = () =>
    eng.sync.mutate(undefined, {
      onSuccess: (r) => {
        const parts = [`${r.new_items} new message${r.new_items === 1 ? '' : 's'}`]
        if (r.unavailable.length) parts.push(`${r.unavailable.length} account(s) unavailable`)
        if (r.errors.length) parts.push(`${r.errors.length} error(s)`)
        if (r.skipped.length) parts.push(`${r.skipped.length} skipped`)
        if (r.errors.length) toast.error(parts.join(', ')); else toast.success(parts.join(', '))
      },
      onError: (e) => toast.error(errText(e)),
    })

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Engagement"
        title="Inbox"
        subtitle="Comments and mentions on your posts, in one place. Replies are drafted for you and only sent after you approve the exact text."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon={<MessageSquarePlus className="size-4" />} onClick={() => setLogOpen(true)}>Log a message</Button>
            <Button icon={<RefreshCw className="size-4" />} loading={eng.sync.isPending} onClick={sync}>Sync now</Button>
          </div>
        }
      />

      <SyncStatus />

      <div className="flex flex-wrap items-center gap-2">
        <Segmented name="inbox-status" label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={STATUS_OPTIONS} />
        <SearchInput label="Search messages" value={filters.q} onChange={(q) => setFilters({ ...filters, q })} placeholder="Search messages or people" className="w-full sm:w-64" />
        <Select aria-label="Platform" value={filters.platform} onChange={(e) => setFilters({ ...filters, platform: e.target.value })} className="w-40">
          <option value="">All platforms</option>
          {ALL_PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
        </Select>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by detected intent">
        <FilterChip active={filters.intent === ''} onClick={() => setFilters({ ...filters, intent: '' })}>Any intent</FilterChip>
        {(Object.keys(INTENT) as InboxIntent[]).map((i) => (
          <FilterChip key={i} active={filters.intent === i} onClick={() => setFilters({ ...filters, intent: filters.intent === i ? '' : i })}>{INTENT[i].label}</FilterChip>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className={cn(selected && 'hidden xl:block')}>
          {list.isError ? <Card><ErrorState message="Could not load the inbox" onRetry={() => void list.refetch()} /></Card>
            : !list.data ? <div className="space-y-2"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
            : list.data.length === 0 ? (
              <Card><EmptyState title={filters.status === 'open' && !filters.q && !filters.intent && !filters.platform ? 'Nothing needs your attention' : 'No messages match'}
                body={summary.data?.total ? 'Try another filter, or sync to check for new comments.' : 'Sync to pull comments from connected accounts, or log a message you received elsewhere, such as a direct message.'}
                action={<Button variant="secondary" loading={eng.sync.isPending} onClick={sync}>Sync now</Button>} /></Card>
            ) : (
              <ul className="space-y-2" aria-label="Messages">
                {list.data.map((i) => <Row key={i.id} item={i} active={i.id === selected} onClick={() => select(i.id)} />)}
              </ul>
            )}
        </div>
        <div className={cn(!selected && 'hidden xl:block')}>
          {selected ? <Detail id={selected} onBack={() => select(null)} /> : (
            <Card className="hidden xl:block"><EmptyState title="Select a message" body="Pick a message to read it, draft a reply or turn it into a lead." /></Card>
          )}
        </div>
      </div>

      <LogModal open={logOpen} onClose={() => setLogOpen(false)} onLogged={(id) => select(id)} />
    </div>
  )
}

// ------------------------------------------------------------------ sync status
function SyncStatus() {
  const s = useInboxSummary()
  if (!s.data) return null
  const accounts = s.data.accounts
  if (accounts.length === 0) {
    return (
      <Card className="flex items-start gap-3 p-4 text-small text-ink-muted">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>No connected accounts yet, so nothing can sync. <Link to="/accounts" className="font-medium text-brand-ink hover:underline">Connect an account</Link> or log messages by hand.</p>
      </Card>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Sync status per account">
      <span className="text-caption text-ink-muted">Last synced {ago(s.data.last_synced)}</span>
      {accounts.map((a) => {
        const bad = a.unavailable_reason !== '' || a.status !== 'connected'
        const label = a.status !== 'connected' ? `Account ${a.status}` : SYNC_REASON[a.unavailable_reason] ?? ''
        return (
          <Tooltip key={a.account_id} text={a.detail || (a.last_synced_at ? `Synced ${ago(a.last_synced_at)}, ${a.last_new_items} new` : 'Not synced yet')}>
            <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption', bad ? 'border-warning/40 bg-warning-soft text-warning-ink' : 'border-line bg-surface text-ink-muted')}>
              <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[a.platform] }} aria-hidden />
              {PLATFORM_LABEL[a.platform]}{bad ? `: ${label}` : ''}
            </span>
          </Tooltip>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------ list row
function Row({ item, active, onClick }: { item: InboxItem; active: boolean; onClick: () => void }) {
  const who = item.author_name || item.author_handle || 'Unknown'
  return (
    <li>
      <button type="button" onClick={onClick} aria-current={active}
        className={cn('relative w-full overflow-hidden rounded-card border bg-surface p-3.5 pl-4 text-left shadow-xs transition-[border-color,box-shadow] duration-150 hover:shadow-sm',
          active ? 'border-brand/50 ring-2 ring-brand/15' : 'border-line hover:border-line-strong/60')}>
        <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: PLATFORM_DOT[item.platform] }} />
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{who}</span>
          {item.priority === 'high' && item.status === 'new' && <span className="size-2 shrink-0 rounded-full bg-danger" title="High priority" aria-label="High priority" />}
          <time className="ml-auto shrink-0 text-caption text-ink-muted" dateTime={item.received_at}>{ago(item.received_at)}</time>
        </div>
        <p className="mt-1 line-clamp-2 text-small text-ink-muted">{item.body}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <IntentBadge intent={item.intent} />
          <span className="text-caption text-ink-muted">{PLATFORM_LABEL[item.platform]} {item.kind}</span>
          {item.status === 'replied' && <Badge tone="green" icon={<CheckCheck className="size-3" aria-hidden />}>Replied</Badge>}
          {item.status === 'ignored' && <Badge tone="gray">Ignored</Badge>}
          {item.reply && item.reply.status !== 'sent' && <Badge tone="amber">Draft</Badge>}
          {item.lead_id && <Badge tone="indigo">Lead</Badge>}
        </div>
      </button>
    </li>
  )
}

// ------------------------------------------------------------------ detail
function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useInboxItem(id)
  const eng = useEngagement()
  const toast = useToast()
  const [showEarlier, setShowEarlier] = useState(false)

  if (q.isError) return <Card><ErrorState message="Could not load this message" onRetry={() => void q.refetch()} /></Card>
  if (!q.data) return <Skeleton className="h-96" />
  const d = q.data
  const who = d.author_name || d.author_handle || 'Unknown'
  const fail = (e: unknown) => toast.error(errText(e))

  const makeLead = () =>
    eng.toLead.mutate(d.id, {
      onSuccess: (r) => toast.success(r.created ? 'Lead created' : 'Linked to the existing lead'),
      onError: fail,
    })

  return (
    <Card className="overflow-hidden">
      <div className="space-y-4 p-5">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-small font-medium text-ink-muted hover:text-ink xl:hidden">
          <ArrowLeft className="size-4" aria-hidden />Back to messages
        </button>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-h2">{who}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-small text-ink-muted">
              <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[d.platform] }} aria-hidden />{PLATFORM_LABEL[d.platform]} {d.kind}</span>
              {d.author_handle && d.author_handle !== who && <span>{d.author_handle}</span>}
              <span>{new Date(d.received_at).toLocaleString()}</span>
              {d.source === 'manual' && <Badge tone="gray">Logged by hand</Badge>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {d.lead_id ? (
              <Link to={`/leads?lead=${d.lead_id}`}><Button variant="secondary" icon={<UserPlus className="size-4" />}>Open lead</Button></Link>
            ) : (
              <Button variant="secondary" icon={<UserPlus className="size-4" />} loading={eng.toLead.isPending} onClick={makeLead}>Create lead</Button>
            )}
            {d.source === 'platform' && d.kind !== 'message' && (d.intent === 'question' || d.intent === 'lead_signal') && (
              <Tooltip text="Public comments and mentions only. Starts a draft that answers the question without naming the person.">
                <Link to={`/studio?${new URLSearchParams({ platform: d.platform, from: 'an audience question', brief: `Write a post that answers this question from my audience, without naming or quoting the person: "${d.body.slice(0, 400)}"` }).toString()}`}>
                  <Button variant="secondary" icon={<PenLine className="size-4" />}>Answer in a post</Button>
                </Link>
              </Tooltip>
            )}
            {d.status === 'ignored' ? (
              <Button variant="ghost" onClick={() => eng.patchItem.mutate({ id: d.id, status: 'new' }, { onError: fail })}>Restore</Button>
            ) : (
              <Button variant="ghost" icon={<EyeOff className="size-4" />} onClick={() => eng.patchItem.mutate({ id: d.id, status: 'ignored' }, { onSuccess: () => toast.success('Ignored'), onError: fail })}>Ignore</Button>
            )}
          </div>
        </div>

        {d.post && (
          <div className="rounded-input border border-line bg-surface-sunken/60 p-3 text-small">
            <p className="eyebrow mb-1">On your post: {d.post.title}</p>
            <p className="line-clamp-3 text-ink-muted">{d.post.body}</p>
          </div>
        )}

        <blockquote className="rounded-input border-l-4 bg-surface-sunken/40 p-4 text-body" style={{ borderColor: PLATFORM_DOT[d.platform] }}>
          <p className="whitespace-pre-wrap break-words">{d.body}</p>
        </blockquote>

        <div className="flex flex-wrap items-center gap-2 text-small">
          <IntentBadge intent={d.intent} />
          <span className="text-ink-muted">{d.intent_source === 'user' ? 'Set by you.' : 'Rule-based guess, not certain.'}</span>
          <Select aria-label="Change intent" value={d.intent} onChange={(e) => eng.patchItem.mutate({ id: d.id, intent: e.target.value as InboxIntent }, { onError: fail })} className="h-8 w-44 text-small">
            {(Object.keys(INTENT) as InboxIntent[]).map((i) => <option key={i} value={i}>{INTENT[i].label}</option>)}
          </Select>
        </div>
        {d.flags.length > 0 && (
          <ul className="space-y-1" aria-label="Handle with care">
            {d.flags.map((f) => <li key={f} className="flex items-start gap-2 rounded-input bg-warning-soft px-3 py-2 text-small text-warning-ink"><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{f}</li>)}
          </ul>
        )}

        {d.earlier.length > 0 && (
          <div>
            <button type="button" aria-expanded={showEarlier} onClick={() => setShowEarlier(!showEarlier)} className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">
              {d.earlier.length} earlier message{d.earlier.length === 1 ? '' : 's'} from {who}<ChevronDown className={cn('size-4 transition-transform', showEarlier && 'rotate-180')} aria-hidden />
            </button>
            {showEarlier && (
              <ul className="mt-2 space-y-2">
                {d.earlier.map((e) => <li key={e.id} className="rounded-input border border-line p-3 text-small"><span className="text-caption text-ink-muted">{new Date(e.received_at).toLocaleString()}</span><p className="mt-0.5">{e.body}</p></li>)}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-line bg-surface-sunken/30 p-5">
        {d.intent === 'spam' ? (
          <p className="text-small text-ink-muted">This looks like spam, so BrandPilot will not draft a reply. If it is not spam, change the intent above.</p>
        ) : <ReplyPanel key={`${d.id}:${d.reply?.id ?? ''}:${d.reply?.updated_at ?? ''}`} detail={d} />}
        <SentHistory replies={d.replies.filter((r) => r.status === 'sent')} />
      </div>
    </Card>
  )
}

function SentHistory({ replies }: { replies: Reply[] }) {
  if (replies.length === 0) return null
  return (
    <div className="mt-5 space-y-2">
      <p className="eyebrow">Sent replies</p>
      {replies.map((r) => (
        <div key={r.id} className="rounded-input border border-success/30 bg-success-soft/40 p-3 text-small">
          <p className="whitespace-pre-wrap">{r.body}</p>
          <p className="mt-1.5 text-caption text-ink-muted">
            {r.sent_via === 'platform' ? 'Sent by BrandPilot' : 'Sent by you, marked here'} {r.sent_at ? `on ${new Date(r.sent_at).toLocaleString()}` : ''}
          </p>
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ reply composer
function ReplyPanel({ detail }: { detail: InboxDetail }) {
  const eng = useEngagement()
  const toast = useToast()
  const reply = detail.reply
  const [instruction, setInstruction] = useState('')
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState(reply?.body ?? '')
  const [ack, setAck] = useState<string[]>(reply?.acknowledged_flags ?? [])
  const [confirmSend, setConfirmSend] = useState(false)
  const [confirmRetry, setConfirmRetry] = useState(false)


  const fail = (e: unknown) => toast.error(errText(e))
  const busy = eng.suggest.isPending || eng.write.isPending || eng.edit.isPending || eng.approve.isPending || eng.send.isPending
  const dirty = reply ? text !== reply.body : false
  const maxChars = reply?.max_chars ?? 0
  const over = reply ? text.length > maxChars : false
  const allAcked = reply ? reply.flags.every((f) => ack.includes(f)) : false
  const isLive = detail.can_send_on_platform
  const label = PLATFORM_LABEL[detail.platform as Platform]

  if (!reply) {
    return (
      <div className="space-y-3">
        <p className="eyebrow">Reply</p>
        {writing ? (
          <WriteBox onCancel={() => setWriting(false)} onSave={(body) => eng.write.mutate({ id: detail.id, body }, { onError: fail, onSuccess: () => setWriting(false) })} saving={eng.write.isPending} />
        ) : (
          <>
            <Input label="Optional direction for the AI" hint="For example: keep it short, invite them to book a call." value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={400} />
            <div className="flex flex-wrap gap-2">
              <Button icon={<Sparkles className="size-4" />} loading={eng.suggest.isPending}
                onClick={() => eng.suggest.mutate({ id: detail.id, instruction, replace: false }, { onError: fail })}>Suggest a reply</Button>
              <Button variant="secondary" icon={<PenLine className="size-4" />} onClick={() => setWriting(true)}>Write my own</Button>
              {!isLive && <Button variant="ghost" onClick={() => setWriting(true)}>I replied myself</Button>}
            </div>
            <p className="text-caption text-ink-muted">Drafts use your brand profile and verified facts only. Nothing is sent until you approve and press send.</p>
          </>
        )}
      </div>
    )
  }

  const save = () => eng.edit.mutate({ id: reply.id, body: text }, { onError: fail })
  const sentOk = (r: Reply) => (r.status === 'sent' ? toast.success('Reply sent') : r.status === 'failed' ? toast.error(r.last_error || 'The platform did not accept the reply') : undefined)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="eyebrow">Reply</p>
        <Badge tone={reply.source === 'ai' ? 'indigo' : 'gray'} icon={reply.source === 'ai' ? <Sparkles className="size-3" aria-hidden /> : <PenLine className="size-3" aria-hidden />}>{reply.source === 'ai' ? 'AI draft' : 'Written by you'}</Badge>
        <ImportanceBadge importance={reply.importance} />
        {reply.status === 'approved' && !dirty && <Badge tone="green" icon={<Check className="size-3" aria-hidden />}>Approved</Badge>}
        {reply.status === 'failed' && <Badge tone="red">Not sent</Badge>}
      </div>

      <Textarea label="Reply text" value={text} onChange={(e) => setText(e.target.value)} rows={5}
        hint={`${text.length} / ${maxChars} characters. Editing resets approval.`} error={over ? `Over the ${maxChars} character limit by ${text.length - maxChars}.` : undefined} />

      {reply.status === 'failed' && (
        <div role="alert" className="rounded-input bg-danger-soft px-3 py-2 text-small text-danger-ink">
          {reply.last_error || 'The reply was not sent.'}{reply.outcome_unknown && ' It may have been posted anyway. Check the platform before retrying.'}
        </div>
      )}

      {reply.flags.length > 0 && !dirty && (
        <fieldset className="space-y-1.5 rounded-input border border-warning/40 bg-warning-soft/60 p-3">
          <legend className="px-1 text-small font-medium text-warning-ink">Review before approving</legend>
          {reply.flags.map((f) => (
            <label key={f} className="flex cursor-pointer items-start gap-2 text-small">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--brand)]" checked={ack.includes(f)} disabled={reply.status === 'approved'}
                onChange={(e) => setAck(e.target.checked ? [...ack, f] : ack.filter((x) => x !== f))} />
              <span>{f}</span>
            </label>
          ))}
        </fieldset>
      )}
      {reply.problems.length > 0 && !dirty && <ul className="text-small text-danger-ink">{reply.problems.map((p) => <li key={p}>{p}</li>)}</ul>}

      <div className="flex flex-wrap items-center gap-2">
        {dirty ? (
          <Button loading={eng.edit.isPending} disabled={over || !text.trim()} onClick={save}>Save changes</Button>
        ) : reply.status === 'draft' ? (
          <Button icon={<Check className="size-4" />} loading={eng.approve.isPending} disabled={!allAcked || reply.problems.length > 0}
            onClick={() => eng.approve.mutate({ id: reply.id, flags: ack }, { onError: fail })}>Approve this reply</Button>
        ) : (
          <>
            {isLive ? (
              <Button icon={<Send className="size-4" />} loading={eng.send.isPending}
                onClick={() => (reply.outcome_unknown ? setConfirmRetry(true) : setConfirmSend(true))}>
                {reply.status === 'failed' ? 'Retry sending' : `Send on ${label}`}
              </Button>
            ) : (
              <Button variant="secondary" icon={<Copy className="size-4" />} onClick={async () => {
                try { await navigator.clipboard.writeText(reply.body); toast.success('Copied. Paste it into the conversation.') } catch { toast.error('Clipboard is not available here') }
              }}>Copy reply</Button>
            )}
          </>
        )}
        <Button variant="ghost" icon={<CheckCheck className="size-4" />} disabled={busy || dirty}
          onClick={() => eng.markSent.mutate(reply.id, { onSuccess: () => toast.success('Marked as sent'), onError: fail })}>I sent this myself</Button>
        {reply.source === 'ai' && !dirty && (
          <Button variant="ghost" icon={<RefreshCw className="size-4" />} loading={eng.suggest.isPending}
            onClick={() => eng.suggest.mutate({ id: detail.id, instruction, replace: true }, { onError: fail })}>Regenerate</Button>
        )}
        <Button variant="ghost" icon={<X className="size-4" />} disabled={busy}
          onClick={() => eng.remove.mutate(reply.id, { onSuccess: () => toast.success('Draft discarded'), onError: fail })}>Discard</Button>
      </div>
      {reply.source === 'ai' && <Input label="Direction for regenerating" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={400} />}

      <ConfirmDialog open={confirmSend} tone="primary" title={`Send this reply on ${label}?`} confirmLabel="Send reply"
        body={`It will be posted publicly as ${detail.account_handle ?? 'your account'}. Once sent it cannot be unsent from here.`}
        onClose={() => setConfirmSend(false)} onConfirm={() => eng.send.mutate({ id: reply.id, confirm: false }, { onSuccess: sentOk, onError: fail })} />
      <ConfirmDialog open={confirmRetry} tone="danger" title="Retry sending?" confirmLabel="I checked, retry"
        body="The last attempt may have gone through. Open the platform and confirm the reply is not already there. Retrying could post it twice."
        onClose={() => setConfirmRetry(false)} onConfirm={() => eng.send.mutate({ id: reply.id, confirm: true }, { onSuccess: sentOk, onError: fail })} />
    </div>
  )
}

function WriteBox({ onSave, onCancel, saving }: { onSave: (b: string) => void; onCancel: () => void; saving: boolean }) {
  const [body, setBody] = useState('')
  return (
    <div className="space-y-2">
      <Textarea label="Your reply" value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={8000} autoFocus />
      <div className="flex gap-2">
        <Button loading={saving} disabled={!body.trim()} onClick={() => onSave(body)}>Save draft</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ manual log
function LogModal({ open, onClose, onLogged }: { open: boolean; onClose: () => void; onLogged: (id: string) => void }) {
  const eng = useEngagement()
  const toast = useToast()
  const [platform, setPlatform] = useState<Platform>('linkedin')
  const [kind, setKind] = useState('message')
  const [name, setName] = useState('')
  const [handle, setHandle] = useState('')
  const [body, setBody] = useState('')
  const valid = useMemo(() => body.trim().length > 0 && (name.trim() || handle.trim()), [body, name, handle])

  const submit = () =>
    eng.log.mutate({ platform, kind, author_name: name.trim(), author_handle: handle.trim(), body: body.trim() }, {
      onSuccess: (i) => { toast.success('Logged'); setName(''); setHandle(''); setBody(''); onClose(); onLogged(i.id) },
      onError: (e) => toast.error(errText(e)),
    })

  return (
    <Modal open={open} onClose={onClose} title="Log a message" description="For a direct message, email or comment that no API shows BrandPilot. It is stored here so you can draft a reply and track the lead. BrandPilot never contacts anyone first.">
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {ALL_PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
          </Select>
          <Select label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="message">Direct message</option><option value="comment">Comment</option><option value="mention">Mention</option>
          </Select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Their name" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} />
          <Input label="Their handle" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={160} placeholder="@name" />
        </div>
        <Textarea label="What they wrote" value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={5000} />
      </div>
      <ModalActions>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={eng.log.isPending} disabled={!valid} onClick={submit}>Log message</Button>
      </ModalActions>
    </Modal>
  )
}

