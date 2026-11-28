import { Mail, Send } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select, Switch } from '../../components/ui/Controls'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { useToast } from '../../components/ui/Toast'
import { ApiError } from '../../lib/api'
import { useReportActions, useReportPreview, useReportSettings } from '../../lib/queries'
import { ago } from '../analytics/format'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong')

export function ReportsTab() {
  const s = useReportSettings()
  const preview = useReportPreview(true)
  const act = useReportActions()
  const toast = useToast()
  if (s.isError) return <Card><ErrorState message="Could not load report settings" onRetry={() => void s.refetch()} /></Card>
  if (!s.data) return <Skeleton className="h-64" />
  const d = s.data
  const fail = (e: unknown) => toast.error(errText(e))

  return (
    <div className="space-y-5">
      <Card className="space-y-4 p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-brand-soft text-brand-ink"><Mail className="size-4" aria-hidden /></span>
          <div className="flex-1">
            <h2 className="text-base font-semibold">Weekly report by email</h2>
            <p className="text-small text-ink-muted">Sent only to your own address, <span className="font-medium text-ink">{d.recipient}</span>, never to anyone else.</p>
          </div>
          <Switch checked={d.enabled} label="Send the weekly report by email" onChange={() => act.save.mutate({ enabled: !d.enabled }, { onError: fail })} />
        </div>
        {!d.smtp_configured && (
          <p role="status" className="rounded-input bg-warning-soft px-3 py-2 text-small text-warning-ink">Email is not set up on the server, so nothing can be sent. Add <code>SMTP_HOST</code> and <code>SMTP_FROM</code> (plus <code>SMTP_USER</code> and <code>SMTP_PASSWORD</code> if your provider needs them) to <code>backend/.env</code> and restart. The preview below works either way.</p>
        )}
        <div className="flex flex-wrap items-end gap-4">
          <Select label="Send on" value={String(d.weekday)} className="w-40" onChange={(e) => act.save.mutate({ weekday: Number(e.target.value) }, { onError: fail })}>
            {DAYS.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </Select>
          <p className="pb-2 text-small text-ink-muted">at {String(d.send_hour).padStart(2, '0')}:00 in your workspace time zone</p>
          <label className="flex items-center gap-2 pb-2 text-small">
            <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={d.include_strategy} onChange={(e) => act.save.mutate({ include_strategy: e.target.checked }, { onError: fail })} />
            Include the latest AI analysis
          </label>
          <Button className="ml-auto" variant="secondary" icon={<Send className="size-4" />} loading={act.sendNow.isPending} disabled={!d.smtp_configured}
            onClick={() => act.sendNow.mutate(undefined, { onSuccess: (r) => toast.success(`Sent to ${r.sent_to}`), onError: fail })}>Send now</Button>
        </div>
        <p className="text-caption text-ink-muted">
          {d.last_sent_at ? `Last sent ${ago(d.last_sent_at)}.` : 'Not sent yet.'}
          {d.last_error && <Badge tone="red">{d.last_error}</Badge>}
        </p>
      </Card>

      <section aria-label="Report preview">
        <h2 className="mb-2 text-base">Preview</h2>
        {!preview.data ? <Skeleton className="h-48" /> : (
          <Card className="space-y-4 p-5">
            <p className="font-medium">{preview.data.subject}</p>
            {preview.data.sections.map((sec) => (
              <div key={sec.title}>
                <h3 className="text-small font-semibold">{sec.title}</h3>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-small">{sec.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                {sec.note && <p className="mt-1 text-caption text-ink-muted">{sec.note}</p>}
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  )
}
