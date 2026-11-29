import { CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, Clock, ExternalLink } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Field'
import { Modal, ModalActions } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type CalendarEntry, type PlannedCalendarEntry, type ReviewEntry } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useAccounts, useCalendar, usePlannedCalendar, useReviewQueue, useWorkflow } from '../../lib/queries'
import { ALL_PLATFORMS, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge } from '../studio/badges'
import { addDays, moveTo, rangeFor, sameDay, shift, startOfDay, title, toLocalInput, type View } from './dates'

const EDGE: Record<string, string> = {
  draft: 'var(--text-muted)', needs_review: 'var(--warning)', approved: 'var(--accent)', scheduled: 'var(--accent)',
  publishing: 'var(--accent)', published: 'var(--success)', failed: 'var(--danger)', cancelled: 'var(--text-muted)',
}
const HOURS = Array.from({ length: 24 }, (_, i) => i)
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

export function CalendarPage() {
  const toast = useToast()
  const w = useWorkflow()
  const queue = useReviewQueue()
  const [view, setView] = useState<View>('month')
  const [anchor, setAnchor] = useState(() => new Date())
  const [platform, setPlatform] = useState('')
  const [open, setOpen] = useState<CalendarEntry | null>(null)
  const [placing, setPlacing] = useState<{ entry: ReviewEntry; day: Date } | null>(null)

  const { start, end, days } = useMemo(() => rangeFor(view, anchor), [view, anchor])
  const cal = useCalendar(start.toISOString(), end.toISOString(), platform)
  const entries = cal.data ?? []
  const plannedQ = usePlannedCalendar(start.toISOString(), end.toISOString())
  const planned = (plannedQ.data ?? []).filter((p) => !platform || p.platform === platform)
  const today = new Date()
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')

  const eligible = (queue.data ?? []).filter((e) => e.variant.status === 'approved' || (e.variant.status === 'draft' && !e.variant.requires_approval))
    .filter((e) => !platform || e.variant.platform === platform)

  const onDrop = (ev: DragEvent, day: Date, hour?: number) => {
    ev.preventDefault()
    const id = ev.dataTransfer.getData('text/variant')
    const kind = ev.dataTransfer.getData('text/kind')
    if (kind === 'scheduled') {
      const e = entries.find((x) => x.variant_id === id)
      if (!e || !e.when || !e.account_id) return
      const to = moveTo(new Date(e.when), day, hour)
      if (to.getTime() < Date.now()) { toast.error('That time is in the past.'); return }
      w.schedule.mutate({ id, account_id: e.account_id, scheduled_for: to.toISOString() }, {
        onSuccess: () => toast.success(`Rescheduled to ${to.toLocaleString()}`), onError: fail })
    } else if (kind === 'queue') {
      const entry = eligible.find((x) => x.variant.id === id)
      if (entry) setPlacing({ entry, day: new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour ?? 9, 0) })
    }
  }
  const dragProps = (e: CalendarEntry) => e.status === 'scheduled' && e.account_id
    ? { draggable: true, onDragStart: (ev: DragEvent) => { ev.dataTransfer.setData('text/variant', e.variant_id); ev.dataTransfer.setData('text/kind', 'scheduled') } }
    : {}
  const allow = { onDragOver: (ev: DragEvent) => ev.preventDefault() }

  const chip = (e: CalendarEntry) => (
    <button key={e.variant_id} onClick={() => setOpen(e)} {...dragProps(e)} title={`${e.title} · ${PLATFORM_LABEL[e.platform]} · ${e.status.replace('_', ' ')}`}
      className={cn('flex w-full items-center gap-1.5 truncate rounded-md border border-l-[3px] border-line bg-surface px-1.5 py-1 text-left text-[11px] shadow-xs transition-[box-shadow,border-color] hover:border-line-strong hover:shadow-sm', e.status === 'scheduled' && e.account_id && 'cursor-grab')}
      style={{ borderLeftColor: EDGE[e.status] }}>
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: PLATFORM_DOT[e.platform] }} aria-hidden />
      {e.when && <span className="shrink-0 text-muted">{time(e.when)}</span>}
      <span className="truncate">{e.title}</span>
    </button>
  )
  const forDay = (d: Date) => entries.filter((e) => e.when && sameDay(new Date(e.when), d))
  // Ideas from the Content Planner that have not become drafts yet: visible so gaps show, but not draggable.
  const plannedFor = (d: Date) => planned.filter((p) => sameDay(new Date(p.when), d))
  const plannedChip = (p: PlannedCalendarEntry) => (
    <Link key={p.id} to={`/planner?account=${p.account_id}`} title={`Planned idea for ${p.account_name}: ${p.title}${p.status === 'approved' ? ' (approved, not drafted)' : ' (suggested)'}`}
      className="flex w-full items-center gap-1.5 truncate rounded-md border border-dashed border-line-strong/60 bg-surface-sunken/50 px-1.5 py-1 text-left text-[11px] text-ink-muted transition-colors hover:border-brand/50 hover:text-ink">
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: PLATFORM_DOT[p.platform] }} aria-hidden />
      <span className="shrink-0">{time(p.when)}</span>
      <span className="truncate">{p.title}</span>
    </Link>
  )

  return (
    <>
      <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Content calendar</p>
          <h1 className="mt-1.5 text-display-md">{title(view, anchor)}</h1>
          <p className="mt-1 text-small text-ink-muted">Drag a scheduled post to move it. Times are in your local time zone.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button variant="secondary" aria-label="Previous" onClick={() => setAnchor(shift(view, anchor, -1))}><ChevronLeft className="size-4" /></Button>
            <Button variant="secondary" onClick={() => setAnchor(new Date())}>Today</Button>
            <Button variant="secondary" aria-label="Next" onClick={() => setAnchor(shift(view, anchor, 1))}><ChevronRight className="size-4" /></Button>
          </div>
          <div role="radiogroup" aria-label="View" className="flex rounded-input border border-line bg-surface p-1 shadow-xs">
            {(['month', 'week', 'day'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={view === v} onClick={() => setView(v)}
                className={cn('rounded-xs px-3 py-1 text-small font-medium capitalize transition-colors', view === v ? 'bg-brand text-brand-on shadow-xs' : 'text-ink-muted hover:text-ink')}>{v}</button>
            ))}
          </div>
        </div>
      </header>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Platform filter">
        <button onClick={() => setPlatform('')} aria-pressed={!platform} className={cn('rounded-full border px-3 py-1 text-caption transition-colors', !platform ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:text-ink')}>All platforms</button>
        {ALL_PLATFORMS.map((p) => (
          <button key={p} onClick={() => setPlatform(platform === p ? '' : p)} aria-pressed={platform === p}
            className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-caption transition-colors', platform === p ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:text-ink')}>
            <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />{PLATFORM_LABEL[p]}</button>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_270px]">
        <Card className="overflow-hidden">
          {view === 'month' && (
            <>
              <div className="eyebrow grid grid-cols-7 border-b border-line bg-surface-sunken/60 text-center">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-2">{d}</div>)}
              </div>
              <div className="grid grid-cols-7">
                {days.map((d) => (
                  <div key={d.toISOString()} {...allow} onDrop={(ev) => onDrop(ev, d)}
                    className={cn('min-h-28 space-y-1 border-b border-r border-line p-1.5 transition-colors hover:bg-surface-sunken/40', (d.getDay() === 0 || d.getDay() === 6) && 'bg-surface-sunken/30', d.getMonth() !== anchor.getMonth() && 'bg-surface-sunken/70 text-ink-muted')}>
                    <button onClick={() => { setAnchor(d); setView('day') }} aria-label={`Open ${d.toDateString()}`}
                      className={cn('tabular grid size-6 place-items-center rounded-full text-caption hover:bg-surface-sunken', sameDay(d, today) && 'bg-brand font-semibold text-brand-on hover:bg-brand')}>{d.getDate()}</button>
                    {forDay(d).slice(0, 3).map(chip)}
                    {plannedFor(d).slice(0, 2).map(plannedChip)}
                    {forDay(d).length > 3 && <p className="px-1 text-xs text-muted">+{forDay(d).length - 3} more</p>}
                  </div>
                ))}
              </div>
            </>
          )}
          {view === 'week' && (
            <div className="grid grid-cols-7">
              {days.map((d) => (
                <div key={d.toISOString()} {...allow} onDrop={(ev) => onDrop(ev, d)} className="min-h-96 space-y-1 border-r border-border p-1.5 last:border-r-0">
                  <p className={cn('mb-2 text-center text-xs', sameDay(d, today) ? 'font-semibold text-accent' : 'text-muted')}>{d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</p>
                  {forDay(d).map(chip)}
                  {plannedFor(d).map(plannedChip)}
                </div>
              ))}
            </div>
          )}
          {view === 'day' && (
            <div>
              {HOURS.map((h) => {
                const inHour = forDay(days[0]).filter((e) => e.when && new Date(e.when).getHours() === h)
                const plannedHour = plannedFor(days[0]).filter((e) => new Date(e.when).getHours() === h)
                return (
                  <div key={h} {...allow} onDrop={(ev) => onDrop(ev, days[0], h)} className="flex min-h-10 border-b border-border">
                    <span className="w-14 shrink-0 border-r border-border px-2 py-1 text-xs text-muted">{String(h).padStart(2, '0')}:00</span>
                    <div className="flex-1 space-y-1 p-1">{inHour.map(chip)}{plannedHour.map(plannedChip)}</div>
                  </div>
                )
              })}
            </div>
          )}
          {cal.isError && <p role="alert" className="p-4 text-sm text-danger">Could not load the calendar. <button className="underline" onClick={() => void cal.refetch()}>Retry</button></p>}
        </Card>

        <aside aria-label="Ready to schedule">
          <h2 className="mb-2 text-h3">Ready to schedule</h2>
          <Card className="space-y-2 p-3 max-xl:mb-2">
            {eligible.length === 0 ? <p className="text-sm text-muted">Approved posts appear here. Drag one onto a day. <Link to="/approvals" className="font-medium text-brand-ink hover:underline">Open approvals</Link></p> : eligible.map((e) => (
              <div key={e.variant.id} draggable onDragStart={(ev) => { ev.dataTransfer.setData('text/variant', e.variant.id); ev.dataTransfer.setData('text/kind', 'queue') }}
                className="cursor-grab rounded-lg border border-line bg-surface-sunken/60 p-2.5 text-small transition-[border-color,box-shadow] hover:border-line-strong/60 hover:shadow-sm active:cursor-grabbing">
                <p className="flex items-center gap-1.5 truncate font-medium"><span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[e.variant.platform] }} aria-hidden />{e.title}</p>
                <p className="text-xs text-muted">{PLATFORM_LABEL[e.variant.platform]}</p>
              </div>
            ))}
          </Card>
          <ul className="mt-4 space-y-1.5 text-caption text-ink-muted" aria-label="Colour key">
            {[['Draft', 'var(--ink-muted)'], ['Needs review', 'var(--warning)'], ['Approved or scheduled', 'var(--brand)'], ['Published', 'var(--success)'], ['Failed', 'var(--danger)'], ['Planned idea (no draft yet)', 'var(--line-strong)']].map(([l, c]) => (
              <li key={l} className="flex items-center gap-2"><span className="h-3.5 w-[3px] rounded-full" style={{ background: c }} aria-hidden />{l}</li>
            ))}
          </ul>
        </aside>
      </div>

      </div>
      {open && <EntryModal entry={open} onClose={() => setOpen(null)} />}
      {placing && <PlaceModal entry={placing.entry} day={placing.day} onClose={() => setPlacing(null)} />}
    </>
  )
}

