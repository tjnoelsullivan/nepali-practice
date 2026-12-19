// Chunu's Duolingo streak, from Duolingo's unofficial public profile feed (no API key, public profiles only).
// Duolingo can change or block this feed at any time, so every caller treats it as optional.
// Files starting with "_" are not routes.
import { dateIn, mondayOf, shiftDate, type DuoDayLike, type DuoWeek } from './_report.js'
import { claimJson, getJson, setJson } from './_store.js'

export type DuoStats = {
  username: string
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
export async function duoWeek(username: string, date: string, totalXp: number): Promise<DuoWeek | null> {
  const monday = mondayOf(date)
  for (let d = monday; d <= date; d = shiftDate(d, 1)) {
    const start = await getJson<Start>(startKey(username, d)).catch(() => null)
    if (start) return { xp: Math.max(0, totalXp - start.xp), exact: d === monday && start.midnight, from: d }
  }
  return null
}

/**
 * Her day on `date`. With `closeDay` (the nightly run after midnight) the current XP also becomes the
 * next day's baseline.
 */
export async function duoDay(username: string, date: string, closeDay: boolean): Promise<DuoDay> {
  const s = await getDuo(username, true)
  const start = await getJson<Start>(startKey(s.username, date)).catch(() => null)
  if (closeDay) await noteStart(s, shiftDate(date, 1), true).catch(() => {})
  else await noteStart(s, date, false).catch(() => {})
  const xp = start ? Math.max(0, s.totalXp - start.xp) : null
  const { state, streak } = duoState(s, date)
  const week = await duoWeek(s.username, date, s.totalXp).catch(() => null)
  return {
    course: s.course,
    streak: state === 'done' ? streak : closeDay ? 0 : streak,
    practiced: state === 'done' || (xp ?? 0) > 0,
    xp,
    exact: !!start?.midnight,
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
