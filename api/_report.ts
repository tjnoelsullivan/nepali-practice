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
  syncedAt: string // ISO time
}

export type ReportSettings = {
  enabled: boolean
  to: string
  /** What the email calls the recipient, e.g. "Chunu". */
  toName: string
  /** What the email calls the learner, e.g. "TJ". */
  learner: string
  /** morning: around 8 am, a recap of yesterday. evening: around 9 pm, how today went. */
  slot: 'morning' | 'evening'
  tz: string
  /** The recipient's Duolingo username, for a line about her own streak. Empty = off. */
  duoUser: string
}

export const DEFAULT_SETTINGS: ReportSettings = {
  enabled: false,
  to: '',
  toName: 'Chunu',
  learner: 'TJ',
  slot: 'evening',
  tz: 'America/New_York',
  duoUser: '',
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
function weekday(date: string): number {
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

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export type Report = { subject: string; text: string; html: string }

/**
 * The email for one day.
 * @param date the day being reported (YYYY-MM-DD in TJ's time zone)
 * @param dayIsOver true for the morning recap of yesterday, false for the evening "today" email
 * @param duo optional line about the recipient's own Duolingo streak (see _duo.ts)
 */
export function buildReport(s: ReportSettings, snap: Snapshot | null, date: string, dayIsOver: boolean, duo?: string | null): Report {
  const days = new Map((snap?.days ?? []).map((d) => [d.date, d]))
  const goalMs = snap?.goalMs ?? 15 * 60_000
  const r = days.get(date)
  const who = s.learner || 'TJ'
  const when = dayIsOver ? 'yesterday' : 'today'
  const When = dayIsOver ? 'Yesterday' : 'Today'
  const goal = mins(goalOf(r, goalMs))
  const total = mins(progressMs(r))
  const practice = mins(r?.activeMs ?? 0)
  const listen = mins(r?.listenMs ?? 0)
  const didGoal = met(r, goalMs)
  const streak = streakOn(days, date, goalMs)

  let subject: string
  let headline: string
  if (didGoal) {
    subject = `✅ ${who} hit ${when}'s Nepali goal (${total} min)`
    headline = `${who} met ${when}'s goal: ${total} of ${goal} minutes.`
  } else if (total > 0 || (r?.answers ?? 0) > 0) {
    subject = `${who} practiced Nepali ${total} of ${goal} min ${when}`
    headline = `${who} practiced ${total} of ${goal} minutes ${when}, short of the goal.`
  } else {
    subject = `❌ No Nepali practice from ${who} ${when}`
    headline = `${who} didn't practice Nepali ${when}.`
  }
  if (r?.lesson && total < goal) headline += ` A new tutor lesson was added, so the day still counts.`

  const details: string[] = []
  if (practice > 0 || listen > 0) {
    details.push(
      [practice > 0 && `${practice} min of practice`, listen > 0 && `${listen} min of listening`].filter(Boolean).join(' and '),
    )
  }
  if (r?.answers) details.push(`${r.answers} answer${r.answers === 1 ? '' : 's'}`)
  if (r?.lesson) details.push('added a new tutor lesson')

  const streakLine =
    streak > 0 ? `Streak: ${streak} day${streak === 1 ? '' : 's'} in a row.` : 'Streak: 0 days. Time for a fresh start!'

  // Monday-first week containing the day.
  const monday = shiftDate(date, -weekday(date))
  const week = Array.from({ length: 7 }, (_, i) => shiftDate(monday, i))
  const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
  const mark = (k: string) => (k > date ? '·' : met(days.get(k), goalMs) ? '✅' : progressMs(days.get(k)) > 0 ? '🟡' : '❌')
  const weekGoalDays = week.filter((k) => k <= date && met(days.get(k), goalMs)).length
  const weekMin = week.filter((k) => k <= date).reduce((n, k) => n + mins(progressMs(days.get(k))), 0)
  const weekLine = `This week: ${weekGoalDays} goal day${weekGoalDays === 1 ? '' : 's'}, ${weekMin} min total.`

  // If the app hasn't synced since before the day ended, say how fresh the numbers are.
  let fresh = ''
  if (!snap) {
    fresh = `Saathi hasn't sent any progress yet.`
  } else {
    const synced = new Date(snap.syncedAt)
    const syncedDay = dateIn(s.tz, synced)
    if (syncedDay < date) fresh = `${who} hasn't opened Saathi since ${syncedDay === shiftDate(date, -1) ? 'the day before' : syncedDay}.`
    else if (syncedDay === date && !dayIsOver) fresh = `Last update from the app at ${timeIn(s.tz, synced)}.`
    else if (syncedDay === date && dayIsOver) fresh = `Last update from the app at ${timeIn(s.tz, synced)} that day.`
  }

  const hello = `Namaste ${s.toName || 'Chunu'}!`
  const footer = `Sent by Saathi, ${who}'s Nepali practice app. ${who} can change or stop these emails in Library > Settings.`

  const text = [
    hello,
    '',
    headline,
    details.length ? `${When}: ${details.join(', ')}.` : '',
    streakLine,
    '',
    weekLine,
    week.map((k, i) => `${LETTERS[i]} ${mark(k)}`).join('  '),
    fresh ? `\n${fresh}` : '',
    duo ? `\n${duo}` : '',
    '',
    footer,
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n')
    .trim()

  const cell = (k: string, i: number) =>
    `<td style="text-align:center;padding:4px 6px;font-size:13px;color:#7a6a5a">${LETTERS[i]}<br><span style="font-size:18px">${mark(k)}</span></td>`
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#faf5ee;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#2b2118">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:24px">
<p style="margin:0 0 12px;font-size:16px">${esc(hello)}</p>
<p style="margin:0 0 8px;font-size:20px;font-weight:600;line-height:1.3">${esc(headline)}</p>
${details.length ? `<p style="margin:0 0 8px;font-size:15px">${esc(When)}: ${esc(details.join(', '))}.</p>` : ''}
<p style="margin:0 0 16px;font-size:15px">${esc(streakLine)}</p>
<p style="margin:0 0 4px;font-size:14px;color:#7a6a5a">${esc(weekLine)}</p>
<table style="border-collapse:collapse;margin:0 0 12px"><tr>${week.map(cell).join('')}</tr></table>
${fresh ? `<p style="margin:0 0 12px;font-size:13px;color:#7a6a5a">${esc(fresh)}</p>` : ''}
${duo ? `<p style="margin:12px 0 0;padding:12px 14px;background:#f1f8ec;border-radius:12px;font-size:15px">${esc(duo)}</p>` : ''}
<p style="margin:16px 0 0;font-size:12px;color:#9a8a7a">${esc(footer)}</p>
</div></body></html>`

  return { subject, text, html }
}
