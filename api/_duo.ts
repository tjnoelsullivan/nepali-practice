// Chunu's Duolingo streak, from Duolingo's unofficial public profile feed (no API key, public profiles only).
// Duolingo can change or block this feed at any time, so every caller treats it as optional.
// Files starting with "_" are not routes.
import { dateIn, mondayOf, shiftDate, type DuoDayLike, type DuoWeek } from './_report.js'
import { claimJson, getJson, setJson } from './_store.js'

export type DuoStats = {
  username: string
  /** Duolingo's numeric user id, needed for the daily XP history. */
  id?: number
  streak: number
  totalXp: number
  /** The current course, e.g. "Spanish". */
  course: string
  courseXp: number
  /** Last day of the current streak (YYYY-MM-DD, Duolingo's day), i.e. the last day she practiced. */
  lastDay: string | null
  fetchedAt: string
}

export const DUO_USER = /^[A-Za-z0-9._-]{1,40}$/

/** Pulls the fields we use out of the feed's JSON. Returns null if the user isn't there. */
export function parseDuo(body: unknown, fetchedAt = new Date().toISOString()): DuoStats | null {
  const u = (body as { users?: unknown[] } | null)?.users?.[0] as Record<string, unknown> | undefined
  if (!u || typeof u.username !== 'string') return null
  const courses = Array.isArray(u.courses) ? (u.courses as Record<string, unknown>[]) : []
  const current = courses.find((c) => c.id === u.currentCourseId) ?? courses[0]
  const sd = (u.streakData as { currentStreak?: { endDate?: unknown } | null } | undefined)?.currentStreak
  const end = typeof sd?.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sd.endDate) ? sd.endDate : null
  return {
    username: u.username,
    id: typeof u.id === 'number' ? u.id : undefined,
    streak: typeof u.streak === 'number' ? u.streak : 0,
    totalXp: typeof u.totalXp === 'number' ? u.totalXp : 0,
    course: typeof current?.title === 'string' ? current.title : 'Duolingo',
    courseXp: typeof current?.xp === 'number' ? current.xp : 0,
    lastDay: end,
    fetchedAt,
  }
}

/**
 * Where her streak stands on `date` (YYYY-MM-DD in the household's time zone).
 * done: practiced that day. pending: streak alive from the day before, not done yet. lost: no streak going.
 */
export function duoState(s: DuoStats, date: string): { state: 'done' | 'pending' | 'lost'; streak: number } {
  if (s.lastDay && s.lastDay >= date) return { state: 'done', streak: s.streak }
  if (s.lastDay === shiftDate(date, -1) && s.streak > 0) return { state: 'pending', streak: s.streak }
  // No lastDay but a streak: trust the number, call it pending.
  if (!s.lastDay && s.streak > 0) return { state: 'pending', streak: s.streak }
  return { state: 'lost', streak: 0 }
}

/** One day of Duolingo's own history: XP gained and, when Duolingo reports it, real lesson time. */
export type XpDay = { date: string; xp: number; sessions: number | null; seconds: number | null }

/** Pulls days out of Duolingo's xp_summaries feed. Dates come back as epoch seconds around local
 * midnight; noon is added so either local or UTC midnight lands on the right calendar day. */
export function parseXpSummaries(body: unknown, tz: string): XpDay[] {
  const list = (body as { summaries?: unknown[] } | null)?.summaries
  if (!Array.isArray(list)) return []
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  return list
    .map((x) => x as Record<string, unknown>)
    .filter((x) => num(x.date) !== null)
    .map((x) => ({
      date: dateIn(tz, new Date((x.date as number) * 1000 + 12 * 3_600_000)),
      xp: num(x.gainedXp) ?? 0,
      sessions: num(x.numSessions),
      seconds: num(x.totalSessionTime),
    }))
}

/** Her daily XP history from Duolingo, `from`..`to` inclusive (YYYY-MM-DD in `tz`). Cached 15 minutes.
 * Throws if Duolingo refuses (the feed is unofficial), so callers fall back to Saathi's own baselines. */
export async function getXpDays(s: DuoStats, from: string, to: string, tz: string, fresh = false): Promise<XpDay[]> {
  if (!s.id) throw new Error('duo-no-id')
  const cacheKey = `duoXp:${s.id}:${from}:${to}`
  if (!fresh) {
    const cached = await getJson<XpDay[]>(cacheKey).catch(() => null)
    if (cached) return cached
  }
  const url = `https://www.duolingo.com/2017-06-30/users/${s.id}/xp_summaries?startDate=${from}&endDate=${to}&timezone=${encodeURIComponent(tz)}`
  const r = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; Saathi/1.0)' },
    signal: AbortSignal.timeout(6000),
  })
  if (!r.ok) throw new Error(`duo-xp-${r.status}`)
  const days = parseXpSummaries(await r.json(), tz).filter((d) => d.date >= from && d.date <= to)
  await setJson(cacheKey, days, CACHE_SECONDS).catch(() => {})
  return days
}

/** The week so far from Duolingo's history: exact from Monday. Real minutes when every day with XP has a time. */
export function weekFromXpDays(days: XpDay[], monday: string, date: string): DuoWeek {
  const inWeek = days.filter((d) => d.date >= monday && d.date <= date)
  const xp = inWeek.reduce((n, d) => n + d.xp, 0)
  const timed = inWeek.every((d) => d.xp === 0 || (d.seconds ?? 0) > 0)
  const seconds = inWeek.reduce((n, d) => n + (d.seconds ?? 0), 0)
  return { xp, exact: true, from: monday, ...(timed && seconds > 0 ? { minutes: Math.round(seconds / 60) } : {}) }
}

