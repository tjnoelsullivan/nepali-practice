// Builds the daily progress email for Chunu from the snapshot the app last synced.
// Pure functions only (no network), so they can be tested. Files starting with "_" are not routes.

export type SyncedDay = {
  date: string // YYYY-MM-DD in TJ's time zone
  activeMs: number
  answers: number
  goalMs?: number
  listenMs?: number
  lesson?: boolean
}

export type Snapshot = {
  days: SyncedDay[]
  /** The daily goal in effect when the app synced. */
  goalMs: number
  /** The shared weekly goal (Monday to Sunday) for each of them. Older apps don't send it. */
  weekGoalMs?: number
  syncedAt: string // ISO time
}

export type ReportSettings = {
  enabled: boolean
  to: string
  /** TJ's own address; the email goes to both. */
  me: string
  /** What the email calls the recipient, e.g. "Chunu". */
  toName: string
  /** What the email calls the learner, e.g. "TJ". */
  learner: string
  /** Old morning/evening choice; the email now always goes out just after midnight. Kept so old settings load. */
  slot: 'morning' | 'evening'
  tz: string
  /** The recipient's Duolingo username, for a line about her own streak. Empty = off. */
  duoUser: string
  /** Her Duolingo pace, used to turn XP into minutes. */
  xpPerMin: number
  /** XP she earned on days Saathi has no record of (YYYY-MM-DD -> XP), added to her week. */
  duoManual: Record<string, number>
}

export const DEFAULT_SETTINGS: ReportSettings = {
  enabled: false,
  to: '',
  me: '',
  toName: 'Chunu',
  learner: 'TJ',
  slot: 'evening',
  tz: 'America/New_York',
  duoUser: '',
  xpPerMin: 8,
  // Monday 2026-12-14 fell before Saathi kept a week's worth of XP snapshots; TJ gave the number on 2026-12-18.
  duoManual: { '2026-12-14': 827 },
}

export const DEFAULT_WEEK_GOAL_MS = 5 * 3_600_000

/** Her Duolingo day, as _duo.ts builds it (repeated here so this file stays free of network code). */
export type DuoDayLike = {
  course: string
  streak: number
  practiced: boolean
  xp: number | null
  exact: boolean
  since: string | null
  /** Real lesson minutes from Duolingo, when it reports them. Otherwise estimated from XP. */
  minutes?: number
  /** XP gained this week (Monday through the reported day). */
  week?: DuoWeek | null
}

/** Her XP so far this week. `from` is the first day Saathi has a baseline for; when it isn't Monday
 * (or Monday's baseline was only taken partway through the day) the number is a minimum. */
export type DuoWeek = { xp: number; exact: boolean; from: string; minutes?: number }

/** Default Duolingo pace. A lesson is ~15 XP (more with combo bonuses, double with XP boosts) and takes
 * 2-3 minutes, so 8 XP a minute is closer than the first guess of 4. Adjustable in Library > Daily email. */
export const XP_PER_MIN = 8
export const XP_PACE_CHOICES = [4, 5, 6, 8, 10, 12, 15, 20]

const pace = (rate?: number) => (rate && rate > 0 ? rate : XP_PER_MIN)

/** Minutes for a day's XP, rounded for display. */
export function xpMinutes(xp: number, rate?: number): number {
  const m = xp / pace(rate)
  return m >= 15 ? Math.round(m / 5) * 5 : Math.max(1, Math.round(m))
}

/** Unrounded minutes, for adding up a week. */
export const xpRawMinutes = (xp: number, rate?: number) => xp / pace(rate)

/** "1.5" hours with one decimal (no unit). */
export const hoursNum = (min: number) => String(Math.round(min / 6) / 10)

/** Whole days left in the week after `date` (Sunday = 0), plus `date` itself when the day isn't over. */
export function daysLeftInWeek(date: string, dayIsOver: boolean): number {
  return 6 - weekday(date) + (dayIsOver ? 0 : 1)
}

export const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function dateIn(tz: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  }
}

export function shiftDate(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

function timeIn(tz: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(at).toLowerCase()
  } catch {
    return at.toISOString().slice(11, 16) + ' UTC'
  }
}

