import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, Check, CheckCircle2, CircleSlash, FileText, KeyRound, RefreshCw, Settings2, ShieldAlert, Trash2, Unplug } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { ConfirmDialog, Modal, ModalActions } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type AccountStatus, type Platform, type PlatformInfo, type SocialAccount } from '../../lib/api'
import { timeAgo } from '../../lib/cn'
import { PLATFORM_DOT } from '../studio/badges'
import { useAccountMutations, useAccounts, usePlatformConfig, usePlatforms } from '../../lib/queries'
import { PlatformConfigModal } from './PlatformConfigModal'

const STATUS: Record<AccountStatus, { label: string; tone: 'green' | 'red' | 'amber' | 'gray'; icon: typeof CheckCircle2 }> = {
  connected: { label: 'Connected', tone: 'green', icon: CheckCircle2 },
  expired: { label: 'Needs reconnect', tone: 'red', icon: ShieldAlert },
  error: { label: 'Check failed', tone: 'amber', icon: AlertTriangle },
  disconnected: { label: 'Disconnected', tone: 'gray', icon: Unplug },
  fallback: { label: 'Fallback mode', tone: 'gray', icon: FileText },
}

const GUIDE: Record<Platform, string> = {
  linkedin: 'Posting needs the "Share on LinkedIn" product approved on your LinkedIn app. Analytics access may need separate approval.',
  x: 'Posting reliably needs a paid X API tier. On the free tier, use fallback mode or expect strict limits.',
  facebook: 'Posts go to Pages only, never personal profiles. Meta app review is required for live use beyond developers/testers.',
  instagram: 'Needs an Instagram Business or Creator account linked to a Facebook Page. Every post needs an image or video.',
}

