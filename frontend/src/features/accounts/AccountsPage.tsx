import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, CircleSlash, FileText, RefreshCw, ShieldAlert, Trash2, Unplug } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { ConfirmDialog, Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type AccountStatus, type Platform, type PlatformInfo, type SocialAccount } from '../../lib/api'
import { timeAgo } from '../../lib/cn'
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

  return (
    <>
      <PageHeader title="Accounts" subtitle="Connect the platforms for this workspace. Each workspace has its own accounts." />

      {!platforms.data.encryption_ready && (
        <div role="alert" className="mb-4 rounded-card border border-warning/40 bg-warning/10 p-3">
          <strong>Token encryption is not set up.</strong> Connecting is disabled until <code className="font-mono">TOKEN_ENCRYPTION_KEY</code> is set in <code className="font-mono">backend/.env</code> (see README). Tokens are never stored unencrypted.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {platforms.data.platforms.map((p) => {
          const list = accounts.data.filter((a) => a.platform === p.platform)
          const canConnect = p.configured && platforms.data.encryption_ready
          return (
            <Card key={p.platform} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base">{p.label}</h2>
                  <p className="mt-1 text-xs text-muted">{GUIDE[p.platform]}</p>
                </div>
                {!p.configured && <Badge tone="amber">Needs app credentials</Badge>}
              </div>

              <ul className="mt-4 space-y-2">
                <AnimatePresence initial={false}>
                  {list.map((a) => {
                    const s = STATUS[a.status]
                    const busy = busyId === a.id
                    return (
                      <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -16 }}
                        className="rounded-card border border-border bg-bg p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{a.handle || a.display_name}</p>
                            <p className="text-xs text-muted">
                              {a.last_checked_at ? `Checked ${timeAgo(a.last_checked_at)}` : 'Never checked'}
                              {a.capabilities.can_publish === false && a.mode === 'api' ? ' · cannot publish (missing permission)' : ''}
                            </p>
                          </div>
                          <Badge tone={s.tone} icon={<s.icon className="size-3" aria-hidden />}>{s.label}</Badge>
                        </div>
                        {a.status_detail && <p className="mt-2 text-xs text-muted">{a.status_detail}</p>}
                        <div className="mt-3 flex flex-wrap gap-2">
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
                  <li className="flex items-center gap-2 rounded-card border border-dashed border-border p-3 text-muted">
                    <CircleSlash className="size-4" aria-hidden /> No {p.label} account yet.
                  </li>
                )}
              </ul>

              {!p.configured && (
                <p className="mt-3 text-xs text-muted">
                  To enable live connection set <code className="font-mono">{p.env_vars.join(', ')}</code> in <code className="font-mono">backend/.env</code> and restart the backend.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button loading={busyId === p.platform} disabled={!canConnect} onClick={() => connect(p.platform)}>
                  {list.some((a) => a.mode === 'api') ? 'Connect another' : `Connect ${p.label}`}
                </Button>
                <Button variant="secondary" onClick={() => setFallbackFor(p)}>Use fallback mode</Button>
              </div>
            </Card>
          )
        })}
      </div>

      <Modal open={!!fallbackFor} onClose={() => setFallbackFor(null)} title={`Fallback mode: ${fallbackFor?.label ?? ''}`}>
        <form onSubmit={addFallback} className="space-y-4">
          <p className="text-muted">Without API access you can still draft and export posts for manual publishing. Nothing is posted automatically, and no credentials are needed.</p>
          <Input label="Account handle" required value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@yourhandle" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFallbackFor(null)}>Cancel</Button>
            <Button type="submit" loading={m.fallback.isPending} disabled={!handle.trim()}>Add fallback account</Button>
          </div>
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
    </>
  )
}
