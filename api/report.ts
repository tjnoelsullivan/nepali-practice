// Sends the daily progress email.
//   GET  /api/report         Vercel Cron, twice a day (see vercel.json). Each run sends only if it is
//                            the time slot chosen in settings, and at most once per day.
//   POST /api/report?test=1  "Send a test email now" from Library > Settings.
import { denied, json } from './_shared.js'
import { mailer, sendMail } from './_mail.js'
import { buildReport, dateIn, DEFAULT_SETTINGS, shiftDate, type ReportSettings, type Snapshot } from './_report.js'
import { duoLine, getDuo } from './_duo.js'
import { claim, del, getJson, setJson, storeConfigured, storeEnvNames } from './_store.js'

async function send(settings: ReportSettings, date: string, dayIsOver: boolean, test: boolean) {
  const snap = await getJson<Snapshot>('snapshot')
  // Her Duolingo line is a bonus: if Duolingo is down or blocks us, the email goes out without it.
  let duo: string | null = null
  if (settings.duoUser) {
    try {
      duo = duoLine(await getDuo(settings.duoUser, true), date, dayIsOver)
    } catch (e) {
      console.warn('duolingo unavailable', e)
    }
  }
  const r = buildReport(settings, snap, date, dayIsOver, duo)
  const subject = test ? `[Test] ${r.subject}` : r.subject
  await sendMail({ to: settings.to, subject, text: r.text, html: r.html })
  await setJson('lastSent', { at: new Date().toISOString(), date, subject })
  return subject
}

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401)
  if (!storeConfigured() || !mailer()) return json({ skipped: 'not-configured' })
  const settings = { ...DEFAULT_SETTINGS, ...(await getJson<ReportSettings>('settings')) }
  if (!settings.enabled || !settings.to) return json({ skipped: 'off' })

  const now = new Date()
  // Vercel runs the morning job at 12:00 UTC and the evening job at 02:00 UTC (each may be up to 59 min late).
  const schedule = request.headers.get('x-vercel-cron-schedule')
  const h = now.getUTCHours()
  const slot = schedule ? (schedule.startsWith('0 12') ? 'morning' : 'evening') : h >= 10 && h < 18 ? 'morning' : 'evening'
  if (slot !== settings.slot) return json({ skipped: `slot ${slot}` })

  const today = dateIn(settings.tz, now)
  const date = slot === 'morning' ? shiftDate(today, -1) : today
  if (!(await claim(`sent:${date}`, 3 * 86_400))) return json({ skipped: 'already-sent', date })
  try {
    return json({ sent: await send(settings, date, slot === 'morning', false), date })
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
  if (!settings.to) return json({ error: 'no-recipient' }, 400)
  if (!(await claim('test-lock', 20))) return json({ error: 'slow-down' }, 429)
  try {
    const subject = await send(settings, dateIn(settings.tz, new Date()), false, true)
    return json({ sent: subject })
  } catch (e) {
    console.error('test email failed', e)
    return json({ error: e instanceof Error ? e.message : 'send-failed' }, 502)
  }
}
