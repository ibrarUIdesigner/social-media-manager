import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, PenLine, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { FilterChip, SearchInput, Select } from '../../components/ui/Controls'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type ContentItem, type VariantStatus } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
import { useContentList, useProfile, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge, ALL_PLATFORMS } from './badges'

const TABS: { id: '' | VariantStatus; label: string }[] = [
  { id: '', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'needs_review', label: 'Needs review' },
  { id: 'approved', label: 'Approved' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'published', label: 'Published' },
  { id: 'failed', label: 'Failed' },
]
const READY: VariantStatus[] = ['approved', 'scheduled', 'publishing', 'published']
const DOT: Record<string, string> = { published: 'bg-success', scheduled: 'bg-brand', approved: 'bg-brand/60', publishing: 'bg-brand', needs_review: 'bg-warning', failed: 'bg-danger' }

/** One idea with all of its platform versions: how far along each is, at a glance. */
function DraftCard({ it, onOpen, onDelete }: { it: ContentItem; onOpen: () => void; onDelete: () => void }) {
  const n = it.variants.length
  const ready = it.variants.filter((v) => READY.includes(v.status)).length
  const needsYou = it.variants.some((v) => v.status === 'needs_review' || v.status === 'failed')
  const excerpt = it.variants.find((v) => v.body)?.body ?? ''
  return (
    <Card interactive className="group relative flex h-full flex-col overflow-hidden">
      <div className="flex h-1 w-full" aria-hidden>
        {it.variants.length === 0 ? <span className="flex-1 bg-line" /> : it.variants.map((v) => <span key={v.id} className="flex-1" style={{ background: PLATFORM_DOT[v.platform] }} />)}
      </div>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col p-5 text-left">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-[19px] font-medium leading-snug tracking-tight">{it.title}</h2>
          <ArrowUpRight className="mt-1 size-4 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
        </div>
        {excerpt && <p className="mt-2 line-clamp-3 whitespace-pre-line text-small leading-6 text-ink-muted">{excerpt}</p>}

        <ul className="mt-4 space-y-1.5">
          {it.variants.map((v) => (
            <li key={v.id} className="flex items-center gap-2 text-small">
              <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />
              <span className="w-20 shrink-0 font-medium">{PLATFORM_LABEL[v.platform]}</span>
              <StatusBadge status={v.status} />
              {v.status === 'scheduled' && v.scheduled_for && (
                <time className="ml-auto text-caption text-ink-muted" dateTime={v.scheduled_for}>{new Date(v.scheduled_for).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</time>
              )}
            </li>
          ))}
        </ul>

        {n > 0 && (
          <div className="mt-4" role="img" aria-label={`${ready} of ${n} versions approved or beyond`}>
            <div className="flex gap-1">
              {it.variants.map((v) => <span key={v.id} className={cn('h-1.5 flex-1 rounded-full', DOT[v.status] ?? 'bg-line')} />)}
            </div>
            <p className="mt-1.5 text-caption text-ink-muted">{ready === n ? 'All versions approved or published' : `${ready} of ${n} versions approved or beyond`}</p>
          </div>
        )}
      </button>
      <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-sunken/30 px-5 py-2.5">
        <p className="min-w-0 truncate text-caption text-ink-muted">
          {needsYou && <span className="mr-1.5 inline-block size-1.5 rounded-full bg-warning align-middle" aria-label="Needs your attention" />}
          {it.pillar || 'No pillar'} · {it.mode === 'repurpose' ? 'repurposed' : 'new idea'} · {timeAgo(it.created_at)}
        </p>
        <div className="flex items-center gap-1">
          <ImportanceBadge importance={it.importance} />
          <button aria-label={`Delete ${it.title}`} onClick={onDelete}
            className="grid size-8 place-items-center rounded-full text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger-ink"><Trash2 className="size-4" /></button>
        </div>
      </div>
    </Card>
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
    <div className="space-y-5">
      <PageHeader eyebrow="Drafts" title="Everything you have written" subtitle="Each idea with its platform versions and where every version stands."
        actions={<Link to="/studio"><Button icon={<PenLine className="size-4" />}>New content</Button></Link>} />

      {/* Status tabs double as a summary: counts are ideas that have at least one version in that state */}
      <div role="tablist" aria-label="Filter by status" className="scroll-thin flex gap-1.5 overflow-x-auto pb-1">
        {TABS.filter((t) => t.id === '' || counts[t.id]).map((t) => {
          const on = status === t.id
          return (
            <button key={t.id || 'all'} role="tab" aria-selected={on} onClick={() => setStatus(t.id)}
              className={cn('inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-small font-medium transition-colors',
                on ? 'border-brand/50 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:text-ink')}>
              {t.id && <span className={cn('size-2 rounded-full', DOT[t.id] ?? 'bg-line-strong')} aria-hidden />}
              {t.label}
              <span className="tabular rounded-full bg-surface-sunken px-1.5 text-caption text-ink-muted">{counts[t.id] ?? 0}</span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <SearchInput label="Search drafts" placeholder="Search titles and text" value={search} onChange={setSearch} className="w-full sm:w-64" />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Platform filter">
          {ALL_PLATFORMS.map((p) => (
            <FilterChip key={p} active={platform === p} onClick={() => setPlatform(platform === p ? '' : p)}>
              <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />{PLATFORM_LABEL[p]}
            </FilterChip>
          ))}
        </div>
        <Select aria-label="Filter by pillar" className="w-44" value={pillar} onChange={(e) => setPillar(e.target.value)}>
          <option value="">All pillars</option>{(profile.data?.pillars ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
        </Select>
        {filtered && <Button variant="ghost" onClick={clear}>Clear filters</Button>}
        {q.data && <span className="ml-auto text-caption text-ink-muted" aria-live="polite">{shown.length} of {all.length}</span>}
      </div>

      {q.isError ? <ErrorState message="Could not load drafts" error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3"><Skeleton className="h-64" /><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
      ) : shown.length === 0 ? (
        <Card><EmptyState title={filtered ? 'No drafts match these filters' : 'No drafts yet'}
          body={filtered ? 'Try clearing a filter or searching for something else.' : 'Generate your first set of platform drafts in the Content Studio.'}
          action={!filtered ? <Link to="/studio"><Button>Open Content Studio</Button></Link> : <Button variant="secondary" onClick={clear}>Clear filters</Button>} /></Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {shown.map((it) => (
              <motion.li key={it.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }}>
                <DraftCard it={it} onOpen={() => nav(`/studio?item=${it.id}`)} onDelete={() => setToDelete(it)} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} title="Remove this content?"
        body="Unpublished content is deleted for good. Content that has been published is hidden from Drafts, and its publishing history is kept."
        confirmLabel="Remove"
        onConfirm={() => { if (toDelete) remove.mutate(toDelete.id, { onSuccess: () => toast.success('Removed from Drafts'), onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not delete') }) }} />
    </div>
  )
}
