/**
 * Active study time. Time counts only while all of these hold:
 * - a practice session is running ("studying"),
 * - the app is on screen,
 * - you touched, typed, played audio or spoke within the last 30 seconds.
 * Leave the app open and walk away, and the clock stops 30 seconds after your last action.
 */
export const IDLE_MS = 30_000
/** Longest gap between ticks we trust; longer gaps mean the phone suspended the app. */
const MAX_TICK_MS = 10_000

export class ActiveClock {
  private lastTick: number | null = null
  private lastActivity = Number.NEGATIVE_INFINITY
  studying = false
  private idleMs: number

  constructor(idleMs = IDLE_MS) {
    this.idleMs = idleMs
  }

  activity(now: number) {
    this.lastActivity = now
  }

  /** Stop counting (app hidden). The next tick starts fresh. */
  pause() {
    this.lastTick = null
  }

  /** Milliseconds of active time since the previous tick. */
  tick(now: number): number {
    const prev = this.lastTick
    this.lastTick = now
    if (prev === null || !this.studying || now <= prev) return 0
    const from = Math.max(prev, now - MAX_TICK_MS)
    const until = Math.min(now, this.lastActivity + this.idleMs)
    return Math.max(0, until - from)
  }
}

/** Local calendar date as YYYY-MM-DD. */
export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export type DayRecord = {
  date: string
  activeMs: number
  answers: number
  /** The daily goal in effect that day (saved so changing the goal later doesn't rewrite history). */
  goalMs?: number
  /** Time spent on Listen episodes. Counts toward the daily goal and streak, not toward active minutes. */
  listenMs?: number
  /** A new tutor lesson was imported that day. A lesson day always counts toward the streak. */
  lesson?: boolean
}

/** Time that counts toward the daily goal: practice plus listening. */
export function goalProgressMs(r: DayRecord | undefined): number {
  return r ? r.activeMs + (r.listenMs ?? 0) : 0
}

/** You practiced at all that day (answered a card or studied a full minute). */
export function dayPracticed(r: DayRecord | undefined): boolean {
  return !!r && (r.answers > 0 || r.activeMs >= 60_000)
}

/** A day counts toward the streak if the daily goal was met, or a new tutor lesson was imported. */
export function goalMet(r: DayRecord | undefined, goalMs: number): boolean {
  return !!r && (!!r.lesson || goalProgressMs(r) >= (r.goalMs ?? goalMs))
}

/**
 * Days in a row ending today. If today hasn't been practiced yet, the streak from yesterday
 * still stands (it only breaks once a whole day is missed).
 */
export function currentStreak(days: Map<string, DayRecord>, today: Date, goalMs: number): number {
  const t = days.get(dayKey(today))
  // Today is judged against the current goal, even if it was changed during the day.
  let d = t && (t.lesson || goalProgressMs(t) >= goalMs) ? today : addDays(today, -1)
  let n = 0
  while (d === today || goalMet(days.get(dayKey(d)), goalMs)) {
    n++
    d = addDays(d, -1)
  }
  return n
}

export function bestStreak(days: Map<string, DayRecord>, goalMs: number): number {
  const keys = [...days.values()].filter((r) => goalMet(r, goalMs)).map((r) => r.date).sort()
  let best = 0
  let run = 0
  let prev: string | null = null
  for (const k of keys) {
    run = prev && dayKey(addDays(new Date(prev + 'T12:00:00'), 1)) === k ? run + 1 : 1
    best = Math.max(best, run)
    prev = k
  }
  return best
}

/** Monday-first week containing `today`: seven date keys. */
export function weekKeys(today: Date, weeksAgo = 0): string[] {
  const monday = addDays(today, -((today.getDay() + 6) % 7) - 7 * weeksAgo)
  return Array.from({ length: 7 }, (_, i) => dayKey(addDays(monday, i)))
}

/** Time toward the weekly goal (practice plus listening) in the week holding `today`. */
export function weekProgressMs(days: Map<string, DayRecord>, today: Date): number {
  return weekKeys(today).reduce((n, k) => n + goalProgressMs(days.get(k)), 0)
}

export function formatDuration(ms: number): string {
  const m = Math.floor(ms / 60_000)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}
