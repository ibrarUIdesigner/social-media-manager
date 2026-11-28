import { quickPicks } from './DecisionPanel'

const parse = (v: string) => new Date(v)

test('quick picks are valid local datetimes strictly in the future', () => {
  const now = new Date(2026, 10, 28, 14, 7) // Saturday afternoon, local time
  const picks = quickPicks(now)
  expect(picks.length).toBeGreaterThanOrEqual(3)
  for (const p of picks) {
    expect(p.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(parse(p.value).getTime()).toBeGreaterThan(now.getTime())
  }
})

test('today 09:00 is only offered before it has passed, and Monday is the next Monday', () => {
  const late = quickPicks(new Date(2026, 10, 28, 14, 7))
  expect(late.map((p) => p.label)).not.toContain('Today 09:00')
  const early = quickPicks(new Date(2026, 10, 28, 6, 30))
  expect(early.map((p) => p.label)).toContain('Today 09:00')
  const mon = parse(late.find((p) => p.label.startsWith('Next Monday'))!.value)
  expect(mon.getDay()).toBe(1)
  expect(mon.getDate()).toBe(30)
})

test('on a Monday, "next Monday" is a week away, not today', () => {
  const monday = new Date(2026, 10, 30, 7, 0)
  const mon = parse(quickPicks(monday).find((p) => p.label.startsWith('Next Monday'))!.value)
  expect(mon.getDate()).toBe(7)
})
