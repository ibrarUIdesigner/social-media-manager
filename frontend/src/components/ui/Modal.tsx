import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/cn'
import { Button } from './Button'

const FOCUSABLE = 'a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])'
const stack: symbol[] = []
const SIZE = { sm: 'sm:max-w-sm', md: 'sm:max-w-md', lg: 'sm:max-w-2xl' }

/** Dialog rendered in a portal on document.body, so it is always centred on the window
 *  (ancestors with transform/backdrop-filter would otherwise capture `position: fixed`).
 *  Traps focus, closes on Escape/backdrop, restores focus. Bottom sheet on narrow screens. */
export function Modal({ open, onClose, title, description, icon: Icon, size = 'md', children }: {
  open: boolean; onClose: () => void; title: string; description?: string; icon?: LucideIcon
  size?: keyof typeof SIZE; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const token = Symbol('modal')
    stack.push(token)
    const first = ref.current?.querySelector<HTMLElement>('input,textarea,select') ?? ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token) return
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
      if (e.key !== 'Tab' || !ref.current) return
      const els = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (!els.length) return
      const a = els[0], z = els[els.length - 1]
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus() }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus() }
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => { stack.splice(stack.indexOf(token), 1); document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; prev?.focus() }
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-sm sm:items-center sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
          <motion.div ref={ref} role="dialog" aria-modal="true" aria-label={title}
            className={cn('hairline-top relative flex max-h-[min(88dvh,720px)] w-full flex-col overflow-hidden rounded-t-modal border border-line bg-surface shadow-lg sm:rounded-modal', SIZE[size])}
            initial={{ y: 24, opacity: 0, scale: 0.97 }} animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0, scale: 0.98 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
            <span aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-strong/40 sm:hidden" />
            <div className="flex items-start gap-3.5 px-6 pb-4 pt-5">
              {Icon && <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-ink"><Icon className="size-5" aria-hidden /></span>}
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="truncate font-display text-[21px] font-medium leading-7 tracking-tight">{title}</h2>
                {description && <p className="mt-0.5 text-small text-ink-muted">{description}</p>}
              </div>
              <button aria-label="Close" onClick={onClose} className="-mr-1.5 grid size-8 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"><X className="size-4" /></button>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 pb-6">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Footer row for a modal's actions: sits on a sunken strip, stacks on phones. */
export function ModalActions({ children }: { children: ReactNode }) {
  return <div className="-mx-6 -mb-6 mt-6 flex flex-col-reverse gap-2 border-t border-line bg-surface-sunken/60 px-6 py-3.5 sm:flex-row sm:justify-end">{children}</div>
}

export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onClose, tone = 'danger' }: {
  open: boolean; title: string; body: string; confirmLabel: string; onConfirm: () => void; onClose: () => void
  tone?: 'danger' | 'primary'
}) {
  const danger = tone === 'danger'
  const Icon = danger ? AlertTriangle : CheckCircle2
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="flex gap-3">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', danger ? 'bg-danger-soft text-danger-ink' : 'bg-brand-soft text-brand-ink')}><Icon className="size-4.5" aria-hidden /></span>
        <p className="pt-1.5 text-ink-muted">{body}</p>
      </div>
      <ModalActions>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant={tone} onClick={() => { onConfirm(); onClose() }}>{confirmLabel}</Button>
      </ModalActions>
    </Modal>
  )
}
