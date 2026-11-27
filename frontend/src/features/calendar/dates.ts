export type View = 'month' | 'week' | 'day'

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
/** Monday-first week start. */
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7))

export function rangeFor(view: View, anchor: Date): { start: Date; end: Date; days: Date[] } {
  if (view === 'day') {
    const s = startOfDay(anchor)
    return { start: s, end: addDays(s, 1), days: [s] }
  }
  if (view === 'week') {
    const s = startOfWeek(anchor)
    return { start: s, end: addDays(s, 7), days: Array.from({ length: 7 }, (_, i) => addDays(s, i)) }
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const s = startOfWeek(first)
  return { start: s, end: addDays(s, 42), days: Array.from({ length: 42 }, (_, i) => addDays(s, i)) }
}

export function shift(view: View, anchor: Date, dir: -1 | 1): Date {
  if (view === 'day') return addDays(anchor, dir)
  if (view === 'week') return addDays(anchor, 7 * dir)
  return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1)
}

export function title(view: View, anchor: Date): string {
  if (view === 'month') return anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  if (view === 'day') return anchor.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const { start } = rangeFor('week', anchor)
  const end = addDays(start, 6)
  return `${start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} to ${end.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** Keep the time of day of `from`, move it to the calendar day of `day` (and optionally an hour). */
export function moveTo(from: Date, day: Date, hour?: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour ?? from.getHours(), hour === undefined ? from.getMinutes() : 0)
}

/** Value for <input type="datetime-local"> in local time. */
export const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
