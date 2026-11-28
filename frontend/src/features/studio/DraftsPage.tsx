import { motion, AnimatePresence } from 'framer-motion'
import { ArrowUpRight, PenLine, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { FilterChip, Segmented, Select } from '../../components/ui/Controls'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type ContentItem } from '../../lib/api'
import { timeAgo } from '../../lib/cn'
import { useContentList, useProfile, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge, ALL_PLATFORMS } from './badges'

export function DraftsPage() {
  const nav = useNavigate()
  const toast = useToast()
  const profile = useProfile()
  const { remove } = useStudioMutations()
  const [status, setStatus] = useState('')
  const [platform, setPlatform] = useState('')
  const [pillar, setPillar] = useState('')
  const [toDelete, setToDelete] = useState<ContentItem | null>(null)
  const q = useContentList({ status, platform, pillar })
  const filtered = !!(status || platform || pillar)

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Drafts" title="Everything you have written" subtitle="Each idea with its platform versions and review state."
        actions={<Link to="/studio"><Button icon={<PenLine className="size-4" />}>New content</Button></Link>} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <Segmented name="drafts-status" label="Status" value={status as '' | 'draft' | 'needs_review'} onChange={setStatus}
          options={[{ value: '', label: 'All' }, { value: 'draft', label: 'Draft' }, { value: 'needs_review', label: 'Needs review' }]} />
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
        {filtered && <Button variant="ghost" onClick={() => { setStatus(''); setPlatform(''); setPillar('') }}>Clear filters</Button>}
      </div>

      {q.isError ? <ErrorState message="Could not load drafts" error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? (
        <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
      ) : q.data.length === 0 ? (
        <Card><EmptyState title={filtered ? 'No drafts match these filters' : 'No drafts yet'}
          body={filtered ? 'Try clearing a filter.' : 'Generate your first set of platform drafts in the Content Studio.'}
          action={!filtered ? <Link to="/studio"><Button>Open Content Studio</Button></Link> : undefined} /></Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {q.data.map((it) => (
              <motion.li key={it.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }}>
                <Card interactive className="group relative flex h-full flex-col">
                  <button onClick={() => nav(`/studio?item=${it.id}`)} className="flex min-w-0 flex-1 flex-col p-5 text-left">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-h2 leading-snug">{it.title}</h2>
                      <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                    </div>
                    {it.variants[0]?.body && <p className="mt-2 line-clamp-2 text-small text-ink-muted">{it.variants[0].body}</p>}
                    <ul className="mt-4 flex flex-wrap gap-1.5">
                      {it.variants.map((v) => (
                        <li key={v.id} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-sunken/50 py-0.5 pl-2 pr-0.5 text-caption">
                          <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />{PLATFORM_LABEL[v.platform]}<StatusBadge status={v.status} />
                        </li>
                      ))}
                    </ul>
                  </button>
                  <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-2.5">
                    <p className="min-w-0 truncate text-caption text-ink-muted">{it.pillar || 'No pillar'} · {it.mode === 'repurpose' ? 'repurposed' : 'new idea'} · {timeAgo(it.created_at)}</p>
                    <div className="flex items-center gap-1">
                      <ImportanceBadge importance={it.importance} />
                      <button aria-label={`Delete ${it.title}`} onClick={() => setToDelete(it)}
                        className="grid size-8 place-items-center rounded-full text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger-ink"><Trash2 className="size-4" /></button>
                    </div>
                  </div>
                </Card>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} title="Delete these drafts?"
        body="All platform versions of this content are deleted. This cannot be undone."
        confirmLabel="Delete drafts"
        onConfirm={() => { if (toDelete) remove.mutate(toDelete.id, { onSuccess: () => toast.success('Drafts deleted'), onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not delete') }) }} />
    </div>
  )
}
