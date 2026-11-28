import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, CircleSlash, FileText, RefreshCw, ShieldAlert, Trash2, Unplug } from 'lucide-react'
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
import { useAccountMutations, useAccounts, usePlatforms } from '../../lib/queries'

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
  const stats = [
    { label: 'Connected', value: all.filter((a) => a.status === 'connected').length, tone: 'text-success-ink' },
    { label: 'Need attention', value: all.filter((a) => a.status === 'expired' || a.status === 'error').length, tone: 'text-danger-ink' },
    { label: 'Fallback (manual)', value: all.filter((a) => a.status === 'fallback').length, tone: 'text-ink' },
  ]

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Channels</p>
          <h1 className="mt-1.5 text-display-md">Where your brand publishes</h1>
          <p className="mt-1.5 max-w-xl text-ink-muted">Connect the platforms for this workspace. Each workspace keeps its own accounts, and tokens never leave the backend.</p>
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

      {!platforms.data.encryption_ready && (
        <div role="alert" className="rounded-card border border-warning/40 bg-warning-soft p-3.5 text-warning-ink">
          <strong>Token encryption is not set up.</strong> Connecting is disabled until <code className="font-mono">TOKEN_ENCRYPTION_KEY</code> is set in <code className="font-mono">backend/.env</code> (see README). Tokens are never stored unencrypted.
        </div>
      )}

      <div className="space-y-4">
        {platforms.data.platforms.map((p) => {
          const list = accounts.data.filter((a) => a.platform === p.platform)
          const canConnect = p.configured && platforms.data.encryption_ready
          const color = PLATFORM_DOT[p.platform]
          return (
            <Card key={p.platform} className="relative overflow-hidden">
              <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: color }} />
              <div className="grid gap-5 p-5 pl-6 lg:grid-cols-[230px_minmax(0,1fr)_auto]">
                <div>
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-xl font-display text-xl text-white shadow-sm" style={{ background: color }} aria-hidden>{p.label[0]}</span>
                    <div>
                      <h2 className="text-h2">{p.label}</h2>
                      {!p.configured
                        ? <Badge tone="amber">Needs app credentials</Badge>
                        : <span className="text-caption text-ink-muted">{list.length} {list.length === 1 ? 'account' : 'accounts'}</span>}
                    </div>
                  </div>
                  <p className="mt-3 text-caption text-ink-muted">{GUIDE[p.platform]}</p>
                </div>

                <div className="min-w-0 space-y-2">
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
                      <li className="flex items-center gap-2 rounded-lg border border-dashed border-line-strong/50 p-3 text-ink-muted">
                        <CircleSlash className="size-4" aria-hidden /> No {p.label} account yet.
                      </li>
                    )}
                  </ul>
                  {!p.configured && (
                    <p className="text-caption text-ink-muted">
                      To enable live connection set <code className="font-mono">{p.env_vars.join(', ')}</code> in <code className="font-mono">backend/.env</code> and restart the backend.
                    </p>
                  )}
                </div>

                <div className="flex flex-row flex-wrap gap-2 lg:w-44 lg:flex-col">
                  <Button className="lg:w-full" loading={busyId === p.platform} disabled={!canConnect} onClick={() => connect(p.platform)}>
                    {list.some((a) => a.mode === 'api') ? 'Connect another' : `Connect ${p.label}`}
                  </Button>
                  <Button variant="secondary" className="lg:w-full" onClick={() => setFallbackFor(p)}>Use fallback mode</Button>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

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
