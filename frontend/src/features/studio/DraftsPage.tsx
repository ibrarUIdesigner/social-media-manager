import { AnimatePresence, motion } from 'framer-motion'
import { ChevronRight, PenLine, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { SearchInput, Select } from '../../components/ui/Controls'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type ContentItem, type VariantStatus } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
import { useContentList, useProfile, useStudioMutations } from '../../lib/queries'
import { PLATFORM_DOT, PLATFORM_LABEL, ALL_PLATFORMS } from './badges'

const TABS: { id: '' | VariantStatus; label: string }[] = [
  { id: '', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'needs_review', label: 'Review' },
  { id: 'approved', label: 'Approved' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'published', label: 'Published' },
  { id: 'failed', label: 'Failed' },
]
const LABEL: Record<VariantStatus, string> = {
  draft: 'Draft', needs_review: 'Needs review', approved: 'Approved', scheduled: 'Scheduled',
  publishing: 'Publishing', published: 'Published', failed: 'Failed', cancelled: 'Cancelled',
}
const DOT: Record<string, string> = {
  published: 'bg-success', scheduled: 'bg-brand', publishing: 'bg-brand', approved: 'bg-brand/60',
  needs_review: 'bg-warning', failed: 'bg-danger', draft: 'bg-line-strong', cancelled: 'bg-line-strong',
}
const READY: VariantStatus[] = ['approved', 'scheduled', 'publishing', 'published']

/** One idea as one dense row: title and first line, a mark per platform version with its state, pillar, age. */
function Row({ it, onOpen, onDelete }: { it: ContentItem; onOpen: () => void; onDelete: () => void }) {
  const needsYou = it.variants.some((v) => v.status === 'needs_review' || v.status === 'failed')
  const excerpt = (it.variants.find((v) => v.body)?.body ?? '').replace(/\s+/g, ' ')
  const ready = it.variants.filter((v) => READY.includes(v.status)).length
  return (
    <div className="group relative flex items-center transition-colors hover:bg-surface-sunken/60 focus-within:bg-surface-sunken/60">
      <button type="button" onClick={onOpen} aria-label={`Open ${it.title}`}
        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3 pl-4 pr-2 text-left focus-visible:outline-none sm:grid-cols-[minmax(0,1fr)_auto_9.5rem_4.5rem] sm:pl-5">
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            {needsYou && <span className="size-1.5 shrink-0 rounded-full bg-warning" role="img" aria-label="Needs your attention" />}
            <span className="truncate text-small font-semibold">{it.title}</span>
          </span>
          <span className="mt-0.5 block truncate text-caption text-ink-muted">{excerpt || 'No text yet'}</span>
        </span>

        <span className="flex items-center gap-1.5" aria-label={`${ready} of ${it.variants.length} versions approved or beyond`}>
          {it.variants.map((v) => (
            <span key={v.id} className="relative" title={`${PLATFORM_LABEL[v.platform]} · ${LABEL[v.status]}`}>
              <span className="grid size-6 place-items-center rounded-md font-display text-[11px] text-white" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden>{PLATFORM_LABEL[v.platform][0]}</span>
              <span className={cn('absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-surface', DOT[v.status])} aria-hidden />
              <span className="sr-only">{PLATFORM_LABEL[v.platform]}: {LABEL[v.status]}</span>
            </span>
          ))}
        </span>

        <span className="hidden truncate text-caption text-ink-muted sm:block">{it.pillar || 'No pillar'}</span>
        <time className="hidden text-right text-caption text-ink-muted sm:block" dateTime={it.created_at}>{timeAgo(it.created_at)}</time>
      </button>
      <span className="flex shrink-0 items-center pr-3">
        <button type="button" aria-label={`Delete ${it.title}`} onClick={onDelete}
          className="grid size-8 place-items-center rounded-full text-ink-muted opacity-0 transition-[opacity,color,background-color] hover:bg-danger-soft hover:text-danger-ink focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-100"><Trash2 className="size-4" /></button>
        <ChevronRight className="ml-1 size-4 text-ink-muted/60 max-sm:hidden" aria-hidden />
      </span>
    </div>
  )
}

