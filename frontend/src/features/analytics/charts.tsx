import { motion } from 'framer-motion'
import type { FollowerPoint, PostDay } from '../../lib/api'
import { PLATFORM_DOT, PLATFORM_LABEL } from '../studio/badges'
import { fmtNum } from './format'

const short = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Follower counts over time, one line per account. A single snapshot shows a dot, not a line. */
export function FollowersChart({ series }: { series: FollowerPoint[] }) {
  const dates = [...new Set(series.map((p) => p.date))].sort()
  const accounts = [...new Set(series.map((p) => `${p.platform}|${p.account}`))]
  const vals = series.map((p) => p.value)
  const lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = hi === lo ? Math.max(1, hi * 0.05) : (hi - lo) * 0.15
  const y = (v: number) => 100 - ((v - (lo - pad)) / (hi + pad - (lo - pad))) * 100
  const x = (d: string) => (dates.length === 1 ? 50 : (dates.indexOf(d) / (dates.length - 1)) * 100)
  return (
    <div className="relative flex h-full flex-col">
      <div className="relative flex-1">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img"
          aria-label={`Follower counts across ${dates.length} day(s) for ${accounts.length} account(s)`}>
          {accounts.map((k) => {
            const pts = series.filter((p) => `${p.platform}|${p.account}` === k)
            const color = PLATFORM_DOT[pts[0].platform]
            return pts.length > 1 ? (
              <motion.polyline key={k} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"
                points={pts.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }} />
            ) : null
          })}
        </svg>
        {series.map((p) => (
          <span key={`${p.platform}${p.account}${p.date}`} title={`${PLATFORM_LABEL[p.platform]} ${p.account}: ${fmtNum(p.value)} on ${short(p.date)}`}
            className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface"
            style={{ left: `${x(p.date)}%`, top: `${y(p.value)}%`, background: PLATFORM_DOT[p.platform] }} />
        ))}
        <span className="tabular absolute left-0 top-0 text-caption text-ink-muted">{fmtNum(hi)}</span>
        <span className="tabular absolute bottom-0 left-0 text-caption text-ink-muted">{fmtNum(lo)}</span>
      </div>
      <div className="mt-2 flex justify-between text-caption text-ink-muted"><span>{short(dates[0])}</span><span>{short(dates[dates.length - 1])}</span></div>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-muted">
        {accounts.map((k) => { const [pl, acc] = k.split('|'); return <span key={k} className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[pl as FollowerPoint['platform']] }} aria-hidden />{PLATFORM_LABEL[pl as FollowerPoint['platform']]} {acc}</span> })}
        {dates.length < 2 && <span>One snapshot so far. A line appears after snapshots on two different days.</span>}
      </div>
    </div>
  )
}

interface BarSpec { key: 'impressions' | 'reach' | 'engagements'; label: string; color: string }

/** Grouped bars per publish day. A day with no value for a series gets no bar (never a zero bar). */
export function DayBars({ series, bars, note }: { series: PostDay[]; bars: BarSpec[]; note: string }) {
  const max = Math.max(1, ...series.flatMap((d) => bars.map((b) => d[b.key] ?? 0)))
  return (
    <div className="relative flex h-full flex-col justify-end">
      <div className="flex h-44 items-end gap-3 overflow-x-auto" role="img" aria-label={`${bars.map((b) => b.label).join(' and ')} by publish day`}>
        {series.map((d, i) => (
          <div key={d.date} className="flex min-w-8 flex-1 flex-col items-center justify-end gap-1">
            <div className="flex h-full w-full items-end justify-center gap-1">
              {bars.map((b) => d[b.key] === null ? <span key={b.key} className="w-full max-w-4" aria-hidden /> : (
                <motion.div key={b.key} title={`${b.label}: ${fmtNum(d[b.key])}`} initial={{ height: 0 }} animate={{ height: `${((d[b.key] as number) / max) * 100}%` }}
                  transition={{ duration: 0.5, delay: i * 0.03 }} className="w-full max-w-4 rounded-t-sm" style={{ minHeight: 3, background: b.color }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-3 text-center text-caption text-ink-muted">{series.map((d) => <span key={d.date} className="min-w-8 flex-1">{short(d.date)}</span>)}</div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 text-caption text-ink-muted">
        {bars.map((b) => <span key={b.key} className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: b.color }} aria-hidden />{b.label}</span>)}
        <span>{note}</span>
      </div>
    </div>
  )
}
