import { AlertTriangle, Check, CircleDashed, X } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import type { PlatformRule, Variant, VariantStatus } from '../../lib/api'
import { cn } from '../../lib/cn'

const STEPS = ['Draft', 'Review', 'Approved', 'Scheduled', 'Published'] as const
const STAGE: Record<VariantStatus, number> = { draft: 0, cancelled: 0, needs_review: 1, approved: 2, scheduled: 3, publishing: 3, failed: 3, published: 4 }

/** Where this version is on its way out. Read-only: the actions live in the decision panel. */
export function Stepper({ status }: { status: VariantStatus }) {
  const at = STAGE[status]
  const failed = status === 'failed'
  return (
    <ol className="flex items-center" aria-label="Progress">
      {STEPS.map((s, i) => {
        const done = i < at || (i === at && status === 'published')
        const current = i === at && !done
        return (
          <li key={s} aria-current={current ? 'step' : undefined} className={cn('flex items-center', i < STEPS.length - 1 && 'flex-1')}>
            <span className="flex items-center gap-1.5">
              <span className={cn('grid size-5 shrink-0 place-items-center rounded-full border text-[10px] font-semibold transition-colors',
                done ? 'border-success bg-success text-white' : current ? (failed ? 'border-danger bg-danger text-white' : 'border-brand bg-brand text-brand-on') : 'border-line text-ink-muted')}>
                {done ? <Check className="size-3" aria-hidden /> : failed && current ? <X className="size-3" aria-hidden /> : i + 1}
              </span>
              <span className={cn('hidden text-caption sm:inline', current ? 'font-semibold text-ink' : 'text-ink-muted')}>{current && failed ? 'Failed' : s}</span>
            </span>
            {i < STEPS.length - 1 && <span aria-hidden className={cn('mx-2 h-px flex-1', i < at ? 'bg-success/60' : 'bg-line')} />}
          </li>
        )
      })}
    </ol>
  )
}

type Level = 'ok' | 'warn' | 'fail'
interface Check { label: string; detail?: string; level: Level }

/** Rule-based pre-publish checks from this platform's own limits and this draft's own state. No AI, no scoring. */
export function checksFor(v: Variant, rule: PlatformRule, body: string, tags: string[], cta: string): Check[] {
  const longest = rule.thread ? Math.max(...body.split('\n---\n').map((p) => p.trim().length)) : body.length
  const unverified = v.claims.filter((c) => !c.verified).length
  const out: Check[] = [
    body.trim().length === 0
      ? { label: 'Has post text', level: 'fail' }
      : longest > rule.max_chars
        ? { label: 'Within the length limit', detail: `${longest.toLocaleString()} of ${rule.max_chars.toLocaleString()} characters`, level: 'fail' }
        : { label: 'Within the length limit', detail: `${longest.toLocaleString()} of ${rule.max_chars.toLocaleString()} characters`, level: 'ok' },
    tags.length > rule.max_hashtags
      ? { label: 'Hashtag count', detail: `${tags.length}, the maximum is ${rule.max_hashtags}`, level: 'fail' }
      : { label: 'Hashtag count', detail: `${tags.length} used, ${rule.label} works best with ${rule.ideal_hashtags}`, level: 'ok' },
    cta.trim() ? { label: 'Has a call to action', level: 'ok' } : { label: 'No call to action', detail: rule.cta_style, level: 'warn' },
    rule.media_required
      ? v.media.length > 0 ? { label: 'Media attached', level: 'ok' } : { label: 'Media required', detail: rule.media_format, level: 'fail' }
      : v.media.length > 0 ? { label: 'Media attached', level: 'ok' } : { label: 'No image attached', detail: 'Optional on this platform', level: 'warn' },
    unverified === 0
      ? { label: v.claims.length ? 'Claims backed by verified facts' : 'No unverified claims', level: 'ok' }
      : { label: `${unverified} unverified claim${unverified === 1 ? '' : 's'}`, detail: 'Approval needs you to accept the flag', level: 'warn' },
  ]
  if (v.problems.length) out.push({ label: 'Blocking problem', detail: v.problems[0], level: 'fail' })
  return out
}

const ICON = { ok: Check, warn: AlertTriangle, fail: X }
const TONE: Record<Level, string> = { ok: 'bg-success-soft text-success-ink', warn: 'bg-warning-soft text-warning-ink', fail: 'bg-danger-soft text-danger-ink' }

export function Checklist({ checks }: { checks: Check[] }) {
  const ready = checks.filter((c) => c.level === 'ok').length
  const blocked = checks.some((c) => c.level === 'fail')
  return (
    <Card className="p-4" aria-label="Pre-publish checklist">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="eyebrow">Before it goes out</h3>
        <span className={cn('rounded-full px-2 py-0.5 text-caption', blocked ? 'bg-danger-soft text-danger-ink' : 'bg-success-soft text-success-ink')}>
          {blocked ? 'Needs a fix' : `${ready} of ${checks.length} clear`}
        </span>
      </div>
      <ul className="space-y-2">
        {checks.map((c) => {
          const I = ICON[c.level]
          return (
            <li key={c.label} className="flex items-start gap-2.5">
              <span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full', TONE[c.level])}><I className="size-3" aria-label={c.level === 'ok' ? 'Pass' : c.level === 'warn' ? 'Warning' : 'Fail'} /></span>
              <span className="min-w-0 text-small">{c.label}{c.detail && <span className="block text-caption text-ink-muted">{c.detail}</span>}</span>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-3 text-caption text-ink-muted"><CircleDashed className="size-3.5" aria-hidden />Rule checks only. They do not predict performance.</p>
    </Card>
  )
}
