import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, CloudOff, Compass, Loader2, Lock, SearchX, ServerCrash, ShieldAlert, WifiOff, type LucideIcon } from 'lucide-react'
import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { errorKind, type ErrorKind } from '../../lib/api'
import { cn } from '../../lib/cn'
import { retryNow, useConnectivity } from '../../lib/connectivity'
import { Button } from './Button'

type Tone = 'warning' | 'danger' | 'neutral'
const KIND: Record<ErrorKind, { icon: LucideIcon; title: string; body: string; tone: Tone }> = {
  offline: { icon: WifiOff, tone: 'warning', title: "You're offline", body: "Your connection dropped. This page reloads by itself as soon as you're back online." },
  network: { icon: CloudOff, tone: 'warning', title: "Can't reach BrandPilot", body: 'The server is not responding. We keep retrying in the background, and nothing you saved is lost.' },
  auth: { icon: Lock, tone: 'neutral', title: 'Your session ended', body: 'Log in again to continue. Anything you saved is still here.' },
  forbidden: { icon: ShieldAlert, tone: 'danger', title: "You don't have access", body: 'This workspace or action is not available to your account.' },
  notfound: { icon: SearchX, tone: 'neutral', title: 'We could not find that', body: 'It may have been deleted, or the link is out of date.' },
  server: { icon: ServerCrash, tone: 'danger', title: 'The server hit a problem', body: 'This one is on our side. Try again in a moment; your saved data is not affected.' },
  generic: { icon: AlertTriangle, tone: 'danger', title: 'Something went wrong', body: 'Your saved data is not affected.' },
}
const TONE: Record<Tone, string> = {
  warning: 'bg-warning-soft text-warning-ink ring-warning/25',
  danger: 'bg-danger-soft text-danger-ink ring-danger/25',
  neutral: 'bg-surface-sunken text-ink-muted ring-line-strong/30',
}