export function DraftsPage() {
  const nav = useNavigate()
  const toast = useToast()
  const profile = useProfile()
  const { remove } = useStudioMutations()
  const [status, setStatus] = useState<'' | VariantStatus>('')
  const [platform, setPlatform] = useState('')
  const [pillar, setPillar] = useState('')
  const [search, setSearch] = useState('')
  const [toDelete, setToDelete] = useState<ContentItem | null>(null)
  const q = useContentList({})
  const all = useMemo(() => q.data ?? [], [q.data])

  const counts = useMemo(() => {
    const c: Record<string, number> = { '': all.length }
    for (const it of all) for (const s of new Set(it.variants.map((v) => v.status))) c[s] = (c[s] ?? 0) + 1
    return c
  }, [all])
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase()
    return all.filter((it) =>
      (!status || it.variants.some((v) => v.status === status)) &&
      (!platform || it.variants.some((v) => v.platform === platform)) &&
      (!pillar || it.pillar === pillar) &&
      (!term || it.title.toLowerCase().includes(term) || it.variants.some((v) => v.body.toLowerCase().includes(term))))
  }, [all, status, platform, pillar, search])
  const filtered = !!(status || platform || pillar || search)
  const clear = () => { setStatus(''); setPlatform(''); setPillar(''); setSearch('') }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Drafts</p>
          <h1 className="mt-1 text-display-md">Everything you have written</h1>
        </div>
        <Link to="/studio"><Button icon={<PenLine className="size-4" />}>New content</Button></Link>
      </header>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div role="tablist" aria-label="Filter by status" className="scroll-thin flex min-w-0 gap-0.5 overflow-x-auto rounded-full border border-line bg-surface p-0.5 shadow-xs">
          {TABS.filter((t) => t.id === '' || counts[t.id]).map((t) => {
            const on = status === t.id
            return (
              <button key={t.id || 'all'} role="tab" aria-selected={on} onClick={() => setStatus(t.id)}
                className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-small font-medium transition-colors', on ? 'bg-brand-soft text-brand-ink' : 'text-ink-muted hover:text-ink')}>
                {t.label}<span className="tabular text-caption opacity-70">{counts[t.id] ?? 0}</span>
              </button>
            )
          })}
        </div>
        <SearchInput label="Search drafts" placeholder="Search" value={search} onChange={setSearch} className="w-full sm:ml-auto sm:w-40" />
        <div className="flex items-center gap-1" role="group" aria-label="Platform filter">
          {ALL_PLATFORMS.map((p) => (
            <button key={p} type="button" aria-pressed={platform === p} title={PLATFORM_LABEL[p]} aria-label={PLATFORM_LABEL[p]} onClick={() => setPlatform(platform === p ? '' : p)}
              className={cn('grid size-8 place-items-center rounded-full border transition-colors', platform === p ? 'border-brand/50 bg-brand-soft' : 'border-line bg-surface hover:border-line-strong')}>
              <span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />
            </button>
          ))}
        </div>
        <Select aria-label="Filter by pillar" className="w-36" value={pillar} onChange={(e) => setPillar(e.target.value)}>
          <option value="">All pillars</option>{(profile.data?.pillars ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
        </Select>
        {filtered && <button type="button" onClick={clear} className="text-small font-medium text-brand-ink hover:underline">Clear</button>}
      </div>

      {q.isError ? <ErrorState message="Could not load drafts" error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? (
        <div className="space-y-px overflow-hidden rounded-card border border-line">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 rounded-none" />)}</div>
      ) : shown.length === 0 ? (
        <div className="rounded-card border border-line bg-surface"><EmptyState title={filtered ? 'No drafts match these filters' : 'No drafts yet'}
          body={filtered ? 'Try clearing a filter or searching for something else.' : 'Generate your first set of platform drafts in the Content Studio.'}
          action={!filtered ? <Link to="/studio"><Button>Open Content Studio</Button></Link> : <Button variant="secondary" onClick={clear}>Clear filters</Button>} /></div>
      ) : (
        <section aria-label="Drafts" className="overflow-hidden rounded-card border border-line bg-surface shadow-xs">
          <div className="hidden grid-cols-[minmax(0,1fr)_auto_9.5rem_4.5rem] gap-x-4 border-b border-line bg-surface-sunken/50 py-2 pl-5 pr-12 text-caption font-medium uppercase tracking-wide text-ink-muted sm:grid" aria-hidden>
            <span>Idea</span><span>Versions</span><span>Pillar</span><span className="text-right">Created</span>
          </div>
          <ul className="divide-y divide-line">
            <AnimatePresence initial={false}>
              {shown.map((it) => (
                <motion.li key={it.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.15 }}>
                  <Row it={it} onOpen={() => nav(`/studio?item=${it.id}`)} onDelete={() => setToDelete(it)} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <p className="border-t border-line bg-surface-sunken/30 px-5 py-2 text-caption text-ink-muted" aria-live="polite">{shown.length} of {all.length} {all.length === 1 ? 'idea' : 'ideas'}</p>
        </section>
      )}

      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} title="Remove this content?"
        body="Unpublished content is deleted for good. Content that has been published is hidden from Drafts, and its publishing history is kept."
        confirmLabel="Remove"
        onConfirm={() => { if (toDelete) remove.mutate(toDelete.id, { onSuccess: () => toast.success('Removed from Drafts'), onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not delete') }) }} />
    </div>
  )
}