function EntryModal({ entry, onClose }: { entry: CalendarEntry; onClose: () => void }) {
  const w = useWorkflow()
  const toast = useToast()
  const [when, setWhen] = useState(entry.when ? toLocalInput(new Date(entry.when)) : '')
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')
  const canMove = entry.status === 'scheduled' && !!entry.account_id
  return (
    <Modal open onClose={onClose} title={entry.title} icon={CalendarClock}
      description={`${PLATFORM_LABEL[entry.platform]}${entry.account_handle ? ` · ${entry.account_handle}` : ''}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-sunken px-3.5 py-3">
          <span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[entry.platform] }} aria-hidden />
          <StatusBadge status={entry.status} />
          {entry.when && <span className="inline-flex items-center gap-1.5 text-small text-ink-muted"><Clock className="size-3.5" aria-hidden />{entry.status === 'published' ? 'Published' : 'Scheduled for'} {new Date(entry.when).toLocaleString()}</span>}
        </div>
        {entry.last_error && <p role="alert" className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-small text-danger-ink">{entry.last_error}</p>}
        {canMove && (
          <div className="flex items-end gap-2">
            <div className="flex-1"><Input label="Reschedule" type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} /></div>
            <Button loading={w.schedule.isPending} disabled={!when}
              onClick={() => w.schedule.mutate({ id: entry.variant_id, account_id: entry.account_id as string, scheduled_for: new Date(when).toISOString() }, { onSuccess: () => { toast.success('Rescheduled'); onClose() }, onError: fail })}>Move</Button>
          </div>
        )}
      </div>
      <ModalActions>
        <Link to={`/studio?item=${entry.item_id}`} className="inline-flex items-center gap-1.5 self-center text-small font-medium text-brand-ink hover:underline sm:mr-auto">Open in Studio <ExternalLink className="size-3.5" /></Link>
        {entry.status === 'scheduled' && <Button variant="secondary" onClick={() => w.cancel.mutate(entry.variant_id, { onSuccess: () => { toast.success('Schedule cancelled'); onClose() }, onError: fail })}>Cancel schedule</Button>}
      </ModalActions>
    </Modal>
  )
}

function PlaceModal({ entry, day, onClose }: { entry: ReviewEntry; day: Date; onClose: () => void }) {
  const w = useWorkflow()
  const toast = useToast()
  const accounts = useAccounts()
  const live = (accounts.data ?? []).filter((a) => a.platform === entry.variant.platform && a.mode === 'api' && a.status === 'connected')
  const [acct, setAcct] = useState('')
  const [when, setWhen] = useState(toLocalInput(day))
  const chosen = acct || live[0]?.id || ''
  return (
    <Modal open onClose={onClose} title="Schedule post" icon={CalendarPlus}
      description={`${entry.title} · ${PLATFORM_LABEL[entry.variant.platform]}`}>
      <div className="space-y-3">
        {live.length === 0 ? <p className="text-muted">No connected {PLATFORM_LABEL[entry.variant.platform]} account. <Link to="/accounts" className="text-accent hover:underline">Connect one</Link>.</p> : (
          <div className="space-y-1.5">
            <label htmlFor="place-acct" className="block text-sm font-medium">Account</label>
            <select id="place-acct" value={chosen} onChange={(e) => setAcct(e.target.value)} className="h-9 w-full rounded-input border border-line bg-surface px-2 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15">
              {live.map((a) => <option key={a.id} value={a.id}>{a.handle || a.display_name}</option>)}
            </select>
          </div>
        )}
        <Input label="Publish at" type="datetime-local" value={when} min={toLocalInput(addDays(startOfDay(new Date()), 0))} onChange={(e) => setWhen(e.target.value)} />
        <ModalActions>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={w.schedule.isPending} disabled={!chosen || !when}
            onClick={() => w.schedule.mutate({ id: entry.variant.id, account_id: chosen, scheduled_for: new Date(when).toISOString() }, {
              onSuccess: () => { toast.success('Scheduled'); onClose() }, onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong') })}>Schedule</Button>
        </ModalActions>
      </div>
    </Modal>
  )
}

