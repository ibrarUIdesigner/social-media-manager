import { motion, AnimatePresence } from 'framer-motion'
import { PenLine, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type ContentItem } from '../../lib/api'
import { timeAgo } from '../../lib/cn'
import { useContentList, useProfile, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge, ALL_PLATFORMS } from './badges'

const select = 'h-9 rounded-input border border-border bg-surface px-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30'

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
    <>
      <PageHeader title="Drafts" subtitle="Everything you have generated, with its review state."
        actions={<Link to="/studio"><Button icon={<PenLine className="size-4" />}>New content</Button></Link>} />

      <div className="mb-4 flex flex-wrap gap-2">
        <select aria-label="Filter by status" className={select} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option><option value="draft">Draft</option><option value="needs_review">Needs review</option>
        </select>
        <select aria-label="Filter by platform" className={select} value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="">All platforms</option>{ALL_PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
        </select>
        <select aria-label="Filter by pillar" className={select} value={pillar} onChange={(e) => setPillar(e.target.value)}>
          <option value="">All pillars</option>{(profile.data?.pillars ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        {filtered && <Button variant="ghost" onClick={() => { setStatus(''); setPlatform(''); setPillar('') }}>Clear filters</Button>}
      </div>

      {q.isError ? <ErrorState message="Could not load drafts" onRetry={() => void q.refetch()} /> : !q.data ? (
        <div className="space-y-2"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      ) : q.data.length === 0 ? (
        <Card><EmptyState title={filtered ? 'No drafts match these filters' : 'No drafts yet'}
          body={filtered ? 'Try clearing a filter.' : 'Generate your first set of platform drafts in the Content Studio.'}
          action={!filtered ? <Link to="/studio"><Button>Open Content Studio</Button></Link> : undefined} /></Card>
      ) : (
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {q.data.map((it) => (
              <motion.li key={it.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -20 }}>
                <Card interactive className="flex items-start gap-3 p-4">
                  <button onClick={() => nav(`/studio?item=${it.id}`)} className="min-w-0 flex-1 text-left">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{it.title}</span><ImportanceBadge importance={it.importance} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{it.pillar || 'No pillar'} · {it.mode === 'repurpose' ? 'repurposed' : 'new idea'} · {timeAgo(it.created_at)}</p>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {it.variants.map((v) => (
                        <li key={v.id} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs">
                          <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />{PLATFORM_LABEL[v.platform]}<StatusBadge status={v.status} />
                        </li>
                      ))}
                    </ul>
                  </button>
                  <button aria-label={`Delete ${it.title}`} onClick={() => setToDelete(it)} className="grid size-8 place-items-center rounded-input text-muted hover:bg-danger/10 hover:text-danger"><Trash2 className="size-4" /></button>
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
    </>
  )
}
