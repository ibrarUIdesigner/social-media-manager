import { AnimatePresence, motion } from 'framer-motion'
import { Bell, CheckCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { useNotificationActions, useNotifications } from '../../lib/queries'
import { ago } from '../../features/analytics/format'

const DOT = { info: 'bg-ink-muted/50', warn: 'bg-warning', urgent: 'bg-danger' } as const

/** Bell with an unread count and a list of what needs attention. Every item links to where
 *  it can be handled; opening one marks it read. */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const q = useNotifications()
  const act = useNotificationActions()
  const nav = useNavigate()
  const unread = q.data?.unread ?? 0

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className="relative grid size-9 place-items-center rounded-input text-muted hover:bg-surface hover:text-ink">
        <Bell className="size-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-4 text-white">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label="Notifications" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.14 }}
            className="absolute right-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-line bg-surface shadow-lg">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <p className="text-small font-semibold">Notifications</p>
              <button type="button" disabled={unread === 0 || act.readAll.isPending} onClick={() => act.readAll.mutate()}
                className="inline-flex items-center gap-1 text-caption font-medium text-brand-ink hover:underline disabled:opacity-40"><CheckCheck className="size-3.5" aria-hidden />Mark all read</button>
            </div>
            <ul className="scroll-thin max-h-96 overflow-y-auto">
              {!q.data ? <li className="px-4 py-6 text-center text-small text-ink-muted">Loading...</li>
                : q.data.items.length === 0 ? <li className="px-4 py-8 text-center text-small text-ink-muted">Nothing yet. Messages that need you, due follow-ups and failed posts appear here.</li>
                : q.data.items.map((n) => (
                  <li key={n.id} className="border-b border-line last:border-0">
                    <button type="button" onClick={() => { if (!n.read) act.read.mutate(n.id); setOpen(false); if (n.link) nav(n.link) }}
                      className={cn('flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-sunken', n.read && 'opacity-60')}>
                      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-line-strong/50' : DOT[n.severity])} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-small font-medium">{n.title}</span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-caption text-ink-muted">{n.body}</span>}
                        <span className="mt-0.5 block text-caption text-ink-muted">{ago(n.created_at)}</span>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
