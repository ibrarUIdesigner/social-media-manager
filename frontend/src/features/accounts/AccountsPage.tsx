import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, KeyRound, RefreshCw, Settings2, ShieldAlert, Trash2, Unplug } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { ConfirmDialog, Modal, ModalActions } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type AccountStatus, type Platform, type PlatformInfo, type SocialAccount } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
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
  const [open, setOpen] = useState<Record<string, boolean>>({})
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
  const ready = (p: Platform) => all.some((a) => a.platform === p && a.status === 'connected' && a.capabilities.can_publish !== false)
  const readyCount = platforms.data.platforms.filter((p) => ready(p.platform)).length
  const needs = all.filter((a) => a.status === 'expired' || a.status === 'error').length
  const isOpen = (p: Platform, auto: boolean) => (p in open ? open[p] : auto)

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <header>
        <p className="eyebrow">Channels</p>
        <h1 className="mt-1.5 text-display-md">Accounts</h1>
        <p className="mt-2 text-ink-muted">
          {readyCount === platforms.data.platforms.length ? 'Every platform is ready.' : `${readyCount} of ${platforms.data.platforms.length} platforms ready to publish.`}
          {needs > 0 && <span className="text-danger-ink"> {needs} {needs === 1 ? 'account needs' : 'accounts need'} attention.</span>}
          {' '}Add each platform's app credentials here, then connect your account. No .env editing.
        </p>
      </header>

      {!platforms.data.encryption_ready && (
        <div role="alert" className="rounded-card border border-warning/40 bg-warning-soft p-3.5 text-small text-warning-ink">
          <strong>Token encryption is not set up.</strong> Set <code className="font-mono">TOKEN_ENCRYPTION_KEY</code> in <code className="font-mono">backend/.env</code> (see README) before saving secrets or connecting. It is the one value that stays there: it encrypts everything you enter here.
        </div>
      )}

      <section aria-label="Platforms" className="overflow-hidden rounded-card border border-line bg-surface shadow-xs">
        <ul className="divide-y divide-line">
          {platforms.data.platforms.map((p) => {
            const list = accounts.data.filter((a) => a.platform === p.platform)
            const live = list.filter((a) => a.mode === 'api')
            const canConnect = p.configured && platforms.data.encryption_ready
            const color = PLATFORM_DOT[p.platform]
            const g = groupOf(p.platform)
            const broken = list.find((a) => a.status === 'expired' || a.status === 'error')
            const connected = live.find((a) => a.status === 'connected')
            const open1 = isOpen(p.platform, !!broken)
            const state = broken ? 'attention' : connected ? 'ready' : p.configured ? 'connect' : 'setup'
            const line =
              state === 'attention' ? (broken?.status_detail || `${broken?.handle || broken?.display_name} needs to be reconnected`)
              : state === 'ready' ? `${connected?.handle || connected?.display_name}${live.length > 1 ? ` and ${live.length - 1} more` : ''} · checked ${connected?.last_checked_at ? timeAgo(connected.last_checked_at) : 'never'}`
              : state === 'connect' ? 'App is set up. Connect an account to start publishing.'
              : list.some((a) => a.status === 'fallback') ? 'Manual posting only. Add the app credentials to publish automatically.'
              : 'App credentials needed before you can connect.'
            const primary =
              state === 'attention' ? { label: 'Reconnect', run: () => connect(p.platform), disabled: !canConnect }
              : state === 'connect' ? { label: 'Connect', run: () => connect(p.platform), disabled: !canConnect }
              : state === 'setup' ? { label: 'Set up app', run: () => g && setSetup(g.id), disabled: !g }
              : null
            return (
              <li key={p.platform} className="relative">
                {state === 'attention' && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-danger" />}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg font-display text-lg text-white" style={{ background: color }} aria-hidden>{p.label[0]}</span>
                  <button type="button" aria-expanded={open1} onClick={() => setOpen({ ...open, [p.platform]: !open1 })}
                    className="group flex min-w-0 flex-1 basis-56 items-center gap-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="font-display text-[18px] font-medium tracking-tight">{p.label}</span>
                        <span className={cn('size-2 rounded-full', state === 'ready' ? 'bg-success' : state === 'attention' ? 'bg-danger' : 'bg-line-strong')} aria-hidden />
                        <span className="text-caption text-ink-muted">{state === 'ready' ? 'Ready' : state === 'attention' ? 'Needs attention' : state === 'connect' ? 'Not connected' : 'Not set up'}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-small text-ink-muted">{line}</span>
                    </span>
                    <ChevronDown className={cn('size-4 shrink-0 text-ink-muted transition-transform group-hover:text-ink', open1 && 'rotate-180')} aria-hidden />
                  </button>
                  {primary && <Button className="shrink-0" loading={busyId === p.platform} disabled={primary.disabled} onClick={primary.run}>{primary.label}</Button>}
                </div>

                <AnimatePresence initial={false}>
                  {open1 && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
                      <div className="space-y-4 border-t border-line bg-surface-sunken/40 px-5 py-4 sm:pl-[4.25rem]">
                        {list.length > 0 && (
                          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
                            {list.map((a) => {
                              const s = STATUS[a.status]
                              const busy = busyId === a.id
                              return (
                                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5">
                                  <div className="min-w-0 flex-1 basis-40">
                                    <p className="truncate text-small font-medium">{a.handle || a.display_name}</p>
                                    {(a.status_detail || (a.capabilities.can_publish === false && a.mode === 'api')) && (
                                      <p className="text-caption text-ink-muted">{a.status_detail || 'Cannot publish: a permission is missing'}</p>
                                    )}
                                  </div>
                                  <Badge tone={s.tone} icon={<s.icon className="size-3" aria-hidden />}>{s.label}</Badge>
                                  <span className="flex items-center gap-0.5">
                                    {a.mode === 'api' && a.status !== 'disconnected' && (
                                      <Button variant="ghost" className="h-8 px-2.5" loading={busy} icon={<RefreshCw className="size-3.5" />}
                                        onClick={() => { setBusyId(a.id); m.check.mutate(a.id, { onError: fail, onSettled: () => setBusyId(null) }) }}>Check</Button>
                                    )}
                                    {(a.status === 'expired' || a.status === 'disconnected') && canConnect && (
                                      <Button variant="ghost" className="h-8 px-2.5" onClick={() => connect(a.platform)}>Reconnect</Button>
                                    )}
                                    {a.mode === 'api' && a.status !== 'disconnected' && (
                                      <Button variant="ghost" className="h-8 px-2.5" icon={<Unplug className="size-3.5" />} onClick={() => setToDisconnect(a)}>Disconnect</Button>
                                    )}
                                    {(a.status === 'disconnected' || a.status === 'fallback') && (
                                      <Button variant="ghost" className="h-8 px-2.5 hover:text-danger" icon={<Trash2 className="size-3.5" />} onClick={() => setToRemove(a)}>Remove</Button>
                                    )}
                                  </span>
                                </li>
                              )
                            })}
                          </ul>
                        )}
                        <p className="text-small text-ink-muted">{GUIDE[p.platform]}</p>
                        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                          {state === 'ready' && <Button variant="secondary" className="h-8" loading={busyId === p.platform} disabled={!canConnect} onClick={() => connect(p.platform)}>Add another account</Button>}
                          {g && <Button variant="ghost" className="h-8" icon={<KeyRound className="size-3.5" />} onClick={() => setSetup(g.id)}>App credentials{g.platforms.length > 1 ? ' (shared Meta app)' : ''}</Button>}
                          <Button variant="ghost" className="h-8" icon={<FileText className="size-3.5" />} onClick={() => setFallbackFor(p)}>Manual posting mode</Button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            )
          })}

          {general && (
            <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-sunken text-ink-muted" aria-hidden><Settings2 className="size-5" /></span>
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-display text-[18px] font-medium tracking-tight">Connection settings</p>
                <p className="mt-0.5 text-small text-ink-muted">Public addresses for OAuth callbacks and Instagram media. {general.fields.every((f) => f.is_set) ? 'Both set.' : general.fields.some((f) => f.is_set) ? 'One of two set.' : 'Optional on localhost.'}</p>
              </div>
              <Button variant="secondary" onClick={() => setSetup('general')}>Edit</Button>
            </li>
          )}
        </ul>
      </section>
      <p className="text-caption text-ink-muted">Each workspace keeps its own accounts. App credentials are shared and stored encrypted; tokens never leave the backend.</p>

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
