import { motion } from 'framer-motion'
import { Card, PageHeader } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { timeAgo } from '../../lib/cn'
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
  'brand_profile.update': 'Brand profile updated',
  'fact.create': 'Verified fact added',
  'fact.update': 'Verified fact changed',
  'fact.delete': 'Verified fact deleted',
}

export function ActivityPage() {
  const q = useAudit()
  return (
    <>
      <PageHeader title="Activity log" subtitle="Changes to this workspace: profile, facts and settings." />
      {q.isError ? <ErrorState message="Could not load activity" onRetry={() => void q.refetch()} /> : !q.data ? <Skeleton className="h-48" /> : (
        <Card>
          {q.data.length === 0 ? <EmptyState title="No activity yet" body="Edits to your profile and facts will be recorded here." /> : (
            <ol className="divide-y divide-border">
              {q.data.map((a, i) => (
                <motion.li key={a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 10) * 0.025 }}
                  className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-medium">{LABELS[a.action] ?? a.action}</p>
                    <p className="font-mono text-xs text-muted">{a.entity_type} · {a.entity_id.slice(0, 8)}</p>
                  </div>
                  <time className="text-xs text-muted" dateTime={a.created_at} title={new Date(a.created_at).toLocaleString()}>{timeAgo(a.created_at)}</time>
                </motion.li>
              ))}
            </ol>
          )}
        </Card>
      )}
    </>
  )
}