export function AccountsPage() {
  const platforms = usePlatforms()
  const accounts = useAccounts()
  const config = usePlatformConfig()
  const [setup, setSetup] = useState<string | null>(null)
  const m = useAccountMutations()
  const toast = useToast()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [fallbackFor, setFallbackFor] = useState<PlatformInfo | null>(null)
  const [handle, setHandle] = useState('')
  const [toDisconnect, setToDisconnect] = useState<SocialAccount | null>(null)
  const [toRemove, setToRemove] = useState<SocialAccount | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  // Result of the OAuth round trip arrives as query params; show it once, then clean the URL.
  useEffect(() => {
    const err = params.get('error'), n = params.get('connected')
    if (!err && !n) return
    if (err) toast.error(err)
    else toast.success(`Connected ${n} ${n === '1' ? 'account' : 'accounts'}`)
    nav('/accounts', { replace: true })
  }, [params, nav, toast])

  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')

  const connect = (p: Platform) => {
    setBusyId(p)
    m.connect.mutate(p, {
      onSuccess: (r) => { window.location.assign(r.auth_url) },
      onError: (e) => { setBusyId(null); fail(e) },
    })
  }

  const addFallback = (e: FormEvent) => {
    e.preventDefault()
    if (!fallbackFor) return
    m.fallback.mutate({ platform: fallbackFor.platform, handle: handle.trim() }, {
      onSuccess: () => { toast.success('Fallback account added'); setFallbackFor(null); setHandle('') },
      onError: fail,
    })
  }

  if (platforms.isError || accounts.isError) {
    return <ErrorState message="Could not load accounts" onRetry={() => { void platforms.refetch(); void accounts.refetch() }} />
  }
  if (!platforms.data || !accounts.data) {
    return <div className="space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
  }

  const all = accounts.data
  const cfg = config.data
  const groupOf = (p: Platform) => cfg?.groups.find((g) => g.platforms.includes(p)) ?? null
  const general = cfg?.groups.find((g) => g.id === 'general') ?? null
  const stats = [
    { label: 'Connected', value: all.filter((a) => a.status === 'connected').length, tone: 'text-success-ink' },
    { label: 'Need attention', value: all.filter((a) => a.status === 'expired' || a.status === 'error').length, tone: 'text-danger-ink' },
    { label: 'Fallback (manual)', value: all.filter((a) => a.status === 'fallback').length, tone: 'text-ink' },
  ]
  const ready = (p: Platform) => all.some((a) => a.platform === p && a.status === 'connected' && a.capabilities.can_publish !== false)
  const readyCount = platforms.data.platforms.filter((p) => ready(p.platform)).length

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Channels</p>
          <h1 className="mt-1.5 text-display-md">Where your brand publishes</h1>
          <p className="mt-1.5 max-w-xl text-ink-muted">Set up each platform's app once, then connect the accounts for this workspace. App credentials are entered here and stored encrypted, so you do not need to edit the .env file. Tokens never leave the backend.</p>
        </div>
        <dl className="flex divide-x divide-line overflow-hidden rounded-card border border-line bg-surface shadow-xs">
          {stats.map((s) => (
            <div key={s.label} className="px-5 py-2.5">
              <dt className="eyebrow">{s.label}</dt>
              <dd className={`tabular mt-0.5 font-display text-metric-sm ${s.tone}`}>{s.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-5 py-3 shadow-xs" role="status">
        <div className="flex gap-1" aria-hidden>
          {platforms.data.platforms.map((p) => <span key={p.platform} className="h-2 w-10 rounded-full" style={{ background: ready(p.platform) ? PLATFORM_DOT[p.platform] : 'var(--line)' }} />)}
        </div>
        <p className="text-small"><span className="font-semibold">{readyCount} of {platforms.data.platforms.length}</span> platforms ready to publish
          <span className="text-ink-muted"> · ready means the app is set up and an account is connected</span></p>
      </div>

      {!platforms.data.encryption_ready && (
        <div role="alert" className="rounded-card border border-warning/40 bg-warning-soft p-3.5 text-warning-ink">
          <strong>Token encryption is not set up.</strong> Connecting is disabled until <code className="font-mono">TOKEN_ENCRYPTION_KEY</code> is set in <code className="font-mono">backend/.env</code> (see README). It is the one value that has to stay there: it encrypts the credentials you enter here and every connected token. Nothing is stored unencrypted.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {platforms.data.platforms.map((p) => {
          const list = accounts.data.filter((a) => a.platform === p.platform)
          const canConnect = p.configured && platforms.data.encryption_ready
          const color = PLATFORM_DOT[p.platform]
          const g = groupOf(p.platform)
          const shared = !!g && g.platforms.length > 1
          const steps = [
            { label: 'App set up', done: p.configured },
            { label: 'Account connected', done: list.some((a) => a.mode === 'api' && a.status === 'connected') },
            { label: 'Ready to publish', done: ready(p.platform) },
          ]
          const current = steps.findIndex((x) => !x.done)
          return (
            <Card key={p.platform} className="flex flex-col overflow-hidden">
              <div className="relative h-20 overflow-hidden" style={{ background: `linear-gradient(120deg, color-mix(in srgb, ${color} 22%, transparent), color-mix(in srgb, ${color} 4%, transparent))` }}>
                <span aria-hidden className="absolute -right-3 -top-6 select-none font-display text-[120px] leading-none opacity-[0.10]" style={{ color }}>{p.label[0]}</span>
                <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
              </div>
              <div className="-mt-9 flex flex-1 flex-col gap-4 px-5 pb-5">
                <div className="flex items-end justify-between gap-3">
                  <div className="flex items-end gap-3">
                    <span className="grid size-14 place-items-center rounded-2xl border-4 border-surface font-display text-2xl text-white shadow-sm" style={{ background: color }} aria-hidden>{p.label[0]}</span>
                    <div className="pb-0.5">
                      <h2 className="text-h2">{p.label}</h2>
                      <p className="text-caption text-ink-muted">{list.length} {list.length === 1 ? 'account' : 'accounts'}{shared && ' · shares a Meta app'}</p>
                    </div>
                  </div>
                  <Button variant={p.configured ? 'secondary' : 'primary'} className="h-8 shrink-0" icon={<KeyRound className="size-3.5" />} disabled={!g} onClick={() => g && setSetup(g.id)}>
                    {p.configured ? 'App settings' : 'Set up app'}
                  </Button>
                </div>

                <ol className="flex items-center gap-2" aria-label={`${p.label} setup progress`}>
                  {steps.map((st, i) => (
                    <li key={st.label} aria-current={i === current ? 'step' : undefined} className="flex flex-1 items-center gap-2 last:flex-none">
                      <span className={`grid size-5 shrink-0 place-items-center rounded-full border text-[10px] font-semibold ${st.done ? 'border-success bg-success text-white' : i === current ? 'border-brand bg-brand text-brand-on' : 'border-line text-ink-muted'}`}>
                        {st.done ? <Check className="size-3" aria-hidden /> : i + 1}
                      </span>
                      <span className={`text-caption ${i === current ? 'font-semibold' : 'text-ink-muted'}`}>{st.label}</span>
                      {i < steps.length - 1 && <span aria-hidden className={`h-px flex-1 ${st.done ? 'bg-success/50' : 'bg-line'}`} />}
                    </li>
                  ))}
                </ol>

                <ul className="space-y-2">
                  <AnimatePresence initial={false}>
                    {list.map((a) => {
                      const s = STATUS[a.status]
                      const busy = busyId === a.id
                      return (
                        <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -16 }}
                          className="rounded-lg border border-line bg-surface-sunken/50 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-semibold">{a.handle || a.display_name}</p>
                              <p className="text-caption text-ink-muted">
                                {a.last_checked_at ? `Checked ${timeAgo(a.last_checked_at)}` : 'Never checked'}
                                {a.capabilities.can_publish === false && a.mode === 'api' ? ' · cannot publish (missing permission)' : ''}
                              </p>
                            </div>
                            <Badge tone={s.tone} icon={<s.icon className="size-3" aria-hidden />}>{s.label}</Badge>
                          </div>
                          {a.status_detail && <p className="mt-2 text-caption text-ink-muted">{a.status_detail}</p>}
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {a.mode === 'api' && a.status !== 'disconnected' && (
                              <Button variant="secondary" className="h-8" loading={busy} icon={<RefreshCw className="size-3.5" />}
                                onClick={() => { setBusyId(a.id); m.check.mutate(a.id, { onError: fail, onSettled: () => setBusyId(null) }) }}>
                                Check health
                              </Button>
                            )}
                            {(a.status === 'expired' || a.status === 'disconnected') && canConnect && (
                              <Button className="h-8" onClick={() => connect(a.platform)}>Reconnect</Button>
                            )}
                            {a.mode === 'api' && a.status !== 'disconnected' && (
                              <Button variant="ghost" className="h-8" icon={<Unplug className="size-3.5" />} onClick={() => setToDisconnect(a)}>Disconnect</Button>
                            )}
                            {(a.status === 'disconnected' || a.status === 'fallback') && (
                              <Button variant="ghost" className="h-8 hover:text-danger" icon={<Trash2 className="size-3.5" />} onClick={() => setToRemove(a)}>Remove</Button>
                            )}
                          </div>
                        </motion.li>
                      )
                    })}
                  </AnimatePresence>
                  {list.length === 0 && (
                    <li className="flex items-center gap-2 rounded-lg border border-dashed border-line-strong/50 p-3 text-small text-ink-muted">
                      <CircleSlash className="size-4 shrink-0" aria-hidden />
                      {p.configured ? `No ${p.label} account yet. Connect one below.` : `Set up the ${p.label} app first, then connect an account.`}
                    </li>
                  )}
                </ul>

                <p className="text-caption text-ink-muted">{GUIDE[p.platform]}</p>

                <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-4">
                  <Button className="flex-1" loading={busyId === p.platform} disabled={!canConnect} onClick={() => connect(p.platform)}>
                    {list.some((a) => a.mode === 'api') ? 'Connect another' : `Connect ${p.label}`}
                  </Button>
                  <Button variant="secondary" onClick={() => setFallbackFor(p)}>Use fallback mode</Button>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {general && (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-sunken text-ink-muted"><Settings2 className="size-5" aria-hidden /></span>
            <div>
              <h2 className="text-h2">Connection settings</h2>
              <p className="mt-0.5 max-w-xl text-small text-ink-muted">The public addresses platforms use to reach this app: the OAuth callback address and, for Instagram, where it downloads your images.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {general.fields.map((f) => <Badge key={f.key} tone={f.is_set ? 'green' : 'gray'}>{f.label.replace('Public address for ', '')}: {f.is_set ? 'set' : 'not set'}</Badge>)}
              </div>
            </div>
          </div>
          <Button variant="secondary" icon={<KeyRound className="size-4" />} onClick={() => setSetup('general')}>Edit settings</Button>
        </Card>
      )}

      <PlatformConfigModal key={setup ?? 'none'} group={cfg?.groups.find((g) => g.id === setup) ?? null} encryptionReady={platforms.data.encryption_ready} onClose={() => setSetup(null)} />

      <Modal open={!!fallbackFor} onClose={() => setFallbackFor(null)} title={`Fallback mode: ${fallbackFor?.label ?? ''}`} icon={FileText}
        description="Draft and export posts for manual publishing.">
        <form onSubmit={addFallback} className="space-y-4">
          <p className="rounded-lg bg-surface-sunken px-3.5 py-3 text-small text-ink-muted">Nothing is posted automatically and no credentials are needed. You copy each approved post and publish it yourself.</p>
          <Input label="Account handle" required value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@yourhandle" />
          <ModalActions>
            <Button type="button" variant="secondary" onClick={() => setFallbackFor(null)}>Cancel</Button>
            <Button type="submit" loading={m.fallback.isPending} disabled={!handle.trim()}>Add fallback account</Button>
          </ModalActions>
        </form>
      </Modal>

      <ConfirmDialog open={!!toDisconnect} onClose={() => setToDisconnect(null)} title="Disconnect this account?"
        body="Stored credentials are deleted immediately, so nothing can publish to it. Scheduled posts for it will be held. You can reconnect later."
        confirmLabel="Disconnect"
        onConfirm={() => { if (toDisconnect) m.disconnect.mutate(toDisconnect.id, { onSuccess: () => toast.success('Account disconnected'), onError: fail }) }} />
      <ConfirmDialog open={!!toRemove} onClose={() => setToRemove(null)} title="Remove this account?"
        body="The account entry is removed from this workspace. Publishing history is kept."
        confirmLabel="Remove"
        onConfirm={() => { if (toRemove) m.remove.mutate(toRemove.id, { onSuccess: () => toast.success('Account removed'), onError: fail }) }} />
    </div>
  )
}
