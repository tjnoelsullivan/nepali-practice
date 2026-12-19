// Sends the nightly progress email to TJ and Chunu.
//   GET  /api/report         Vercel Cron at 04:00 and 05:00 UTC (see vercel.json), so one run lands just
//                            after midnight in New York in both summer and winter. Sends once per day,
//                            about the day that just ended.
//   POST /api/report?test=1  "Send a test email now" from Library > Daily email, about today so far.
import { denied, json } from './_shared.js'
import { mailer, sendMail } from './_mail.js'
import { duoDay, type DuoDay } from './_duo.js'
import { buildReport, dateIn, DEFAULT_SETTINGS, shiftDate, type ReportSettings, type Snapshot } from './_report.js'
import { claim, del, getJson, setJson, storeConfigured, storeEnvNames } from './_store.js'

const recipients = (s: ReportSettings) => [s.to, s.me].filter((a, i, all) => a && all.indexOf(a) === i)

/** Local hour (0-23) in a time zone. */
function hourIn(tz: string, at: Date): number {
  try {
    return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(at)) % 24
  } catch {
    return at.getUTCHours()
  }
}

async function send(settings: ReportSettings, date: string, dayIsOver: boolean, test: boolean) {
  const snap = await getJson<Snapshot>('snapshot')
  // Her Duolingo part is a bonus: if Duolingo is down or blocks us, the email goes out without it.
  let duo: DuoDay | null = null
  if (settings.duoUser) {
    try {
      duo = await duoDay(settings.duoUser, date, dayIsOver, settings.tz, settings.duoManual)
    } catch (e) {
      console.warn('duolingo unavailable', e)
    }
  }
  const r = buildReport(settings, snap, date, dayIsOver, duo)
  const subject = test ? `[Test] ${r.subject}` : r.subject
  await sendMail({ to: recipients(settings), subject, text: r.text, html: r.html })
  await setJson('lastSent', { at: new Date().toISOString(), date, subject })
  return subject
}

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401)
  if (!storeConfigured() || !mailer()) return json({ skipped: 'not-configured' })
  const settings = { ...DEFAULT_SETTINGS, ...(await getJson<ReportSettings>('settings')) }
  if (!settings.enabled || recipients(settings).length === 0) return json({ skipped: 'off' })

  const now = new Date()
  // Only send in the first hours after local midnight (the other cron run lands at 11 pm in winter).
  const hour = hourIn(settings.tz, now)
  if (hour >= 3) return json({ skipped: `local hour ${hour}` })

  const date = shiftDate(dateIn(settings.tz, now), -1)
  if (!(await claim(`sent:${date}`, 3 * 86_400))) return json({ skipped: 'already-sent', date })
  try {
    return json({ sent: await send(settings, date, true, false), date })
  } catch (e) {
    await del(`sent:${date}`)
    console.error('daily email failed', e)
    return json({ error: e instanceof Error ? e.message : 'send-failed' }, 500)
  }
}

export async function POST(request: Request): Promise<Response> {
  const no = denied(request)
  if (no) return no
  if (!storeConfigured()) return json({ error: 'store-not-configured', found: storeEnvNames(), env: process.env.VERCEL_ENV ?? null }, 503)
  if (!mailer()) return json({ error: 'mail-not-configured' }, 503)
  const settings = { ...DEFAULT_SETTINGS, ...(await getJson<ReportSettings>('settings')) }
  if (recipients(settings).length === 0) return json({ error: 'no-recipient' }, 400)
  if (!(await claim('test-lock', 20))) return json({ error: 'slow-down' }, 429)
  try {
    const subject = await send(settings, dateIn(settings.tz, new Date()), false, true)
    return json({ sent: subject })
  } catch (e) {
    console.error('test email failed', e)
    return json({ error: e instanceof Error ? e.message : 'send-failed' }, 502)
  }
}
