import { describe, expect, it } from 'vitest'
import { duoLine, duoState, parseDuo } from '../../../api/_duo'
import { buildReport, DEFAULT_SETTINGS } from '../../../api/_report'

// Trimmed from the real feed (2026-12-12).
const FEED = {
  users: [
    {
      username: 'Pritisha6',
      streak: 12,
      totalXp: 67245,
      currentCourseId: 'DUOLINGO_ES_EN',
      courses: [{ id: 'DUOLINGO_ES_EN', title: 'Spanish', xp: 67220, learningLanguage: 'es' }],
      streakData: { currentStreak: { length: 12, startDate: '2026-11-27', endDate: '2026-12-11' } },
    },
  ],
}

describe('duolingo', () => {
  const s = parseDuo(FEED, '2026-12-12T04:00:00Z')!

  it('parses the public feed', () => {
    expect(s).toMatchObject({ username: 'Pritisha6', streak: 12, totalXp: 67245, course: 'Spanish', lastDay: '2026-12-11' })
    expect(parseDuo({ users: [] })).toBeNull()
    expect(parseDuo({})).toBeNull()
  })

  it('knows if she practiced today', () => {
    expect(duoState(s, '2026-12-11').state).toBe('done')
    expect(duoState(s, '2026-12-12')).toEqual({ state: 'pending', streak: 12 })
    expect(duoState(s, '2026-12-14')).toEqual({ state: 'lost', streak: 0 })
  })

  it('writes the email line', () => {
    expect(duoLine(s, '2026-12-11', false)).toBe('Your Duolingo: 12-day Spanish streak, done today ✅')
    expect(duoLine(s, '2026-12-11', true)).toBe('Your Duolingo: 12-day Spanish streak, done yesterday ✅')
    expect(duoLine(s, '2026-12-12', false)).toContain('not done yet today')
    expect(duoLine(s, '2026-12-12', true)).toContain('fresh start')
  })

  it('goes in the email only when given', () => {
    const S = { ...DEFAULT_SETTINGS, enabled: true, to: 'c@example.com' }
    const line = duoLine(s, '2026-12-11', false)
    const r = buildReport(S, null, '2026-12-11', false, line)
    expect(r.text).toContain(line)
    expect(r.html).toContain('12-day Spanish streak')
    expect(buildReport(S, null, '2026-12-11', false).text).not.toContain('Duolingo')
  })
})
