import { AnimatePresence, motion } from 'framer-motion'
import { Building2, LogOut, Moon, Search, Sun, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { useWorkspace } from '../../lib/session'
import { useTheme } from '../../lib/theme'
import { NAV } from './nav'

interface Cmd { id: string; label: string; group: string; icon: LucideIcon; keywords: string; run: () => void }

/** Ctrl/Cmd+K palette: jump to any page, switch workspace, toggle theme, log out. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const { workspaces, active, switchTo, logout } = useWorkspace()
  const { resolved, setPref } = useTheme()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  const cmds = useMemo<Cmd[]>(() => [
    ...NAV.map((n) => ({ id: n.to, label: `Go to ${n.label}`, group: 'Navigate', icon: n.icon, keywords: n.keywords, run: () => nav(n.to) })),
    ...workspaces.filter((w) => w.id !== active.id).map((w) => ({
      id: `ws-${w.id}`, label: `Switch to ${w.name}`, group: 'Workspace', icon: Building2, keywords: w.type, run: () => switchTo(w.id),
    })),
    { id: 'theme', label: resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', group: 'Preferences',
      icon: resolved === 'dark' ? Sun : Moon, keywords: 'dark light appearance', run: () => setPref(resolved === 'dark' ? 'light' : 'dark') },
    { id: 'logout', label: 'Log out', group: 'Account', icon: LogOut, keywords: 'sign out', run: () => { void logout().then(() => nav('/login')) } },
  ], [nav, workspaces, active.id, switchTo, resolved, setPref, logout])

  const results = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? cmds.filter((c) => `${c.label} ${c.keywords}`.toLowerCase().includes(t)) : cmds
  }, [q, cmds])

  useEffect(() => { if (open) { setQ(''); setIdx(0); setTimeout(() => input.current?.focus(), 0) } }, [open])
  useEffect(() => setIdx(0), [q])

  const choose = (c?: Cmd) => { if (c) { onClose(); c.run() } }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[idx]) }
    else if (e.key === 'Escape') onClose()
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/45 p-4 pt-[14vh] backdrop-blur-sm"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
          <motion.div role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown={onKey}
            initial={{ y: -8, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: -8, opacity: 0 }} transition={{ duration: 0.15 }}
            className="hairline-top w-full max-w-xl overflow-hidden rounded-modal border border-line bg-surface shadow-lg">
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search className="size-4 text-ink-muted" aria-hidden />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages and actions..."
                aria-label="Search commands" role="combobox" aria-expanded aria-controls="cmd-list"
                className="h-14 flex-1 bg-transparent font-display text-[17px] outline-none placeholder:text-ink-muted/70" />
              <kbd className="rounded-xs border border-line bg-surface-sunken px-1.5 font-mono text-[11px] text-ink-muted">Esc</kbd>
            </div>
            <ul id="cmd-list" role="listbox" className="scroll-thin max-h-80 overflow-y-auto p-2">
              {results.length === 0 && <li className="px-3 py-8 text-center text-ink-muted">No matches</li>}
              {results.map((c, i) => (
                <li key={c.id} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => choose(c)}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2', i === idx && 'bg-brand-soft')}>
                  <span className={cn('grid size-7 place-items-center rounded-md', i === idx ? 'bg-surface text-brand-ink' : 'bg-surface-sunken text-ink-muted')}><c.icon className="size-3.5" aria-hidden /></span>
                  <span className="flex-1 text-small font-medium">{c.label}</span>
                  <span className="eyebrow">{c.group}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
