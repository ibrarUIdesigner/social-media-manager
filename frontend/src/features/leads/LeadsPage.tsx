import { motion } from 'framer-motion'
import { AlertCircle, ArrowRight, BellRing, CalendarClock, Info, Plus, StickyNote } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Segmented, Select } from '../../components/ui/Controls'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { Modal, ModalActions } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { Tooltip } from '../../components/ui/Tooltip'
import { ApiError, type BusinessKpi, type Lead, type LeadChannel, type LeadDetail, type LeadStage } from '../../lib/api'
import { useAttribution, useFollowUps, useLead, useLeadKpis, useLeadMutations, useLeads } from '../../lib/queries'
import { cn } from '../../lib/cn'
import { fmtNum } from '../analytics/format'
import { PLATFORM_DOT, PLATFORM_LABEL } from '../studio/badges'
import { CHANNEL_LABEL, fmtDay, fmtMoney, NEXT_STAGE, SourceBadge, STAGES } from '../engagement/shared'

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong')

export function LeadsPage() {
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<'pipeline' | 'attribution'>('pipeline')
  const [adding, setAdding] = useState(false)
  const leads = useLeads()
  const open = params.get('lead')
  const setOpen = (id: string | null) => setParams(id ? { lead: id } : {}, { replace: true })

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Engagement"
        title="Leads"
        subtitle="Turn conversations into clients. You decide who is a lead, what stage they are in and what a deal is worth. Nothing here is estimated."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add lead</Button>}
      />
      <KpiStrip />
      <FollowUps onOpen={setOpen} />
      <Segmented name="leads-tab" label="View" value={tab} onChange={setTab} options={[{ value: 'pipeline', label: 'Pipeline' }, { value: 'attribution', label: 'Where leads come from' }]} />
      {tab === 'pipeline' ? (
        leads.isError ? <Card><ErrorState message="Could not load leads" onRetry={() => void leads.refetch()} /></Card>
          : !leads.data ? <Skeleton className="h-64" />
          : leads.data.length === 0 ? (
            <Card><EmptyState title="No leads yet" body="Open a message in the Inbox and choose Create lead, or add someone you already talk to."
              action={<div className="flex gap-2"><Link to="/inbox"><Button variant="secondary">Open Inbox</Button></Link><Button onClick={() => setAdding(true)}>Add lead</Button></div>} /></Card>
          ) : <Pipeline leads={leads.data} onOpen={setOpen} />
      ) : <AttributionView />}
      <LeadModal id={open} onClose={() => setOpen(null)} />
      <AddModal open={adding} onClose={() => setAdding(false)} onCreated={setOpen} />
    </div>
  )
}

// ------------------------------------------------------------------ north-star strip
function KpiStrip() {
  const q = useLeadKpis(30)
  if (!q.data) return <Skeleton className="h-24" />
  const f = q.data.funnel.rates
  return (
    <section aria-label="Business outcomes, last 30 days" className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {q.data.kpis.map((k) => <Kpi key={k.name} k={k} />)}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-muted">
        {([['lead_to_qualified', 'Leads qualified'], ['lead_to_client', 'Leads won'], ['win_rate_of_closed', 'Win rate of closed']] as const).map(([k, label]) => (
          <span key={k}>{label}: {f[k].value === null ? <Tooltip text={f[k].reason ?? ''}><span>Unavailable</span></Tooltip> : <><span className="tabular font-medium text-ink">{Math.round(f[k].value * 100)}%</span> ({f[k].n} of {f[k].of})</>}</span>
        ))}
        <span>last 90 days</span>
      </p>
    </section>
  )
}

