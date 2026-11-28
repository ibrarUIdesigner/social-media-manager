import { motion } from 'framer-motion'
import { Image, Palette, PenLine, Plug, Send, Settings2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Card } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { cn, timeAgo } from '../../lib/cn'
import { useAudit } from '../../lib/queries'

const LABELS: Record<string, string> = {
  'workspace.create': 'Workspace created',
  'account.connect': 'Account connected',
  'account.disconnect': 'Account disconnected',
  'account.fallback_add': 'Fallback account added',
  'account.remove': 'Account removed',
  'account.health_failed': 'Account health check failed',
  'content.generate': 'Content generated',
  'content.regenerate': 'Draft regenerated',
  'content.edit': 'Draft edited',
  'content.delete': 'Content deleted',
  'media.upload': 'Media uploaded',
  'media.update': 'Media updated',
  'media.delete': 'Media deleted',
  'post.media_change': 'Post media changed',
  'approval.approve': 'Post approved',
  'approval.reject': 'Post sent back',
  'post.schedule': 'Post scheduled',
  'post.cancel': 'Schedule cancelled',
  'post.reopen': 'Post reopened',
  'post.retry': 'Retry requested',
  'post.mark_published_manually': 'Marked as published manually',
  'publish.success': 'Published',
  'publish.failed': 'Publishing failed',
  'publish.interrupted': 'Publishing interrupted',
  'automation.update': 'Publishing settings changed',
  'analytics.sync': 'Metrics synced',
  'brand_profile.update': 'Brand profile updated',
  'fact.create': 'Verified fact added',
  'fact.update': 'Verified fact changed',
  'fact.delete': 'Verified fact deleted',
}

type Cat = 'Content' | 'Publishing' | 'Accounts' | 'Media' | 'Brand' | 'Settings'
const CAT_OF = (action: string): Cat => {
  if (action.startsWith('content.')) return 'Content'
  if (action.startsWith('publish.') || action.startsWith('post.') || action.startsWith('approval.')) return 'Publishing'
  if (action.startsWith('account.')) return 'Accounts'
  if (action.startsWith('media.')) return 'Media'
  if (action.startsWith('brand_profile.') || action.startsWith('fact.')) return 'Brand'
  return 'Settings'
}
const CAT_ICON: Record<Cat, LucideIcon> = { Content: PenLine, Publishing: Send, Accounts: Plug, Media: Image, Brand: Palette, Settings: Settings2 }
const CATS = Object.keys(CAT_ICON) as Cat[]

function tone(action: string) {
  if (action.includes('failed') || action.includes('interrupted')) return 'bg-danger-soft text-danger-ink'
  if (action === 'publish.success') return 'bg-success-soft text-success-ink'
  return 'bg-brand-soft text-brand-ink'
}

function dayLabel(iso: string) {
  const d = new Date(iso), t = new Date()
  const diff = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

export function ActivityPage() {
  const q = useAudit()
  const [cat, setCat] = useState<Cat | ''>('')
  const rows = (q.data ?? []).filter((a) => !cat || CAT_OF(a.action) === cat)
  const groups = rows.reduce<Array<[string, typeof rows]>>((acc, a) => {
    const k = dayLabel(a.created_at)
    const last = acc[acc.length - 1]
    if (last && last[0] === k) last[1].push(a); else acc.push([k, [a]])
    return acc
  }, [])
  const present = new Set((q.data ?? []).map((a) => CAT_OF(a.action)))

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Audit trail</p>
          <h1 className="mt-1.5 text-display-md">Everything that changed</h1>
          <p className="mt-1.5 text-ink-muted">Changes to this workspace: content, publishing, accounts, profile and settings.</p>
        </div>
        {q.data && q.data.length > 0 && (
          <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5">
            <button onClick={() => setCat('')} aria-pressed={!cat}
              className={cn('rounded-full border px-3 py-1 text-caption', !cat ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:text-ink')}>All</button>
            {CATS.filter((c) => present.has(c)).map((c) => (
              <button key={c} onClick={() => setCat(cat === c ? '' : c)} aria-pressed={cat === c}
                className={cn('rounded-full border px-3 py-1 text-caption', cat === c ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:text-ink')}>{c}</button>
            ))}
          </div>
        )}
      </header>

      {q.isError ? <ErrorState message="Could not load activity" error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <Skeleton className="h-48" /> : q.data.length === 0 ? (
        <Card><EmptyState title="No activity yet" body="Edits to your profile and facts will be recorded here." /></Card>
      ) : (
        <div className="space-y-8">
          {groups.map(([label, list]) => (
            <section key={label} aria-label={label} className="grid gap-3 md:grid-cols-[150px_minmax(0,1fr)] md:gap-8">
              <h2 className="eyebrow md:sticky md:top-4 md:self-start md:pt-3">{label}</h2>
              <ol className="relative space-y-1 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-line">
                {list.map((a, i) => {
                  const Icon = CAT_ICON[CAT_OF(a.action)]
                  return (
                    <motion.li key={a.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.025 }}
                      className="relative flex items-center gap-3 rounded-card px-1 py-2 transition-colors hover:bg-surface">
                      <span className={cn('relative grid size-10 shrink-0 place-items-center rounded-full ring-4 ring-canvas', tone(a.action))}><Icon className="size-4" aria-hidden /></span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{LABELS[a.action] ?? a.action}</p>
                        <p className="font-mono text-caption text-ink-muted">{a.entity_type} · {a.entity_id.slice(0, 8)}</p>
                      </div>
                      <time className="shrink-0 text-caption text-ink-muted" dateTime={a.created_at} title={new Date(a.created_at).toLocaleString()}>{timeAgo(a.created_at)}</time>
                    </motion.li>
                  )
                })}
              </ol>
            </section>
          ))}
          {groups.length === 0 && <Card><EmptyState title="Nothing in this category" body="Pick another filter to see more of the log." /></Card>}
        </div>
      )}
    </div>
  )
}