/** This week from Duolingo's own history if it answers, else from Saathi's daily baselines. */
export async function duoWeekBest(
  s: DuoStats,
  date: string,
  tz: string,
  fresh = false,
  manual: Record<string, number> = {},
): Promise<DuoWeek | null> {
  const monday = mondayOf(date)
  try {
    return weekFromXpDays(await getXpDays(s, monday, date, tz, fresh), monday, date)
  } catch (e) {
    console.warn('xp history unavailable', e instanceof Error ? e.message : e)
    return duoWeek(s.username, date, s.totalXp, manual).catch(() => null)
  }
}

/** Her day for the nightly email (see DuoDayLike in _report.ts). */
export type DuoDay = DuoDayLike

type Start = { xp: number; at: string; midnight: boolean }
const startKey = (user: string, date: string) => `duoStart:${user.toLowerCase()}:${date}`

/** Baselines are kept 9 days so Monday's is still there on Sunday night for the weekly total. */
const START_TTL = 9 * 86_400

/** Remembers her XP the first time Saathi sees it on a day, so the day's gain can be worked out. */
async function noteStart(s: DuoStats, date: string, midnight: boolean): Promise<void> {
  await claimJson(startKey(s.username, date), { xp: s.totalXp, at: s.fetchedAt, midnight } satisfies Start, START_TTL)
}

/** Her XP from the start of the week holding `date` up to `totalXp`, from the earliest baseline Saathi has. */
export async function duoWeek(username: string, date: string, totalXp: number, manual: Record<string, number> = {}): Promise<DuoWeek | null> {
  const monday = mondayOf(date)
  for (let d = monday; d <= date; d = shiftDate(d, 1)) {
    const start = await getJson<Start>(startKey(username, d)).catch(() => null)
    if (!start) continue
    // Keep the week's first baseline alive until the week is over (older ones were saved for only 4 days).
    await setJson(startKey(username, d), start, START_TTL).catch(() => {})
    return weekFromBaseline(monday, d, totalXp - start.xp, start.midnight, manual)
  }
  return null
}

/** The week from a baseline taken on `from`, plus XP entered by hand for the days before it. */
export function weekFromBaseline(monday: string, from: string, gained: number, midnight: boolean, manual: Record<string, number>): DuoWeek {
  let xp = Math.max(0, gained)
  let covered = true
  for (let k = monday; k < from; k = shiftDate(k, 1)) {
    const extra = manual[k]
    if (typeof extra === 'number' && extra >= 0) xp += extra
    else covered = false
  }
  return { xp, exact: covered && midnight, from: covered ? monday : from }
}

/**
 * Her day on `date`. With `closeDay` (the nightly run after midnight) the current XP also becomes the
 * next day's baseline.
 */
export async function duoDay(
  username: string,
  date: string,
  closeDay: boolean,
  tz = 'America/New_York',
  manual: Record<string, number> = {},
): Promise<DuoDay> {
  const s = await getDuo(username, true)
  const start = await getJson<Start>(startKey(s.username, date)).catch(() => null)
  if (closeDay) await noteStart(s, shiftDate(date, 1), true).catch(() => {})
  else await noteStart(s, date, false).catch(() => {})
  const xp = start ? Math.max(0, s.totalXp - start.xp) : null
  const { state, streak } = duoState(s, date)
  const week = await duoWeekBest(s, date, tz, true, manual)
  // Duolingo's own numbers for the day, when it shares them, beat our baseline.
  let dayXp = xp
  let exact = !!start?.midnight
  let minutes: number | undefined
  try {
    const d = (await getXpDays(s, mondayOf(date), date, tz)).find((x) => x.date === date)
    dayXp = d?.xp ?? 0
    exact = true
    if (d && d.xp > 0 && (d.seconds ?? 0) > 0) minutes = Math.max(1, Math.round(d.seconds! / 60))
  } catch {
    /* keep the baseline numbers */
  }
  return {
    course: s.course,
    streak: state === 'done' ? streak : closeDay ? 0 : streak,
    practiced: state === 'done' || (dayXp ?? 0) > 0,
    xp: dayXp,
    exact,
    minutes,
    since: start?.at ?? null,
    week,
  }
}

const CACHE_SECONDS = 15 * 60

/** Fetches (and caches for 15 minutes) her public stats. Throws if Duolingo is unreachable or blocks us.
 * With a time zone, also records the day's XP baseline the first time it's seen. */
export async function getDuo(username: string, fresh = false, tz?: string): Promise<DuoStats> {
  if (!DUO_USER.test(username)) throw new Error('duo-bad-username')
  const cacheKey = `duo:${username.toLowerCase()}`
  if (!fresh) {
    const cached = await getJson<DuoStats>(cacheKey).catch(() => null)
    if (cached) return cached
  }
  const url = `https://www.duolingo.com/2017-06-30/users?username=${encodeURIComponent(username)}`
  const r = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; Saathi/1.0)' },
    signal: AbortSignal.timeout(6000),
  })
  if (!r.ok) throw new Error(`duo-${r.status}`)
  const stats = parseDuo(await r.json())
  if (!stats) throw new Error('duo-not-found')
  await setJson(cacheKey, stats, CACHE_SECONDS).catch(() => {})
  if (tz) await noteStart(stats, dateIn(tz, new Date()), false).catch(() => {})
  return stats
}
