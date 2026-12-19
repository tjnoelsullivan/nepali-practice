import { describe, expect, it } from 'vitest'
import { duoState, parseDuo, parseXpSummaries, weekFromBaseline, weekFromXpDays } from '../../../api/_duo'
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

  it('reads Duolingo\'s daily XP history and builds the week from Monday', () => {
    // 2026-12-14 00:00 New York = 05:00 UTC.
    const mon = Date.UTC(2026, 11, 14, 5) / 1000
    const body = {
      summaries: [
        { date: mon, gainedXp: 120, numSessions: 6, totalSessionTime: 1500 },
        { date: mon + 86_400, gainedXp: 0, numSessions: 0, totalSessionTime: 0 },
        { date: mon + 2 * 86_400, gainedXp: 200, numSessions: 9, totalSessionTime: 2100 },
      ],
    }
    const days = parseXpSummaries(body, 'America/New_York')
    expect(days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16'])
    expect(weekFromXpDays(days, '2026-12-14', '2026-12-16')).toEqual({ xp: 320, exact: true, from: '2026-12-14', minutes: 60 })
    // No session times: XP only, so the email estimates.
    const noTime = days.map((d) => ({ ...d, seconds: null }))
    expect(weekFromXpDays(noTime, '2026-12-14', '2026-12-16')).toEqual({ xp: 320, exact: true, from: '2026-12-14' })
    expect(parseXpSummaries({}, 'America/New_York')).toEqual([])
  })

  it('uses Duolingo\'s real lesson time when it has it', () => {
    const r = buildReport(S, null, '2026-12-16', true, { ...base, minutes: 35, week: { xp: 320, exact: true, from: '2026-12-14', minutes: 60 } })
    expect(r.text).toContain('on Wednesday: 35 min, +120 XP.')
    expect(r.subject).toContain('Chunu ✅ 35 min')
    expect(r.text).toContain('⏳ Chunu: 1 of 5 hours (20%)')
    expect(r.text).not.toContain('XP a minute')
  })

  it('adds XP entered by hand for days before the first baseline', () => {
    const m = { '2026-12-14': 427 }
    // Baseline at Tuesday midnight + Monday by hand = the whole week, exact.
    expect(weekFromBaseline('2026-12-14', '2026-12-15', 600, true, m)).toEqual({ xp: 1027, exact: true, from: '2026-12-14' })
    // Baseline only from Wednesday: Monday added, Tuesday still missing, so a minimum since Wednesday.
    expect(weekFromBaseline('2026-12-14', '2026-12-16', 600, true, m)).toEqual({ xp: 1027, exact: false, from: '2026-12-16' })
    expect(weekFromBaseline('2026-12-14', '2026-12-14', 600, true, m)).toEqual({ xp: 600, exact: true, from: '2026-12-14' })
  })
})