export function Kpi({ k }: { k: BusinessKpi }) {
  const money = k.unit !== 'count'
  const value = k.value === null ? null : money ? fmtMoney(k.value, k.unit) : fmtNum(k.value)
  return (
    <Card className="p-4">
      <p className="eyebrow">{k.label}</p>
      {value !== null ? <p className="tabular mt-2 font-display text-metric-sm">{value}</p> : (
        <Tooltip text={k.reason ?? ''}><p className="mt-2 inline-flex items-center gap-1.5 text-body-lg text-ink-muted">Unavailable <Info className="size-3.5" aria-label={k.reason ?? ''} /></p></Tooltip>
      )}
      {value === null && k.reason && <p className="mt-1 text-small text-ink-muted">{k.reason}</p>}
      {k.coverage && <p className="mt-1 text-caption text-ink-muted">{k.coverage}</p>}
    </Card>
  )
}

// ------------------------------------------------------------------ follow-ups
function FollowUps({ onOpen }: { onOpen: (id: string) => void }) {
  const q = useFollowUps()
  if (!q.data || q.data.length === 0) return null
  return (
    <Card className="border-warning/40 bg-warning-soft/50 p-4">
      <p className="flex items-center gap-2 font-medium text-warning-ink"><BellRing className="size-4" aria-hidden />{q.data.length} follow-up{q.data.length === 1 ? '' : 's'} due</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {q.data.map((l) => (
          <li key={l.id}><button type="button" onClick={() => onOpen(l.id)} className="rounded-full border border-warning/40 bg-surface px-3 py-1 text-small hover:border-warning">{l.name} <span className="text-ink-muted">· {fmtDay(l.next_follow_up_at)}</span></button></li>
        ))}
      </ul>
    </Card>
  )
}

