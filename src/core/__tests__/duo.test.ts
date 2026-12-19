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
    expect(xpMinutes(120)).toBe(15)
    expect(xpMinutes(20)).toBe(3)
    expect(xpMinutes(1)).toBe(1)
    expect(xpMinutes(120, 4)).toBe(30)
    const r = buildReport(S, null, '2026-12-12', true, base)
    expect(r.subject).toBe('Saathi Sat Dec 12: TJ ❌ · Chunu ✅ ~15 min')
    expect(r.text).toContain('✅ Chunu practiced Spanish on Duolingo on Saturday: +120 XP, about 15 min.')
    expect(r.text).toContain('Duolingo streak: 13 days.')
    expect(r.text).toContain('about 8 XP a minute')
    expect(buildReport({ ...S, xpPerMin: 12 }, null, '2026-12-12', true, base).text).toContain('+120 XP, about 10 min')
    expect(r.html).toContain('Chunu · Spanish')
  })

  it('says when the XP count only started partway through the day', () => {
    const r = buildReport(S, null, '2026-12-12', true, { ...base, exact: false, since: '2026-12-12T15:00:00Z' })
    expect(r.text).toContain('at least +120 XP since 10:00 am, about 15+ min')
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

  it('tracks her toward the weekly goal from XP', () => {
    // Sunday night, 1,200 XP since Monday = 150 min at 8 XP/min, against a 5-hour goal.
    const week = { xp: 1200, exact: true, from: '2026-12-14' }
    const r = buildReport(S, null, '2026-12-20', true, { ...base, week })
    expect(r.text).toContain('Weekly goal · 5 hours each')
    expect(r.text).toContain('❌ Chunu: about 2.5 of 5 hours (50%)')
    // Midweek with a baseline only from Wednesday: a minimum.
    const mid = buildReport(S, null, '2026-12-17', true, { ...base, week: { xp: 2400, exact: false, from: '2026-12-16' } })
    expect(mid.text).toContain('✅ Chunu: at least 5 of 5 hours since Wednesday (100%)')
    expect(mid.text).toContain('3 days left. To get there: TJ about 100 min a day.')
  })
})
