import { motion } from 'framer-motion'
import { ChevronDown, Search, X } from 'lucide-react'
import { useId, type ReactNode, type SelectHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

/** Shared control surface so inputs, selects and searches all look related. */
export const controlCls =
  'h-9 rounded-input border border-line bg-surface px-3 text-sm text-ink shadow-xs transition-[border-color,box-shadow] duration-150 ' +
  'hover:border-line-strong/60 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 disabled:opacity-50'

/** Native select (keeps mobile pickers and a11y) with a custom chevron. */
export function Select({ label, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const id = useId()
  return (
    <div className={cn(label && 'space-y-1.5')}>
      {label && <label htmlFor={id} className="block text-sm font-medium">{label}</label>}
      <div className="relative">
        <select id={id} {...rest} className={cn(controlCls, 'w-full appearance-none pr-8', className)}>{children}</select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      </div>
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder, label, className }: {
  value: string; onChange: (v: string) => void; placeholder?: string; label: string; className?: string
}) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(controlCls, 'w-full pl-9 pr-8')} />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')}
          className="absolute right-2 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:bg-surface-sunken hover:text-ink"><X className="size-3" /></button>
      )}
    </div>
  )
}

/** Pill toggle used for filters. */
export function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-caption transition-colors',
        active ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong/60 hover:text-ink')}>
      {children}
    </button>
  )
}

/** Segmented control with a sliding pill. `name` keeps the layout animation scoped. */
export function Segmented<T extends string>({ value, onChange, options, label, name }: {
  value: T; onChange: (v: T) => void; options: ReadonlyArray<{ value: T; label: ReactNode }>; label: string; name: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-input border border-line bg-surface-sunken p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('relative rounded-xs px-3 py-1 text-small font-medium transition-colors', value === o.value ? 'text-ink' : 'text-ink-muted hover:text-ink')}>
          {value === o.value && <motion.span layoutId={`seg-${name}`} className="absolute inset-0 rounded-xs border border-line bg-surface shadow-xs" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, tone = 'brand' }: {
  checked: boolean; onChange: () => void; label: string; tone?: 'brand' | 'success'
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onChange}
      className={cn('relative h-6 w-11 shrink-0 rounded-full border border-transparent shadow-inner transition-colors duration-150',
        checked ? (tone === 'success' ? 'bg-success' : 'bg-brand') : 'bg-line-strong/40')}>
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow-sm', checked ? 'right-0.5' : 'left-0.5')} />
    </button>
  )
}
