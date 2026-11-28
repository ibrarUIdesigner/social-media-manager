import { AnimatePresence, motion } from 'framer-motion'
import { Building2, Check, ChevronsUpDown, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useWorkspace } from '../../lib/session'
import { ApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Input } from '../ui/Field'
import { Modal, ModalActions } from '../ui/Modal'
import { useToast } from '../ui/Toast'

export function WorkspaceSwitcher() {
  const { workspaces, active, switchTo, addWorkspace } = useWorkspace()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await addWorkspace(name.trim(), 'agency')
      toast.success(`Workspace "${name.trim()}" created`)
      setCreating(false); setName('')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not create workspace')
    } finally { setBusy(false) }
  }

  return (
    <div ref={root} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-input border border-line bg-surface px-2.5 shadow-xs transition-colors hover:border-line-strong/60">
        <span className="grid size-5 place-items-center rounded-xs bg-brand text-xs font-semibold text-brand-on">{active.name[0]?.toUpperCase()}</span>
        <span className="max-w-32 truncate font-medium">{active.name}</span>
        <ChevronsUpDown className="size-3.5 text-muted" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}
            className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-card border border-line bg-surface p-1.5 shadow-lg">
            <p className="px-2 py-1 text-xs text-muted">Workspaces</p>
            {workspaces.map((w) => (
              <button key={w.id} role="menuitemradio" aria-checked={w.id === active.id}
                onClick={() => { switchTo(w.id); setOpen(false) }}
                className="flex w-full items-center gap-2 rounded-input px-2 py-2 text-left hover:bg-surface-2">
                <span className="grid size-6 place-items-center rounded bg-surface-2 text-xs font-semibold">{w.name[0]?.toUpperCase()}</span>
                <span className="flex-1"><span className="block truncate">{w.name}</span><span className="block text-xs capitalize text-muted">{w.type}</span></span>
                {w.id === active.id && <Check className="size-4 text-accent" aria-label="Active" />}
              </button>
            ))}
            <div className="my-1 border-t border-border" />
            <button role="menuitem" onClick={() => { setOpen(false); setCreating(true) }}
              className="flex w-full items-center gap-2 rounded-input px-2 py-2 hover:bg-surface-2">
              <Plus className="size-4 text-muted" aria-hidden /> Add agency workspace
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <Modal open={creating} onClose={() => setCreating(false)} title="New agency workspace" icon={Building2}
        description="A separate brand with its own profile, facts, accounts and settings.">
        <form onSubmit={create} className="space-y-4">
          <Input label="Agency name" required value={name} onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Northwind Studio" hint="You can configure everything else later." />
          <ModalActions>
            <Button type="button" variant="secondary" onClick={() => setCreating(false)}>Cancel</Button>
            <Button type="submit" loading={busy} disabled={!name.trim()}>Create workspace</Button>
          </ModalActions>
        </form>
      </Modal>
    </div>
  )
}
