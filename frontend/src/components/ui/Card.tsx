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
        'rounded-card border border-line bg-surface shadow-xs',
        interactive && 'spotlight transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong/60 hover:shadow-md',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="text-display-md">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-ink-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  )
}
