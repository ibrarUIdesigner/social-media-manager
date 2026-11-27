import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'

/** Chip input: Enter or comma adds, Backspace on empty removes last, click x removes. */
export function TagInput({ label, hint, values, onChange, placeholder }: {
  label: string; hint?: string; values: string[]; onChange: (v: string[]) => void; placeholder?: string
}) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v && !values.includes(v)) onChange([...values, v])
    setDraft('')
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() }
    else if (e.key === 'Backspace' && !draft && values.length) onChange(values.slice(0, -1))
  }
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-input border border-border bg-surface p-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30">
        <AnimatePresence initial={false}>
          {values.map((v) => (
            <motion.span key={v} layout initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }} transition={{ duration: 0.15 }}
              className="inline-flex items-center gap-1 rounded-full bg-accent/12 py-0.5 pl-2.5 pr-1 text-xs font-medium text-accent">
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}
                className="grid size-4 place-items-center rounded-full hover:bg-accent/20"><X className="size-3" /></button>
            </motion.span>
          ))}
        </AnimatePresence>
        <input id={id} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={add}
          placeholder={values.length ? '' : placeholder} className="min-w-24 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted" />
      </div>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}