// Same rules as the app (src/core/activity.ts): practice plus listening counts toward the goal,
// and a day with a new tutor lesson always counts.
const progressMs = (r: SyncedDay | undefined) => (r ? r.activeMs + (r.listenMs ?? 0) : 0)
const goalOf = (r: SyncedDay | undefined, goalMs: number) => r?.goalMs ?? goalMs
const met = (r: SyncedDay | undefined, goalMs: number) => !!r && (!!r.lesson || progressMs(r) >= goalOf(r, goalMs))

/** Days in a row ending on `date`. If `date` itself isn't met yet, counts the run ending the day before. */
export function streakOn(days: Map<string, SyncedDay>, date: string, goalMs: number): number {
  let d = met(days.get(date), goalMs) ? date : shiftDate(date, -1)
  let n = 0
  while (met(days.get(d), goalMs)) {
    n++
    d = shiftDate(d, -1)
  }
  return n
}

const mins = (ms: number) => Math.round(ms / 60_000)

/** Monday of the week that holds `date`. */
export const mondayOf = (date: string) => shiftDate(date, -weekday(date))

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export type Report = { subject: string; text: string; html: string }

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2.4 hours" for an hour or more, else "45 min". */
export function hoursText(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.round(min / 6) / 10
  return `${h} hour${h === 1 ? '' : 's'}`
}

/**
 * The nightly email to both of them, about one day.
 * @param date the day being reported (YYYY-MM-DD in their time zone)
 * @param dayIsOver true for the nightly email after midnight; false for a test email about today so far
 * @param duo her Duolingo day, or null if it's off or Duolingo couldn't be reached
 */
