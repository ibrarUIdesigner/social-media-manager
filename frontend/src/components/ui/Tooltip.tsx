import { useId, useState, type ReactNode } from 'react'

export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open && (
        <span id={id} role="tooltip"
          className="absolute left-0 top-full z-30 mt-1 w-56 rounded-input border border-line bg-surface p-2.5 text-xs text-ink shadow-md">
          {text}
        </span>
      )}
    </span>
  )
}
