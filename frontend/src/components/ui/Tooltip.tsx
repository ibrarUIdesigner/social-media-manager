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
          className="absolute left-0 top-full z-30 mt-1 w-56 rounded-lg bg-ink px-3 py-2 text-xs leading-relaxed text-canvas shadow-lg">
          {text}
        </span>
      )}
    </span>
  )
}
