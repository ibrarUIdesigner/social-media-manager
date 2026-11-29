import { AnimatePresence, motion } from 'framer-motion'
import { Check, ClipboardPaste, Download, Pencil, RefreshCw, Sparkles, Wand2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Segmented, Select } from '../../components/ui/Controls'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type PageAnalysisInfo, type PlanItemInfo, type PlannerPageData } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
import { usePlannerMutations, usePlannerOverview, usePlannerPage } from '../../lib/queries'
import { PLATFORM_DOT, PLATFORM_LABEL, StatusBadge } from '../studio/badges'
import { ItemModal, PasteModal } from './PlannerModals'

export const FORMAT_LABEL: Record<string, string> = {
  text: 'Text', photo: 'Photo', link: 'Link', question: 'Question', list: 'List', behind_the_scenes: 'Behind the scenes',
}
const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong')
const todayIso = () => new Date().toISOString().slice(0, 10)

function Chips({ items, tone }: { items: string[]; tone?: 'brand' }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((t) => <li key={t} className={cn('rounded-full border px-2.5 py-0.5 text-small', tone === 'brand' ? 'border-brand/30 bg-brand-soft text-brand-ink' : 'border-line bg-surface-sunken/60')}>{t}</li>)}
    </ul>
  )
}

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="eyebrow mb-1">{label}</p>{children}</div>
}

