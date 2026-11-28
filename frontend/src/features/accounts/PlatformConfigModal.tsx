import { Check, Copy, ExternalLink, KeyRound, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { Switch } from '../../components/ui/Controls'
import { Badge } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { Modal, ModalActions } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type ConfigField, type ConfigGroup } from '../../lib/api'
import { usePlatformConfigMutations } from '../../lib/queries'
import { PLATFORM_LABEL } from '../studio/badges'

const SOURCE: Record<ConfigField['source'], { label: string; tone: 'green' | 'gray' | 'amber' }> = {
  app: { label: 'Saved in BrandPilot', tone: 'green' },
  env: { label: 'From .env file', tone: 'gray' },
  unset: { label: 'Not set', tone: 'amber' },
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const toast = useToast()
  const [done, setDone] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500) } catch { toast.error('Clipboard is not available here') }
  }
  return (
    <div className="flex items-center gap-2 rounded-input border border-line bg-surface-sunken/50 py-1.5 pl-3 pr-1.5">
      <span className="shrink-0 text-caption font-medium text-ink-muted">{label}</span>
      <code className="min-w-0 flex-1 truncate font-mono text-[12px]" title={value}>{value}</code>
      <Button type="button" variant="ghost" className="h-7 px-2" icon={done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />} onClick={() => void copy()}>{done ? 'Copied' : 'Copy'}</Button>
    </div>
  )
}

/** Enter a developer app's credentials here instead of editing backend/.env. Secrets are write-only. */
export function PlatformConfigModal({ group, encryptionReady, onClose }: { group: ConfigGroup | null; encryptionReady: boolean; onClose: () => void }) {
  const m = usePlatformConfigMutations()
  const toast = useToast()
  const [vals, setVals] = useState<Record<string, string | boolean>>({})
  const [verify, setVerify] = useState<{ ok: boolean; message: string } | null>(null)
  if (!group) return <Modal open={false} onClose={onClose} title="Setup">{null}</Modal>

  const needsSecretKey = !encryptionReady && group.fields.some((f) => f.kind === 'secret')
  const val = (f: ConfigField) => (f.key in vals ? vals[f.key] : f.kind === 'bool' ? !!f.value : '')
  const dirty = group.fields.some((f) => (f.kind === 'bool' ? val(f) !== !!f.value : String(vals[f.key] ?? '').trim() !== ''))
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body: Record<string, string | boolean> = {}
    for (const f of group.fields) {
      const v = vals[f.key]
      if (f.kind === 'bool') { if (f.key in vals) body[f.key] = !!v } else if (typeof v === 'string' && v.trim()) body[f.key] = v.trim()
    }
    m.save.mutate({ group: group.id, values: body }, {
      onSuccess: () => { toast.success('Saved. Ready to connect.'); setVals({}); setVerify(null) },
      onError: fail,
    })
  }

  return (
    <Modal open onClose={onClose} size="lg" icon={KeyRound} title={`${group.label} setup`}
      description="Stored encrypted in BrandPilot and used instead of the .env file. Secrets are never shown again.">
      <form onSubmit={submit} className="space-y-5">
        {needsSecretKey && (
          <p role="alert" className="rounded-card border border-warning/40 bg-warning-soft p-3 text-small text-warning-ink">
            <strong>One thing still lives in .env.</strong> <code className="font-mono">TOKEN_ENCRYPTION_KEY</code> encrypts everything BrandPilot stores, so it has to be set before secrets can be saved. IDs and addresses can be saved now.
          </p>
        )}

        {group.steps.length > 0 && (
          <ol className="space-y-2 rounded-card bg-surface-sunken/60 p-4 text-small">
            {group.steps.map((s, i) => (
              <li key={s} className="flex gap-2.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand-ink">{i + 1}</span><span className="text-ink-muted">{s}</span></li>
            ))}
            {group.docs_url && (
              <li className="pl-7"><a href={group.docs_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">Open the developer portal <ExternalLink className="size-3.5" aria-hidden /></a></li>
            )}
          </ol>
        )}

        {group.redirect_uris.length > 0 && (
          <div className="space-y-1.5">
            <p className="eyebrow">Register this redirect address with the platform</p>
            {group.redirect_uris.map((r) => <CopyRow key={r.platform} label={PLATFORM_LABEL[r.platform]} value={r.uri} />)}
            <p className="text-caption text-ink-muted">It must match exactly. Change the public address under Connection settings if the platform needs HTTPS.</p>
          </div>
        )}

        <div className="space-y-4">
          {group.fields.map((f) => {
            const src = SOURCE[f.source]
            return (
              <div key={f.key} className="space-y-1.5">
                {f.kind === 'bool' ? (
                  <div className="flex items-start justify-between gap-4 rounded-card border border-line p-3">
                    <div><p className="text-small font-medium">{f.label}</p><p className="text-caption text-ink-muted">{f.help}</p></div>
                    <Switch checked={!!val(f)} onChange={() => setVals({ ...vals, [f.key]: !val(f) })} label={f.label} />
                  </div>
                ) : (
                  <>
                    <Input label={f.label} type={f.kind === 'secret' ? 'password' : 'text'} autoComplete="off" spellCheck={false}
                      value={String(vals[f.key] ?? '')} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
                      disabled={f.kind === 'secret' && !encryptionReady}
                      placeholder={f.kind === 'secret' ? (f.is_set ? 'Saved. Type a new value to replace it' : 'Paste the secret') : (typeof f.value === 'string' && f.value) || f.placeholder}
                      hint={f.help} />
                    <div className="flex items-center gap-2">
                      <Badge tone={src.tone}>{f.kind === 'secret' && f.is_set ? `${src.label}, hidden` : src.label}</Badge>
                      {f.source === 'app' && (
                        <button type="button" className="text-caption text-ink-muted underline-offset-2 hover:text-danger-ink hover:underline"
                          onClick={() => m.clear.mutate({ group: group.id, key: f.key }, { onSuccess: () => toast.success('Removed. The .env value applies again, if there is one.'), onError: fail })}>Forget this value</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>

        {group.id === 'meta' && (
          <div className="flex flex-wrap items-center gap-3 rounded-card border border-line p-3">
            <Button type="button" variant="secondary" loading={m.verifyMeta.isPending} disabled={dirty} icon={<ShieldCheck className="size-4" />}
              onClick={() => m.verifyMeta.mutate(undefined, { onSuccess: setVerify, onError: fail })}>Check with Meta</Button>
            <p className="min-w-0 flex-1 text-small" role="status">
              {dirty ? <span className="text-ink-muted">Save first, then check.</span>
                : verify ? <span className={verify.ok ? 'text-success-ink' : 'text-danger-ink'}>{verify.message}</span>
                : <span className="text-ink-muted">Asks Meta whether the App ID and secret belong together. Sends nothing else.</span>}
            </p>
          </div>
        )}

        <ModalActions>
          <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
          <Button type="submit" loading={m.save.isPending} disabled={!dirty}>Save</Button>
        </ModalActions>
      </form>
    </Modal>
  )
}
