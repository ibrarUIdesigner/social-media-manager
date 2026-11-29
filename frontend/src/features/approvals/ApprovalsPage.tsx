import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, ExternalLink, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import type { ReviewEntry, SocialAccount } from '../../lib/api'
import { useAccounts, useReviewQueue } from '../../lib/queries'
import { MediaThumb } from '../media/MediaThumb'
import { DecisionPanel } from '../studio/DecisionPanel'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge } from '../studio/badges'

export function ApprovalsPage() {
  const q = useReviewQueue()
  const accounts = useAccounts()
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Approvals" title="Your decision queue" subtitle="Versions that still need a decision or a time. Approve, then schedule or publish. Nothing is posted until you do."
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
  const [expanded, setExpanded] = useState(false)
  const blocked = v.problems.length > 0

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

      <DecisionPanel v={v} accounts={accounts} />
      </div>
    </Card>
  )
}
