import { AlertTriangle, CheckCircle2, HelpCircle, Megaphone, Sparkles, ThumbsUp } from 'lucide-react'
import { Badge } from '../../components/ui/Feedback'
import type { InboxIntent, Lead, LeadStage } from '../../lib/api'

export const INTENT: Record<InboxIntent, { label: string; tone: 'gray' | 'amber' | 'green' | 'red' | 'indigo'; hint: string }> = {
  lead_signal: { label: 'Possible enquiry', tone: 'indigo', hint: 'Mentions pricing, hiring or availability' },
  question: { label: 'Question', tone: 'amber', hint: 'Asks something' },
  complaint: { label: 'Complaint', tone: 'red', hint: 'Sounds unhappy' },
  praise: { label: 'Praise', tone: 'green', hint: 'Positive feedback' },
  spam: { label: 'Spam', tone: 'gray', hint: 'Looks like spam or promotion' },
  other: { label: 'Other', tone: 'gray', hint: 'No clear signal' },
}
const ICON: Record<InboxIntent, typeof Sparkles> = {
  lead_signal: Megaphone, question: HelpCircle, complaint: AlertTriangle, praise: ThumbsUp, spam: AlertTriangle, other: CheckCircle2,
}

export function IntentBadge({ intent }: { intent: InboxIntent }) {
  const Icon = ICON[intent]
  const m = INTENT[intent]
  return <Badge tone={m.tone} icon={<Icon className="size-3" aria-hidden />}>{m.label}</Badge>
}

export const STAGES: { id: LeadStage; label: string; hint: string }[] = [
  { id: 'new', label: 'New', hint: 'Just came in' },
  { id: 'contacted', label: 'Contacted', hint: 'You have replied or reached out' },
  { id: 'qualified', label: 'Qualified', hint: 'A real fit with budget or need' },
  { id: 'proposal', label: 'Proposal', hint: 'Quote or proposal sent' },
  { id: 'won', label: 'Won', hint: 'Became a client' },
  { id: 'lost', label: 'Lost', hint: 'Did not go ahead' },
]
export const NEXT_STAGE: Partial<Record<LeadStage, LeadStage>> = { new: 'contacted', contacted: 'qualified', qualified: 'proposal', proposal: 'won' }

export const CHANNEL_LABEL: Record<string, string> = {
  post: 'A post', dm: 'Direct message', mention: 'A mention', referral: 'Referral', search: 'Search', other: 'Other',
}

export function SourceBadge({ lead }: { lead: Pick<Lead, 'attribution_kind' | 'attribution_channel'> }) {
  if (lead.attribution_kind === 'unknown') return <Badge tone="gray">Source unknown</Badge>
  const ch = CHANNEL_LABEL[lead.attribution_channel] ?? 'Other'
  return lead.attribution_kind === 'recorded'
    ? <Badge tone="green">First seen: {ch.toLowerCase()}</Badge>
    : <Badge tone="amber">Reported: {ch.toLowerCase()}</Badge>
}

export function fmtMoney(v: number | null, currency: string): string {
  if (v === null) return 'Not entered'
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(v)
  } catch {
    return `${v.toLocaleString()} ${currency}`
  }
}

export const fmtDay = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')