// ------------------------------------------------------------------ pipeline
function Pipeline({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  return (
    <div className="scroll-thin -mx-1 overflow-x-auto px-1 pb-2">
      <div className="grid min-w-[1080px] grid-cols-6 gap-3">
        {STAGES.map((s) => {
          const col = leads.filter((l) => l.stage === s.id)
          const total = col.filter((l) => l.value_amount !== null)
          return (
            <section key={s.id} aria-label={`${s.label} leads`} className="rounded-card border border-line bg-surface-sunken/50 p-2.5">
              <header className="mb-2 px-1">
                <div className="flex items-center justify-between"><h2 className="text-small font-semibold">{s.label}</h2><span className="tabular rounded-full bg-surface px-2 text-caption text-ink-muted">{col.length}</span></div>
                <p className="text-caption text-ink-muted">{s.hint}</p>
                {total.length > 0 && new Set(total.map((l) => l.currency)).size === 1 && <p className="tabular mt-0.5 text-caption text-ink-muted">{fmtMoney(total.reduce((a, l) => a + (l.value_amount ?? 0), 0), total[0].currency)} entered</p>}
              </header>
              <ul className="space-y-2">
                {col.map((l) => <LeadCard key={l.id} lead={l} onOpen={() => onOpen(l.id)} />)}
                {col.length === 0 && <li className="rounded-input border border-dashed border-line px-2 py-5 text-center text-caption text-ink-muted">Empty</li>}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function LeadCard({ lead, onOpen }: { lead: Lead; onOpen: () => void }) {
  const m = useLeadMutations()
  const toast = useToast()
  const next = NEXT_STAGE[lead.stage]
  return (
    <motion.li layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
      <div className={cn('rounded-input border bg-surface p-3 shadow-xs transition-shadow hover:shadow-md', lead.follow_up_due ? 'border-warning/60' : 'border-line')}>
        <button type="button" onClick={onOpen} className="block w-full text-left">
          <p className="truncate font-medium">{lead.name}</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-caption text-ink-muted">
            {lead.platform && <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_DOT[lead.platform] }} aria-hidden />}
            {[lead.handle, lead.company].filter(Boolean).join(' · ') || 'No contact details'}
          </p>
          {lead.service_interest && <p className="mt-1 truncate text-small">{lead.service_interest}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1.5"><SourceBadge lead={lead} />
            {lead.value_amount !== null && <Badge tone="gray">{fmtMoney(lead.value_amount, lead.currency)}</Badge>}
            {lead.follow_up_due && <Badge tone="amber" icon={<CalendarClock className="size-3" aria-hidden />}>Follow up</Badge>}
          </div>
        </button>
        {next && (
          <button type="button" aria-label={`Move ${lead.name} to ${next}`} disabled={m.stage.isPending}
            onClick={() => m.stage.mutate({ id: lead.id, stage: next }, { onSuccess: () => toast.success(`Moved to ${next}`), onError: (e) => toast.error(errText(e)) })}
            className="mt-2 inline-flex items-center gap-1 text-caption font-medium text-brand-ink hover:underline disabled:opacity-50">Move to {next}<ArrowRight className="size-3" aria-hidden /></button>
        )}
      </div>
    </motion.li>
  )
}

// ------------------------------------------------------------------ lead dialog
function LeadModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useLead(id)
  return (
    <Modal open={!!id} onClose={onClose} title={q.data?.name ?? 'Lead'} description={q.data ? `${STAGES.find((s) => s.id === q.data.stage)?.label} · added ${fmtDay(q.data.created_at)}` : undefined} size="lg">
      {q.isError ? <ErrorState message="Could not load this lead" onRetry={() => void q.refetch()} /> : !q.data ? <Skeleton className="h-64" /> : <LeadForm key={q.data.id} lead={q.data} onClose={onClose} />}
    </Modal>
  )
}

const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '')

function LeadForm({ lead, onClose }: { lead: LeadDetail; onClose: () => void }) {
  const m = useLeadMutations()
  const toast = useToast()
  const [f, setF] = useState({
    company: lead.company, service_interest: lead.service_interest, notes: lead.notes,
    value: lead.value_amount === null ? '' : String(lead.value_amount), currency: lead.currency,
    follow: toLocalInput(lead.next_follow_up_at), channel: lead.attribution_channel as LeadChannel | '',
  })
  const [stage, setStage] = useState<LeadStage>(lead.stage)
  const [stageNote, setStageNote] = useState('')
  const [lostReason, setLostReason] = useState('')
  const [note, setNote] = useState('')
  const fail = (e: unknown) => toast.error(errText(e))
  const closed = lead.stage === 'won' || lead.stage === 'lost'
  const num = f.value.trim() === '' ? null : Number(f.value)
  const badValue = num !== null && (!Number.isFinite(num) || num < 0)

  const save = () =>
    m.patch.mutate({
      id: lead.id,
      body: {
        company: f.company, service_interest: f.service_interest, notes: f.notes, value_amount: num, currency: f.currency.toUpperCase(),
        next_follow_up_at: f.follow ? new Date(`${f.follow}T09:00:00`).toISOString() : null,
        // Only send the channel when it changed, so it is not recorded as self-reported by accident.
        ...(f.channel !== lead.attribution_channel ? { attribution_channel: f.channel } : {}),
      },
    }, { onSuccess: () => toast.success('Saved'), onError: fail })

  const move = () =>
    m.stage.mutate({ id: lead.id, stage, note: stageNote, lost_reason: lostReason, value_amount: stage === 'won' ? num : undefined }, {
      onSuccess: () => { toast.success(`Moved to ${stage}`); setStageNote(''); setLostReason('') }, onError: fail,
    })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-small text-ink-muted">
        <SourceBadge lead={lead} />
        {lead.platform && <span>{PLATFORM_LABEL[lead.platform]} {lead.handle}</span>}
        {lead.source_post && <span>First seen on “{lead.source_post.title}”</span>}
        {lead.source_inbox_item_id && <Link to={`/inbox?item=${lead.source_inbox_item_id}`} className="font-medium text-brand-ink hover:underline">Open the message</Link>}
      </div>
      {lead.attribution_kind !== 'unknown' && <p className="text-caption text-ink-muted">This shows where the first contact was seen or reported. It is an association, not proof that a post caused the deal.</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Company" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} maxLength={160} />
        <Input label="Interested in" value={f.service_interest} onChange={(e) => setF({ ...f, service_interest: e.target.value })} maxLength={200} placeholder="For example: landing page" />
        <div className="grid grid-cols-[1fr_88px] gap-2">
          <Input label="Deal value" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="Leave empty if unknown" error={badValue ? 'Enter a positive number' : undefined} />
          <Input label="Currency" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} maxLength={3} />
        </div>
        <Input label="Next follow-up" type="date" value={f.follow} onChange={(e) => setF({ ...f, follow: e.target.value })} />
        <Select label="How did they find you?" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as LeadChannel | '' })}>
          <option value="">Unknown</option>
          {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      <Textarea label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} maxLength={5000} />
      <div className="flex justify-end"><Button loading={m.patch.isPending} disabled={badValue} onClick={save}>Save details</Button></div>

      <section className="rounded-input border border-line p-4" aria-label="Change stage">
        <h3 className="text-small font-semibold">Move to another stage</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-[180px_1fr]">
          <Select label="Stage" value={stage} onChange={(e) => setStage(e.target.value as LeadStage)}>
            {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
          {stage === 'lost' ? <Input label="Why was it lost?" value={lostReason} onChange={(e) => setLostReason(e.target.value)} maxLength={500} hint="Required. It helps you learn." />
            : <Input label="Note (optional)" value={stageNote} onChange={(e) => setStageNote(e.target.value)} maxLength={1000} />}
        </div>
        {stage === 'won' && <p className="mt-2 flex items-start gap-1.5 text-caption text-ink-muted"><AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />The deal value above counts towards revenue only if you also set how they found you.</p>}
        <div className="mt-3 flex justify-end"><Button variant="secondary" loading={m.stage.isPending} disabled={stage === lead.stage || (stage === 'lost' && !lostReason.trim()) || badValue} onClick={move}>{closed && stage !== lead.stage && stage !== 'won' && stage !== 'lost' ? 'Reopen lead' : 'Move lead'}</Button></div>
      </section>

      <section aria-label="History">
        <h3 className="mb-2 text-small font-semibold">History</h3>
        <div className="mb-3 flex gap-2">
          <input aria-label="Add a note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note, for example: called, left voicemail" maxLength={2000}
            className="h-9 flex-1 rounded-input border border-line bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15" />
          <Button variant="secondary" icon={<StickyNote className="size-4" />} loading={m.note.isPending} disabled={!note.trim()}
            onClick={() => m.note.mutate({ id: lead.id, note }, { onSuccess: () => setNote(''), onError: fail })}>Add</Button>
        </div>
        <ol className="space-y-2">
          {lead.events.map((e) => (
            <li key={e.id} className="rounded-input bg-surface-sunken/50 px-3 py-2 text-small">
              <span className="text-caption text-ink-muted">{new Date(e.created_at).toLocaleString()} · {e.kind === 'stage' ? `${e.from_stage} → ${e.to_stage}` : e.kind.replace('_', ' ')}</span>
              {e.note && <p className="mt-0.5">{e.note}</p>}
            </li>
          ))}
        </ol>
      </section>
      <ModalActions><Button variant="secondary" onClick={onClose}>Close</Button></ModalActions>
    </div>
  )
}

// ------------------------------------------------------------------ add lead
function AddModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const m = useLeadMutations()
  const toast = useToast()
  const [name, setName] = useState('')
  const [handle, setHandle] = useState('')
  const [service, setService] = useState('')
  const [channel, setChannel] = useState<LeadChannel | ''>('')
  const close = () => { setName(''); setHandle(''); setService(''); setChannel(''); onClose() }
  return (
    <Modal open={open} onClose={close} title="Add a lead" description="Someone you are already talking to. Tell us how they found you if you know; otherwise leave it unknown.">
      <div className="space-y-3">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Handle or email" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={160} />
          <Select label="How did they find you?" value={channel} onChange={(e) => setChannel(e.target.value as LeadChannel | '')}>
            <option value="">Unknown</option>
            {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        <Input label="Interested in" value={service} onChange={(e) => setService(e.target.value)} maxLength={200} />
      </div>
      <ModalActions>
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button loading={m.create.isPending} disabled={!name.trim()} onClick={() => m.create.mutate({ name: name.trim(), handle: handle.trim(), service_interest: service.trim(), attribution_channel: channel }, {
          onSuccess: (l) => { toast.success('Lead added'); close(); onCreated(l.id) }, onError: (e) => toast.error(errText(e)),
        })}>Add lead</Button>
      </ModalActions>
    </Modal>
  )
}

// ------------------------------------------------------------------ attribution
function AttributionView() {
  const q = useAttribution(180)
  if (q.isError) return <Card><ErrorState message="Could not load attribution" onRetry={() => void q.refetch()} /></Card>
  if (!q.data) return <Skeleton className="h-48" />
  const a = q.data
  if (a.total_leads === 0) return <Card><EmptyState title="Nothing to attribute yet" body="Once you have leads, this shows where they first appeared. It needs real leads, so nothing is shown until then." /></Card>
  return (
    <div className="space-y-5">
      <Card className="flex items-start gap-3 border-brand/30 bg-brand-soft/40 p-4 text-small">
        <Info className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
        <div><p className="font-medium">{a.caveat}</p><p className="mt-1 text-ink-muted">{a.note} Last 180 days.</p></div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5"><h2 className="mb-3 text-base">By platform</h2>
          {a.platforms.length === 0 ? <p className="text-small text-ink-muted">No leads with a known source.</p> : (
            <table className="w-full text-small"><thead><tr className="text-left text-caption text-ink-muted"><th className="pb-2 font-medium">Platform</th><th className="pb-2 font-medium">Leads</th><th className="pb-2 font-medium">Won</th><th className="pb-2 font-medium">Won value</th></tr></thead>
              <tbody>{a.platforms.map((p) => (
                <tr key={p.platform} className="border-t border-line"><td className="py-2">{p.platform === 'other' ? 'Not a platform' : PLATFORM_LABEL[p.platform]}</td><td className="tabular">{p.leads}</td><td className="tabular">{p.won}</td>
                  <td className="tabular">{p.won_value === null ? <span className="text-ink-muted">{p.won > 0 ? 'Not entered' : '-'}</span> : <>{p.won_value.toLocaleString()} <span className="text-caption text-ink-muted">({p.won_with_value} of {p.won} entered)</span></>}</td></tr>
              ))}</tbody></table>
          )}
        </Card>
        <Card className="p-5"><h2 className="mb-3 text-base">By first contact</h2>
          <ul className="space-y-1.5 text-small">{a.channels.map((c) => <li key={c.channel} className="flex justify-between border-t border-line pt-1.5 first:border-0 first:pt-0"><span>{CHANNEL_LABEL[c.channel] ?? c.channel}</span><span className="tabular text-ink-muted">{c.leads} lead{c.leads === 1 ? '' : 's'}, {c.won} won</span></li>)}</ul>
        </Card>
        <Card className="p-5"><h2 className="mb-3 text-base">Posts leads first appeared on</h2>
          {a.posts.length === 0 ? <p className="text-small text-ink-muted">No lead is linked to a post yet.</p> : (
            <ul className="space-y-1.5 text-small">{a.posts.map((p) => <li key={p.variant_id} className="flex items-center justify-between gap-3 border-t border-line pt-1.5 first:border-0 first:pt-0"><span className="min-w-0 truncate"><span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: PLATFORM_DOT[p.platform] }} aria-hidden />{p.title}</span><span className="tabular shrink-0 text-ink-muted">{p.leads} lead{p.leads === 1 ? '' : 's'}, {p.won} won</span></li>)}</ul>
          )}
        </Card>
        <Card className="p-5"><h2 className="mb-3 text-base">By content pillar</h2>
          {a.pillars.length === 0 ? <p className="text-small text-ink-muted">Needs leads linked to posts that have a pillar.</p> : (
            <ul className="space-y-1.5 text-small">{a.pillars.map((p) => <li key={p.pillar} className="flex justify-between border-t border-line pt-1.5 first:border-0 first:pt-0"><span>{p.pillar}</span><span className="tabular text-ink-muted">{p.leads} lead{p.leads === 1 ? '' : 's'}, {p.won} won</span></li>)}</ul>
          )}
        </Card>
      </div>
    </div>
  )
}