/** What BrandPilot learned about this Page, as short sections the owner can accept into the Page profile. */
function AnalysisView({ a, onApply, applying }: { a: PageAnalysisInfo; onApply: () => void; applying: boolean }) {
  const sources = [
    a.sample.platform_posts && `${a.sample.platform_posts} from the platform`,
    a.sample.pasted_posts && `${a.sample.pasted_posts} pasted`,
    a.sample.brandpilot_posts && `${a.sample.brandpilot_posts} published here`,
  ].filter(Boolean).join(', ')
  return (
    <div className="space-y-5 border-t border-line pt-5">
      <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
        <Badge tone={a.confidence === 'high' ? 'green' : a.confidence === 'medium' ? 'amber' : 'gray'}>{a.confidence} confidence</Badge>
        <span>Read {a.sample.posts_used} posts{sources ? ` (${sources})` : ''}{a.sample.has_about ? ' and the Page description' : ''} · {timeAgo(a.created_at)}</span>
      </div>
      {a.caveats.length > 0 && <ul className="space-y-1 rounded-card bg-warning-soft px-3.5 py-2.5 text-small text-warning-ink">{a.caveats.map((c) => <li key={c}>{c}</li>)}</ul>}
      <div className="grid gap-5 md:grid-cols-3">
        <Block label="Niche"><p className="text-small">{a.niche}</p></Block>
        <Block label="Purpose"><p className="text-small">{a.purpose}</p></Block>
        <Block label="Audience"><p className="text-small">{a.audience}</p></Block>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Block label="Themes it covers"><Chips items={a.themes} /></Block>
        <Block label="Voice"><p className="text-small">{a.style.tone}{a.style.typical_length ? ` · ${a.style.typical_length}` : ''}{a.style.hooks ? ` · opens with ${a.style.hooks}` : ''}</p></Block>
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        <Block label="Already works"><ul className="list-inside list-disc space-y-1 text-small">{a.strengths.map((x) => <li key={x}>{x}</li>)}</ul></Block>
        <Block label="Gaps"><ul className="list-inside list-disc space-y-1 text-small">{a.gaps.map((x) => <li key={x}>{x}</li>)}</ul></Block>
        <Block label="Opportunities"><ul className="list-inside list-disc space-y-1 text-small">{a.opportunities.map((x) => <li key={x}>{x}</li>)}</ul></Block>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Block label="Suggested pillars"><Chips items={a.suggested_pillars} tone="brand" /></Block>
        <Button variant="secondary" loading={applying} onClick={onApply} icon={<Check className="size-4" />}>Use as page profile</Button>
      </div>
    </div>
  )
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-surface shadow-xs" aria-label={title}>
      <header className="flex items-start gap-3 border-b border-line px-5 py-3.5">
        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-caption font-semibold text-brand-ink">{n}</span>
        <div><h2 className="text-body-lg font-semibold leading-6">{title}</h2>{hint && <p className="text-caption text-ink-muted">{hint}</p>}</div>
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

function ItemRow({ it, busy, onEdit, onRegen, onStatus, onDraft }: {
  it: PlanItemInfo; busy: boolean; onEdit: () => void; onRegen: () => void
  onStatus: (s: 'suggested' | 'approved' | 'skipped') => void; onDraft: () => void
}) {
  const when = new Date(it.scheduled_for)
  const done = it.status === 'drafted'
  return (
    <li className={cn('grid gap-x-4 gap-y-2 px-4 py-3.5 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto]', it.status === 'skipped' && 'opacity-50')}>
      <div className="flex items-baseline gap-2 sm:block">
        <p className="tabular text-small font-semibold">{when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</p>
        <p className="text-caption text-ink-muted" title={it.time_note}>{it.time_note.startsWith('Set') ? 'set by you' : it.time_note.startsWith('Default') ? 'default time' : 'data hint'}</p>
      </div>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-small font-semibold">{it.title}</h3>
          {it.pillar && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-caption text-brand-ink">{it.pillar}</span>}
          <span className="rounded-full border border-line px-2 py-0.5 text-caption text-ink-muted">{FORMAT_LABEL[it.format] ?? it.format}</span>
          {it.status === 'approved' && <Badge tone="indigo" icon={<Check className="size-3" aria-hidden />}>Approved</Badge>}
          {done && it.draft?.status && <StatusBadge status={it.draft.status} />}
        </div>
        {it.caption && <p className="line-clamp-2 text-small italic text-ink">{it.caption}</p>}
        <p className="text-caption text-ink-muted">{it.description}{it.rationale ? ` · ${it.rationale}` : ''}</p>
        {it.similar_to && <p className="rounded-input bg-warning-soft px-2.5 py-1.5 text-caption text-warning-ink">Close to an earlier post: “{it.similar_to}”. Regenerate or edit this idea.</p>}
        {it.flags.length > 0 && <ul className="space-y-0.5 text-caption text-warning-ink">{it.flags.map((f) => <li key={f}>{f}</li>)}</ul>}
      </div>
      <div className="flex flex-wrap items-start justify-end gap-1">
        {done ? (
          it.draft && <Link to={`/studio?item=${it.draft.item_id}&when=${encodeURIComponent(it.scheduled_for)}`}><Button variant="secondary" className="h-8">Open draft</Button></Link>
        ) : (
          <>
            {it.status === 'approved'
              ? <Button className="h-8" loading={busy} icon={<Wand2 className="size-3.5" />} onClick={onDraft}>Create draft</Button>
              : it.status === 'skipped'
                ? <Button variant="secondary" className="h-8" onClick={() => onStatus('suggested')}>Restore</Button>
                : <Button variant="secondary" className="h-8" icon={<Check className="size-3.5" />} onClick={() => onStatus('approved')}>Approve</Button>}
            {it.status !== 'skipped' && (
              <>
                <Button variant="ghost" className="h-8 px-2" aria-label="Edit idea" onClick={onEdit}><Pencil className="size-3.5" /></Button>
                <Button variant="ghost" className="h-8 px-2" aria-label="Regenerate idea" loading={busy} onClick={onRegen}><RefreshCw className="size-3.5" /></Button>
                <Button variant="ghost" className="h-8 px-2 hover:text-danger" aria-label="Skip idea" onClick={() => onStatus('skipped')}><X className="size-3.5" /></Button>
              </>
            )}
          </>
        )}
      </div>
    </li>
  )
}

function Workspace({ id }: { id: string }) {
  const q = usePlannerPage(id)
  const m = usePlannerMutations(id)
  const toast = useToast()
  const [pasting, setPasting] = useState(false)
  const [editing, setEditing] = useState<PlanItemInfo | null>(null)
  const [busyItem, setBusyItem] = useState<string | null>(null)
  const [confirmDrafts, setConfirmDrafts] = useState(false)
  const [period, setPeriod] = useState<'week' | 'month'>('week')
  const [perWeek, setPerWeek] = useState('4')
  const [start, setStart] = useState(todayIso)
  const [focus, setFocus] = useState('')
  const fail = (e: unknown) => toast.error(errText(e))

  useEffect(() => { setPeriod('week') }, [id])
  if (q.isError) return <ErrorState message="Could not load this Page" error={q.error} onRetry={() => void q.refetch()} />
  if (!q.data) return <div className="space-y-4"><Skeleton className="h-56" /><Skeleton className="h-40" /></div>
  const d: PlannerPageData = q.data
  const { account, snapshot: s, analysis, plan } = d
  const canRead = account.mode === 'api' && account.platform === 'facebook'
  const items = plan?.items ?? []
  const approved = items.filter((i) => i.status === 'approved')
  const open = items.filter((i) => i.status === 'suggested')
  const days = [...new Set(items.map((i) => new Date(i.scheduled_for).toDateString()))]

  const draftOne = (i: PlanItemInfo) => {
    setBusyItem(i.id)
    m.draft.mutate(i.id, { onSuccess: () => toast.success('Draft created. Open it to approve and schedule.'), onError: fail, onSettled: () => setBusyItem(null) })
  }
  const draftAll = async () => {
    for (const i of approved) {
      setBusyItem(i.id)
      try { await m.draft.mutateAsync(i.id) } catch (e) { fail(e); break }
    }
    setBusyItem(null)
    toast.success('Drafts created. Find them in Drafts.')
  }
  const approveAll = async () => { for (const i of open) { try { await m.setStatus.mutateAsync({ id: i.id, status: 'approved' }) } catch (e) { fail(e); break } } }

  return (
    <div className="space-y-5">
      <Step n={1} title={`Understand ${account.name}`} hint="BrandPilot reads this Page's own words, then describes what it is for.">
        <div className="space-y-4">
          <ul className="grid gap-2 text-small sm:grid-cols-3">
            <li className="rounded-card border border-line p-3">
              <p className="eyebrow">{PLATFORM_LABEL[account.platform]} feed</p>
              <p className="mt-1 font-medium">{s.platform_posts ? `${s.platform_posts} posts read` : s.read ? 'Nothing read' : 'Not read yet'}</p>
              <p className="text-caption text-ink-muted">{s.unavailable_reason ? s.detail : s.fetched_at ? `Read ${timeAgo(s.fetched_at)}${s.category ? ` · ${s.category}` : ''}` : canRead ? 'Read-only' : 'Not available for this account'}</p>
            </li>
            <li className="rounded-card border border-line p-3">
              <p className="eyebrow">Pasted posts</p>
              <p className="mt-1 font-medium">{s.pasted_posts ? `${s.pasted_posts} posts` : 'None'}</p>
              <p className="truncate text-caption text-ink-muted">{s.pasted_preview[0] ?? 'Paste a few real posts for a sharper read'}</p>
            </li>
            <li className="rounded-card border border-line p-3">
              <p className="eyebrow">Your page profile</p>
              <p className="mt-1 font-medium">{account.audience || account.focus || account.pillars.length ? 'Written' : 'Empty'}</p>
              <p className="truncate text-caption text-ink-muted">{account.focus || account.audience || 'Set in Studio or from the analysis'}</p>
            </li>
          </ul>
          {s.about && <p className="rounded-card bg-surface-sunken/60 px-3.5 py-2.5 text-small text-ink-muted"><span className="font-medium text-ink">About: </span>{s.about}</p>}
          <div className="flex flex-wrap gap-2">
            {canRead && <Button variant="secondary" loading={m.read.isPending} icon={<Download className="size-4" />} onClick={() => m.read.mutate(undefined, { onSuccess: (r) => (r.unavailable_reason || r.platform_posts === 0 ? toast.error(r.detail || 'No posts with text were found') : toast.success(`Read ${r.platform_posts} posts`)), onError: fail })}>Read from Facebook</Button>}
            <Button variant="secondary" icon={<ClipboardPaste className="size-4" />} onClick={() => setPasting(true)}>Paste posts</Button>
            <Button loading={m.analyse.isPending} icon={<Sparkles className="size-4" />} onClick={() => m.analyse.mutate(undefined, { onError: fail })}>{analysis ? 'Analyse again' : 'Analyse this page'}</Button>
          </div>
          {analysis && <AnalysisView a={analysis} applying={m.apply.isPending} onApply={() => m.apply.mutate(undefined, { onSuccess: () => toast.success('Saved. Studio now writes for this Page with this profile.'), onError: fail })} />}
        </div>
      </Step>

      <Step n={2} title="Plan the content" hint="Dates come from the cadence you choose. The AI fills each slot with an idea that fits this Page and avoids what it already posted.">
        <div className="flex flex-wrap items-end gap-3">
          <Segmented name="plan-period" label="Period" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'One week' }, { value: 'month', label: 'Four weeks' }]} />
          <div className="w-32"><Select label="Posts per week" value={perWeek} onChange={(e) => setPerWeek(e.target.value)}>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}</Select></div>
          <label className="block text-sm font-medium">Start
            <input type="date" value={start} min={todayIso()} onChange={(e) => setStart(e.target.value)} className="mt-1.5 block h-9 rounded-input border border-line bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15" />
          </label>
          <label className="block min-w-48 flex-1 text-sm font-medium">Focus <span className="font-normal text-ink-muted">(optional)</span>
            <input value={focus} maxLength={500} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. launch week, hiring, a new service" className="mt-1.5 block h-9 w-full rounded-input border border-line bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15" />
          </label>
          <Button loading={m.createPlan.isPending} disabled={!analysis} icon={<Sparkles className="size-4" />}
            onClick={() => m.createPlan.mutate({ period, start, posts_per_week: Number(perWeek), focus: focus.trim() }, { onSuccess: () => toast.success('Plan ready to review'), onError: fail })}>
            {plan ? 'Replace plan' : 'Generate plan'}
          </Button>
        </div>
        {!analysis && <p className="mt-2 text-caption text-ink-muted">Analyse the Page first, so the plan fits it.</p>}
        {plan && <p className="mt-2 text-caption text-ink-muted">Generating a new plan replaces the current one. Ideas already turned into drafts keep their drafts.</p>}
      </Step>

      {plan && (
        <section aria-label="Plan" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-h2">{plan.period === 'week' ? 'This week' : 'Four weeks'} for {account.name}</h2>
              <p className="text-caption text-ink-muted">{items.length} ideas · {approved.length} approved · {items.filter((i) => i.status === 'drafted').length} drafted</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={open.length === 0} onClick={() => void approveAll()}>Approve all ({open.length})</Button>
              <Button disabled={approved.length === 0 || m.draft.isPending} icon={<Wand2 className="size-4" />} onClick={() => setConfirmDrafts(true)}>Create drafts ({approved.length})</Button>
              <Button variant="ghost" className="hover:text-danger" onClick={() => m.deletePlan.mutate(plan.id, { onSuccess: () => toast.success('Plan removed'), onError: fail })}>Delete plan</Button>
            </div>
          </div>
          <div className="overflow-hidden rounded-card border border-line bg-surface shadow-xs">
            {days.map((day) => (
              <div key={day} className="border-b border-line last:border-b-0">
                <p className="bg-surface-sunken/50 px-4 py-1.5 text-caption font-medium uppercase tracking-wide text-ink-muted">
                  {new Date(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
                </p>
                <ul className="divide-y divide-line">
                  <AnimatePresence initial={false}>
                    {items.filter((i) => new Date(i.scheduled_for).toDateString() === day).map((it) => (
                      <motion.div key={it.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <ItemRow it={it} busy={busyItem === it.id}
                          onEdit={() => setEditing(it)}
                          onRegen={() => { setBusyItem(it.id); m.regenerate.mutate({ id: it.id, instruction: '' }, { onSuccess: () => toast.success('New idea for this slot'), onError: fail, onSettled: () => setBusyItem(null) }) }}
                          onStatus={(st) => m.setStatus.mutate({ id: it.id, status: st }, { onError: fail })}
                          onDraft={() => draftOne(it)} />
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <PasteModal open={pasting} onClose={() => setPasting(false)} loading={m.paste.isPending}
        onSave={(text) => m.paste.mutate(text, { onSuccess: (r) => { toast.success(`Saved ${r.pasted_posts} posts`); setPasting(false) }, onError: fail })} />
      {editing && <ItemModal key={editing.id} item={editing} pillars={account.pillars.length ? account.pillars : analysis?.suggested_pillars ?? []} loading={m.patchItem.isPending} onClose={() => setEditing(null)}
        onSave={(fields) => m.patchItem.mutate({ id: editing.id, fields }, { onSuccess: () => { toast.success('Saved. Approve it again when you are happy.'); setEditing(null) }, onError: fail })} />}
      <ConfirmDialog open={confirmDrafts} tone="primary" onClose={() => setConfirmDrafts(false)} title={`Create ${approved.length} ${approved.length === 1 ? 'draft' : 'drafts'}?`}
        body="Each approved idea is written as a full post with one AI call, then checked against your verified facts. Nothing is published; you still approve and schedule each draft."
        confirmLabel="Create drafts" onConfirm={() => void draftAll()} />
    </div>
  )
}

export function PlannerPage() {
  const ov = usePlannerOverview()
  const [params, setParams] = useSearchParams()
  const picked = params.get('account')
  const accounts = ov.data?.accounts ?? []
  const current = accounts.find((a) => a.id === picked) ?? accounts.find((a) => a.platform === 'facebook') ?? accounts[0]

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <p className="eyebrow">Planner</p>
        <h1 className="mt-1 text-display-md">Content planner</h1>
        <p className="mt-1.5 max-w-2xl text-ink-muted">Pick a Page. BrandPilot reads what it already posts, works out its niche and audience, then plans posts that fit it. You review, edit and approve every idea before it becomes a draft.</p>
      </header>

      {ov.isError ? <ErrorState message="Could not load your accounts" error={ov.error} onRetry={() => void ov.refetch()} />
        : !ov.data ? <Skeleton className="h-12" />
        : accounts.length === 0 ? <div className="rounded-card border border-line bg-surface"><EmptyState title="Connect a Page first" body="The planner works per connected account." action={<Link to="/accounts"><Button>Open Accounts</Button></Link>} /></div>
        : (
          <>
            <div role="tablist" aria-label="Page" className="flex flex-wrap gap-2">
              {accounts.map((a) => {
                const on = a.id === current?.id
                return (
                  <button key={a.id} role="tab" aria-selected={on} onClick={() => setParams({ account: a.id })}
                    className={cn('flex items-center gap-2.5 rounded-card border px-3.5 py-2 text-left transition-colors', on ? 'border-brand/50 bg-brand-soft/50' : 'border-line bg-surface hover:border-line-strong')}>
                    <span className="grid size-7 shrink-0 place-items-center rounded-md font-display text-sm text-white" style={{ background: PLATFORM_DOT[a.platform] }} aria-hidden>{PLATFORM_LABEL[a.platform][0]}</span>
                    <span className="min-w-0">
                      <span className="block max-w-44 truncate text-small font-medium">{a.name}</span>
                      <span className="block text-caption text-ink-muted">{a.plan ? `${a.plan.approved + a.plan.drafted} of ${a.plan.total} ready` : a.analysed ? 'Analysed, no plan' : 'Not analysed'}</span>
                    </span>
                  </button>
                )
              })}
            </div>
            {current && <Workspace key={current.id} id={current.id} />}
          </>
        )}
    </div>
  )
}