export function buildReport(
  s: ReportSettings,
  snap: Snapshot | null,
  date: string,
  dayIsOver: boolean,
  duo?: DuoDayLike | null,
): Report {
  const days = new Map((snap?.days ?? []).map((d) => [d.date, d]))
  const goalMs = snap?.goalMs ?? 15 * 60_000
  const r = days.get(date)
  const who = s.learner || 'TJ'
  const her = s.toName || 'Chunu'
  const dayName = DAY_NAMES[weekday(date)]
  const [, mm, dd] = date.split('-').map(Number)
  const when = dayIsOver ? `on ${dayName}` : 'so far today'
  const goal = mins(goalOf(r, goalMs))
  const total = mins(progressMs(r))
  const practice = mins(r?.activeMs ?? 0)
  const listen = mins(r?.listenMs ?? 0)
  const didGoal = met(r, goalMs)
  const practiced = total > 0 || (r?.answers ?? 0) > 0
  const streak = streakOn(days, date, goalMs)

  // TJ's part.
  let headline: string
  if (didGoal) headline = `✅ ${who} practiced Nepali ${when}: ${total} min, goal met (${goal} min).`
  else if (practiced) headline = `🟡 ${who} practiced Nepali ${when}: ${total} of ${goal} min.`
  else headline = `❌ ${who} didn't practice Nepali ${when}.`
  if (r?.lesson && total < goal) headline += ` A new tutor lesson was added, so the day still counts.`

  const details: string[] = []
  if (practice > 0) details.push(`${practice} min of practice`)
  if (listen > 0) details.push(`${listen} min of listening`)
  if (r?.answers) details.push(`${r.answers} answer${r.answers === 1 ? '' : 's'}`)
  if (r?.lesson) details.push('added a new tutor lesson')

  const streakLine = streak > 0 ? `Streak: ${streak} day${streak === 1 ? '' : 's'} in a row.` : 'Streak: 0 days.'

  // Monday-first week containing the day.
  const monday = shiftDate(date, -weekday(date))
  const week = Array.from({ length: 7 }, (_, i) => shiftDate(monday, i))
  const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
  const mark = (k: string) => (k > date ? '·' : met(days.get(k), goalMs) ? '✅' : progressMs(days.get(k)) > 0 ? '🟡' : '❌')
  const weekGoalDays = week.filter((k) => k <= date && met(days.get(k), goalMs)).length
  const weekMin = week.filter((k) => k <= date).reduce((n, k) => n + mins(progressMs(days.get(k))), 0)
  const weekLine = `This week: ${hoursText(weekMin)} of Nepali${weekMin >= 60 ? ` (${weekMin} min)` : ''}, ${weekGoalDays} goal day${weekGoalDays === 1 ? '' : 's'}.`

  // The shared weekly goal: the same number of hours for each of them, Monday to Sunday.
  const weekGoalMin = mins(snap?.weekGoalMs ?? DEFAULT_WEEK_GOAL_MS)
  const goalH = hoursNum(weekGoalMin)
  const left = daysLeftInWeek(date, dayIsOver)
  const weekOver = left === 0
  type Row = { name: string; min: number; atLeast: boolean; note: string; real?: boolean }
  const rows: Row[] = [{ name: who, min: weekMin, atLeast: false, note: '', real: true }]
  if (duo?.week) {
    const w = duo.week
    const fromMonday = w.from === monday
    rows.push({
      name: her,
      min: w.minutes ?? Math.round(xpRawMinutes(w.xp, s.xpPerMin)),
      atLeast: !w.exact,
      real: w.minutes !== undefined,
      note: fromMonday ? '' : ` since ${DAY_NAMES[weekday(w.from)]}`,
    })
  }
  const rowLine = (r: Row) => {
    const done = r.min >= weekGoalMin
    const icon = done ? '✅' : weekOver ? '❌' : '⏳'
    const amount = `${r.atLeast ? 'at least ' : r.real ? '' : 'about '}${hoursNum(r.min)} of ${goalH} hours`
    return `${icon} ${r.name}: ${amount}${r.note} (${Math.min(999, Math.round((r.min / weekGoalMin) * 100))}%)`
  }
  const weekGoalLines = rows.map(rowLine)
  const behind = rows.filter((r) => r.min < weekGoalMin)
  let weekGoalNote: string
  if (weekOver) {
    weekGoalNote = behind.length === 0 ? (rows.length > 1 ? 'Week done: you both made it! 🎉' : 'Week done: goal met! 🎉') : 'That’s the week. A fresh one starts Monday.'
  } else if (behind.length === 0) {
    weekGoalNote = rows.length > 1 ? 'You’ve both hit this week’s goal already. 🎉' : 'Goal already met this week. 🎉'
  } else {
    const days = `${left} day${left === 1 ? '' : 's'} left`
    const perDay = behind.map((r) => `${r.name} about ${Math.ceil((weekGoalMin - r.min) / left)} min a day`).join(', ')
    weekGoalNote = `${days}${dayIsOver ? '' : ' including today'}. To get there: ${perDay}.`
  }
  const weekGoalHead = `Weekly goal · ${goalH} hours each`

  // If the app hasn't synced since before the day ended, say how fresh the numbers are.
  let fresh = ''
  if (!snap) {
    fresh = `Saathi hasn't sent any progress yet.`
  } else {
    const synced = new Date(snap.syncedAt)
    const syncedDay = dateIn(s.tz, synced)
    if (syncedDay < date) fresh = `${who} hasn't opened Saathi since ${syncedDay === shiftDate(date, -1) ? 'the day before' : syncedDay}.`
    else if (syncedDay === date) fresh = `Last update from the app at ${timeIn(s.tz, synced)}.`
  }

  // Her part.
  let duoLines: string[] = []
  let duoSubject = ''
  if (duo) {
    const lang = duo.course
    if (duo.practiced) {
      let amount = ''
      if (duo.xp !== null && duo.xp > 0) {
        const real = duo.minutes !== undefined
        const m = duo.minutes ?? xpMinutes(duo.xp, s.xpPerMin)
        amount = real
          ? `: ${m} min, +${duo.xp} XP`
          : duo.exact
          ? `: +${duo.xp} XP, about ${m} min`
          : `: at least +${duo.xp} XP${duo.since ? ` since ${timeIn(s.tz, new Date(duo.since))}` : ''}, about ${m}+ min`
        duoSubject = `${her} ✅ ${real ? '' : '~'}${m} min`
      } else duoSubject = `${her} ✅`
      duoLines.push(`✅ ${her} practiced ${lang} on Duolingo ${when}${amount}.`)
    } else {
      duoLines.push(`❌ ${her} didn't practice ${lang} on Duolingo ${when}.`)
      duoSubject = `${her} ❌`
    }
    duoLines.push(duo.streak > 0 ? `Duolingo streak: ${duo.streak} day${duo.streak === 1 ? '' : 's'}.` : 'Duolingo streak: 0 days.')
    if (duo.practiced && duo.xp === null) duoLines.push(`Time estimates start tomorrow, once Saathi has a full day of XP.`)
  }

  const tjSubject = didGoal ? `${who} ✅ ${total} min` : practiced ? `${who} 🟡 ${total} min` : `${who} ❌`
  const subject = `Saathi ${DAY_NAMES[weekday(date)].slice(0, 3)} ${MONTHS[mm - 1]} ${dd}: ${[tjSubject, duoSubject].filter(Boolean).join(' · ')}`

  const hello = `Namaste ${who} and ${her}!`
  const intro = dayIsOver ? `Here's how ${dayName} went.` : `Here's today so far.`
  const estimated = (!!duo?.xp && duo.minutes === undefined) || (!!duo?.week?.xp && duo.week.minutes === undefined)
  const xpNote = estimated
    ? `${her}’s Duolingo time is estimated from XP, at about ${pace(s.xpPerMin)} XP a minute, so treat it as a rough guide. ${who} can adjust the pace in Library > Daily email.`
    : ''
  const footer = `Sent every night by Saathi. ${who} can change or stop these emails in Library > Daily email.`

  const text = [
    hello,
    intro,
    '',
    weekGoalHead,
    ...weekGoalLines,
    weekGoalNote,
    '',
    `${who} · Nepali`,
    headline,
    details.length ? `(${details.join(', ')})` : '',
    streakLine,
    weekLine,
    week.map((k, i) => `${LETTERS[i]} ${mark(k)}`).join('  '),
    fresh,
    ...(duoLines.length ? ['', `${her} · ${duo!.course}`, ...duoLines] : []),
    '',
    xpNote,
    footer,
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .filter((l, i) => l !== '' || i > 0)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const P = (t: string, style = 'margin:0 0 8px;font-size:15px') => `<p style="${style}">${esc(t)}</p>`
  const H = (t: string) => `<p style="margin:20px 0 6px;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#9a6a3a">${esc(t)}</p>`
  const MUTED = 'margin:0 0 8px;font-size:13px;color:#7a6a5a'
  const bar = (f: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(f * 100)))
    const color = f >= 1 ? '#3f9b5a' : '#e0a040'
    return `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 10px"><tr>${pct > 0 ? `<td style="width:${pct}%;height:8px;background:${color};border-radius:4px 0 0 4px${pct === 100 ? ';border-radius:4px' : ''}"></td>` : ''}${pct < 100 ? `<td style="height:8px;background:#efe6da;border-radius:${pct > 0 ? '0 4px 4px 0' : '4px'}"></td>` : ''}</tr></table>`
  }
  const cell = (k: string, i: number) =>
    `<td style="text-align:center;padding:4px 6px;font-size:13px;color:#7a6a5a">${LETTERS[i]}<br><span style="font-size:18px">${mark(k)}</span></td>`
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#faf5ee;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#2b2118">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:24px">
${P(hello, 'margin:0 0 4px;font-size:16px')}
${P(intro, 'margin:0;font-size:15px;color:#7a6a5a')}
${H(weekGoalHead)}
${rows.map((r, i) => P(weekGoalLines[i], 'margin:0 0 4px;font-size:15px;font-weight:600') + bar(r.min / weekGoalMin)).join('')}
${P(weekGoalNote, MUTED)}
${H(`${who} · Nepali`)}
${P(headline, 'margin:0 0 6px;font-size:18px;font-weight:600;line-height:1.3')}
${details.length ? P(details.join(', '), MUTED) : ''}
${P(streakLine)}
${P(weekLine)}
<table style="border-collapse:collapse;margin:0 0 8px"><tr>${week.map(cell).join('')}</tr></table>
${fresh ? P(fresh, MUTED) : ''}
${duoLines.length ? H(`${her} · ${duo!.course}`) + P(duoLines[0], 'margin:0 0 6px;font-size:18px;font-weight:600;line-height:1.3') + duoLines.slice(1).map((l) => P(l)).join('') : ''}
${xpNote ? P(xpNote, 'margin:20px 0 0;font-size:12px;color:#9a8a7a') : ''}
${P(footer, 'margin:8px 0 0;font-size:12px;color:#9a8a7a')}
</div></body></html>`

  return { subject, text, html }
}
