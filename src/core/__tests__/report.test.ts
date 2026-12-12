import { describe, expect, it } from 'vitest'
import { buildReport, dateIn, DEFAULT_SETTINGS, shiftDate, streakOn, type Snapshot } from '../../../api/_report'

const S = { ...DEFAULT_SETTINGS, enabled: true, to: 'c@example.com' }
const GOAL = 15 * 60_000
const snap = (days: Snapshot['days'], syncedAt = '2026-12-12T23:00:00Z'): Snapshot => ({ days, goalMs: GOAL, syncedAt })
const day = (date: string, min: number, extra = {}) => ({ date, activeMs: min * 60_000, answers: min * 3, ...extra })

describe('daily email', () => {
  it('dates in New York', () => {
    expect(dateIn('America/New_York', new Date('2026-12-13T02:30:00Z'))).toBe('2026-12-12')
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('counts the streak like the app, including lesson days', () => {
    const days = new Map(
      [day('2026-12-09', 20), day('2026-12-10', 0, { lesson: true }), day('2026-12-11', 16)].map((d) => [d.date, d]),
    )
    expect(streakOn(days, '2026-12-11', GOAL)).toBe(3)
    // Today not done yet: yesterday's streak still stands.
    expect(streakOn(days, '2026-12-12', GOAL)).toBe(3)
  })

  it('reports a met goal', () => {
    const r = buildReport(S, snap([day('2026-12-11', 15), day('2026-12-12', 12, { listenMs: 5 * 60_000 })]), '2026-12-12', false)
    expect(r.subject).toContain("hit today's Nepali goal (17 min)")
    expect(r.text).toContain('Namaste Chunu!')
    expect(r.text).toContain('12 min of practice and 5 min of listening')
    expect(r.text).toContain('Streak: 2 days in a row.')
  })

  it('reports a missed day, even when the app was never opened', () => {
    const r = buildReport(S, snap([day('2026-12-10', 20)], '2026-12-10T22:00:00Z'), '2026-12-12', false)
    expect(r.subject).toBe('❌ No Nepali practice from TJ today')
    expect(r.text).toContain("hasn't opened Saathi since 2026-12-10")
  })

  it('morning recap talks about yesterday', () => {
    const r = buildReport({ ...S, slot: 'morning' }, snap([day('2026-12-11', 6)]), '2026-12-11', true)
    expect(r.subject).toBe('TJ practiced Nepali 6 of 15 min yesterday')
  })

  it('escapes names in the HTML', () => {
    const r = buildReport({ ...S, toName: '<b>x</b>' }, null, '2026-12-12', false)
    expect(r.html).not.toContain('<b>x</b>')
  })
})
