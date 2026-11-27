import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

const base =
  'w-full rounded-input border border-border bg-surface px-3 text-sm text-text placeholder:text-muted ' +
  'transition-shadow duration-150 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30'

interface FieldProps { label: string; hint?: string; error?: string }

export function Input({ label, hint, error, className, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  const desc = error ? `${id}-e` : hint ? `${id}-h` : undefined
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <input id={id} aria-describedby={desc} aria-invalid={!!error} className={cn(base, 'h-9', className)} {...rest} />
      {error ? <p id={`${id}-e`} className="text-xs text-danger">{error}</p>
        : hint ? <p id={`${id}-h`} className="text-xs text-muted">{hint}</p> : null}
    </div>
  )
}

export function Textarea({ label, hint, error, className, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  const desc = error ? `${id}-e` : hint ? `${id}-h` : undefined
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <textarea id={id} aria-describedby={desc} aria-invalid={!!error} className={cn(base, 'min-h-20 py-2', className)} {...rest} />
      {error ? <p id={`${id}-e`} className="text-xs text-danger">{error}</p>
        : hint ? <p id={`${id}-h`} className="text-xs text-muted">{hint}</p> : null}
    </div>
  )
}
