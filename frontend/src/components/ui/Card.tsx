import type { HTMLAttributes, MouseEvent, ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** Card with an optional pointer-following spotlight glow (interactive). */
export function Card({
  className, interactive, children, ...rest
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean; children: ReactNode }) {
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
  }
  return (
    <div
      onMouseMove={interactive ? onMove : undefined}
      className={cn(
        'rounded-card border border-border bg-surface shadow-card',
        interactive && 'spotlight transition-transform duration-200 hover:-translate-y-0.5',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  )
}
