import { describe, expect, it } from 'vitest'
import { buildReport, dateIn, DEFAULT_SETTINGS, hoursText, shiftDate, streakOn, type Snapshot } from '../../../api/_report'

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

  it('reports a met goal and the week in hours', () => {
    const r = buildReport(
      S,
      snap([day('2026-12-07', 60), day('2026-12-11', 15), day('2026-12-12', 12, { listenMs: 5 * 60_000 })]),
      '2026-12-12',
      true,
    )
    expect(r.subject).toBe('Saathi Sat Dec 12: TJ ✅ 17 min')
    expect(r.text).toContain('Namaste TJ and Chunu!')
    expect(r.text).toContain("Here's how Saturday went.")
    expect(r.text).toContain('✅ TJ practiced Nepali on Saturday: 17 min, goal met (15 min).')
    expect(r.text).toContain('12 min of practice, 5 min of listening')
    expect(r.text).toContain('Streak: 2 days in a row.')
    expect(r.text).toContain('This week: 1.5 hours of Nepali (92 min), 3 goal days.')
  })

  it('reports a missed day, even when the app was never opened', () => {
    const r = buildReport(S, snap([day('2026-12-10', 20)], '2026-12-10T22:00:00Z'), '2026-12-12', true)
    expect(r.subject).toBe('Saathi Sat Dec 12: TJ ❌')
    expect(r.text).toContain("❌ TJ didn't practice Nepali on Saturday.")
    expect(r.text).toContain("hasn't opened Saathi since 2026-12-10")
  })

  it('a test email covers today so far', () => {
    const r = buildReport(S, snap([day('2026-12-11', 6)]), '2026-12-11', false)
    expect(r.text).toContain('🟡 TJ practiced Nepali so far today: 6 of 15 min.')
  })

  it('hours text', () => {
    expect(hoursText(45)).toBe('45 min')
    expect(hoursText(60)).toBe('1 hour')
    expect(hoursText(150)).toBe('2.5 hours')
  })

  it('escapes names in the HTML', () => {
    const r = buildReport({ ...S, toName: '<b>x</b>' }, null, '2026-12-12', false)
    expect(r.html).not.toContain('<b>x</b>')
  })

  it('tracks TJ toward the shared weekly goal', () => {
    const days = [day('2026-12-14', 60), day('2026-12-15', 90, { listenMs: 30 * 60_000 })]
    const r = buildReport(S, snap(days), '2026-12-15', true)
    expect(r.text).toContain('Weekly goal · 5 hours each')
    expect(r.text).toContain('⏳ TJ: 3 of 5 hours (60%)')
    expect(r.text).toContain('5 days left. To get there: TJ about 24 min a day.')
    expect(r.html).toContain('width:60%')
    // A different goal synced from the app, and a finished week.
    const done = buildReport(S, { ...snap(days), weekGoalMs: 3 * 3_600_000 }, '2026-12-20', true)
    expect(done.text).toContain('✅ TJ: 3 of 3 hours (100%)')
    expect(done.text).toContain('Week done: goal met!')
    // A test email midday counts today as a day left.
    expect(buildReport(S, snap(days), '2026-12-15', false).text).toContain('6 days left including today.')
  })
})
