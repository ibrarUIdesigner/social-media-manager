import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react'
import { Badge } from '../../components/ui/Feedback'
import type { Importance, Platform, VariantStatus } from '../../lib/api'

const STATUS: Record<VariantStatus, { label: string; tone: 'gray' | 'amber' | 'indigo' | 'green' | 'red' }> = {
  draft: { label: 'Draft', tone: 'gray' },
  needs_review: { label: 'Needs review', tone: 'amber' },
  approved: { label: 'Approved', tone: 'indigo' },
  scheduled: { label: 'Scheduled', tone: 'indigo' },
  publishing: { label: 'Publishing', tone: 'indigo' },
  published: { label: 'Published', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'gray' },
}

export const StatusBadge = ({ status }: { status: VariantStatus }) => <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>

export function ImportanceBadge({ importance }: { importance: Importance }) {
  if (importance === 'routine') return <Badge tone="green" icon={<CheckCircle2 className="size-3" aria-hidden />}>Routine</Badge>
  if (importance === 'important') return <Badge tone="indigo" icon={<AlertTriangle className="size-3" aria-hidden />}>Important: approval required</Badge>
  return <Badge tone="amber" icon={<ShieldAlert className="size-3" aria-hidden />}>Sensitive: manual review</Badge>
}

export const PLATFORM_LABEL: Record<Platform, string> = { linkedin: 'LinkedIn', x: 'X', facebook: 'Facebook', instagram: 'Instagram' }
export const PLATFORM_DOT: Record<Platform, string> = { linkedin: 'var(--platform-linkedin)', x: 'var(--platform-x)', facebook: 'var(--platform-facebook)', instagram: 'var(--platform-instagram)' }
export const ALL_PLATFORMS: Platform[] = ['linkedin', 'instagram', 'facebook', 'x']