/** Icon tile with soft concentric rings. */
function Halo({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) {
  return (
    <span className="relative grid size-20 place-items-center" aria-hidden>
      <span className={cn('absolute inset-0 rounded-full opacity-40 ring-1', TONE[tone])} />
      <span className={cn('absolute inset-2.5 rounded-full opacity-70 ring-1', TONE[tone])} />
      <span className={cn('relative grid size-12 place-items-center rounded-full ring-1', TONE[tone])}><Icon className="size-5" /></span>
    </span>
  )
}

/** Tailored error panel. Pass `error` for an exact kind; otherwise the live connection state decides
 *  (offline / server unreachable) and everything else reads as a generic failure. */
export function ErrorState({ message, onRetry, error, compact }: { message: string; onRetry?: () => void; error?: unknown; compact?: boolean }) {
  const c = useConnectivity()
  const kind: ErrorKind = error !== undefined ? errorKind(error) : !c.online ? 'offline' : c.serverDown ? 'network' : 'generic'
  const k = KIND[kind]
  const [busy, setBusy] = useState(false)
  const retry = () => {
    if (!onRetry) return
    setBusy(true)
    void retryNow().finally(() => { onRetry(); setTimeout(() => setBusy(false), 700) })
  }
  const waiting = kind === 'offline' || kind === 'network'
  return (
    <div role="alert" className={cn('flex flex-col items-center text-center', compact ? 'gap-2 px-4 py-6' : 'gap-3 px-6 py-14')}>
      {!compact && <Halo icon={k.icon} tone={k.tone} />}
      <h2 className="font-display text-xl">{k.title}</h2>
      <p className="max-w-sm text-small text-ink-muted">{k.body}</p>
      {waiting && (
        <p className="inline-flex items-center gap-2 text-caption text-ink-muted">
          <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-warning/60" /><span className="relative inline-flex size-2 rounded-full bg-warning" /></span>
          {kind === 'offline' ? 'Waiting for your connection' : 'Retrying automatically'}
        </p>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {kind === 'auth' ? <Link to="/login"><Button>Log in</Button></Link>
          : onRetry && <Button variant="secondary" loading={busy} onClick={retry}>{busy ? 'Trying again' : 'Try again'}</Button>}
      </div>
      {message && (
        <details className="mt-1 max-w-sm text-caption text-ink-muted">
          <summary className="cursor-pointer select-none hover:text-ink">Technical details</summary>
          <p className="mt-1.5 break-words rounded-lg bg-surface-sunken px-3 py-2 text-left font-mono">{message}</p>
        </details>
      )}
    </div>
  )
}

/** Catches render crashes so one broken view never blanks the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('UI crash:', error, info.componentStack) }
  componentDidUpdate(prev: { resetKey?: string }) { if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-20 text-center">
        <Halo icon={AlertTriangle} tone="danger" />
        <h2 className="font-display text-2xl">This view hit a snag</h2>
        <p className="text-small text-ink-muted">Something unexpected broke while drawing this page. Your data is safe. Reloading usually fixes it.</p>
        <div className="mt-1 flex gap-2">
          <Button onClick={() => window.location.reload()}>Reload page</Button>
          <Button variant="secondary" onClick={() => { window.location.assign('/') }}>Go to dashboard</Button>
        </div>
        <details className="max-w-sm text-caption text-ink-muted">
          <summary className="cursor-pointer select-none hover:text-ink">Technical details</summary>
          <p className="mt-1.5 break-words rounded-lg bg-surface-sunken px-3 py-2 text-left font-mono">{this.state.error.message}</p>
        </details>
      </div>
    )
  }
}

export function NotFoundState() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-20 text-center">
      <p className="font-display text-[88px] leading-none tracking-tight text-brand/70">404</p>
      <h1 className="font-display text-2xl">That page does not exist</h1>
      <p className="text-small text-ink-muted">The link may be old, or the page moved. Your workspace is exactly where you left it.</p>
      <Link to="/"><Button className="mt-2">Back to dashboard</Button></Link>
    </div>
  )
}

/** Full-screen brand splash used while the session is being checked. */
export function AppSplash({ label = 'Loading your workspace' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="app-backdrop grid h-full place-items-center">
      <div className="flex flex-col items-center gap-4">
        <span className="relative grid size-14 place-items-center">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-brand/20" />
          <span className="hairline-top relative grid size-14 place-items-center rounded-2xl bg-brand text-brand-on shadow-md"><Compass className="size-6" /></span>
        </span>
        <p className="text-small text-ink-muted">{label}</p>
      </div>
    </div>
  )
}

/** Determinate when `value` (0-1) is given, otherwise an indeterminate sweep. */
export function ProgressBar({ value, tone = 'brand', className, label }: { value?: number; tone?: 'brand' | 'success' | 'danger'; className?: string; label?: string }) {
  const bar = tone === 'success' ? 'bg-success' : tone === 'danger' ? 'bg-danger' : ''
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === undefined ? undefined : Math.round(value * 100)}
      className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-line', className)}>
      {value === undefined ? (
        <span className="absolute inset-y-0 w-2/5 animate-[sweep_1.2s_ease-in-out_infinite] rounded-full bg-brand" />
      ) : (
        <motion.span className={cn('absolute inset-y-0 left-0 rounded-full', bar)} style={bar ? undefined : { background: 'linear-gradient(90deg, var(--brand), color-mix(in srgb, var(--brand) 55%, var(--gold)))' }}
          initial={false} animate={{ width: `${Math.round(value * 100)}%` }} transition={{ duration: 0.25, ease: 'easeOut' }} />
      )}
    </div>
  )
}

/** Thin top-of-window bar while any request is in flight (shown after 200ms so quick calls never flicker). */
function TopProgress() {
  const busy = useIsFetching() + useIsMutating() > 0
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!busy) { const t = setTimeout(() => setShow(false), 250); return () => clearTimeout(t) }
    const t = setTimeout(() => setShow(true), 200)
    return () => clearTimeout(t)
  }, [busy])
  return (
    <AnimatePresence>
      {show && busy && (
        <motion.div aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
          className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-0.5 overflow-hidden">
          <span className="absolute inset-y-0 w-1/3 animate-[sweep_1.1s_ease-in-out_infinite]" style={{ background: 'linear-gradient(90deg, transparent, var(--brand), var(--gold), transparent)' }} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** Floating connection status: offline, server unreachable, or briefly "back online". */
function ConnectionPill() {
  const c = useConnectivity()
  const [retrying, setRetrying] = useState(false)
  const mode = !c.online ? 'offline' : c.serverDown ? 'down' : c.recovered ? 'ok' : null
  const look = {
    offline: { icon: WifiOff, cls: 'border-warning/40 bg-warning-soft text-warning-ink', text: "You're offline. Changes can't be saved until you reconnect." },
    down: { icon: CloudOff, cls: 'border-danger/30 bg-danger-soft text-danger-ink', text: "Can't reach the server. Retrying automatically." },
    ok: { icon: CheckCircle2, cls: 'border-success/40 bg-success-soft text-success-ink', text: 'Back online.' },
  }
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[75] flex justify-center px-4" aria-live="polite">
      <AnimatePresence mode="wait">
        {mode && (
          <motion.div key={mode} role="status" initial={{ opacity: 0, y: -16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={cn('pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full border py-1.5 pl-3.5 pr-2 text-small font-medium shadow-lg backdrop-blur', look[mode].cls)}>
            {(() => { const I = look[mode].icon; return <I className="size-4 shrink-0" aria-hidden /> })()}
            <span className="min-w-0">{look[mode].text}</span>
            {mode === 'down' && (
              <button onClick={() => { setRetrying(true); void retryNow().finally(() => setRetrying(false)) }}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface/70 px-3 text-caption font-semibold hover:bg-surface">
                {retrying && <Loader2 className="size-3 animate-spin" aria-hidden />}Retry now
              </button>
            )}
            {mode === 'offline' && <span className="mr-1 size-2 animate-pulse rounded-full bg-warning" aria-hidden />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function GlobalStatus() {
  return <><TopProgress /><ConnectionPill /></>
}
