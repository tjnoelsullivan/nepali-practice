import { describe, expect, it } from 'vitest'
import { duoState, parseDuo } from '../../../api/_duo'
import { buildReport, DEFAULT_SETTINGS, xpMinutes } from '../../../api/_report'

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

  const S = { ...DEFAULT_SETTINGS, enabled: true, to: 'c@example.com' }
  const base = { course: 'Spanish', streak: 13, practiced: true, xp: 120, exact: true, since: '2026-12-12T05:10:00Z' }

  it('estimates her time from XP', () => {
    expect(xpMinutes(120)).toBe(30)
    expect(xpMinutes(10)).toBe(3)
    expect(xpMinutes(1)).toBe(1)
    const r = buildReport(S, null, '2026-12-12', true, base)
    expect(r.subject).toBe('Saathi Sat Dec 12: TJ ❌ · Chunu ✅ ~30 min')
    expect(r.text).toContain('✅ Chunu practiced Spanish on Duolingo on Saturday: +120 XP, about 30 min.')
    expect(r.text).toContain('Duolingo streak: 13 days.')
    expect(r.text).toContain('about 4 XP a minute')
    expect(r.html).toContain('Chunu · Spanish')
  })

  it('says when the XP count only started partway through the day', () => {
    const r = buildReport(S, null, '2026-12-12', true, { ...base, exact: false, since: '2026-12-12T15:00:00Z' })
    expect(r.text).toContain('at least +120 XP since 10:00 am, about 30+ min')
  })

  it('handles a missed day and a first night with no baseline', () => {
    expect(buildReport(S, null, '2026-12-12', true, { ...base, practiced: false, xp: 0, streak: 0 }).text).toContain(
      "❌ Chunu didn't practice Spanish on Duolingo on Saturday.",
    )
    expect(buildReport(S, null, '2026-12-12', true, { ...base, xp: null }).text).toContain('Time estimates start tomorrow')
  })

  it('leaves her out when Duolingo is off or down', () => {
    expect(buildReport(S, null, '2026-12-12', true).text).not.toContain('Duolingo')
  })
})
