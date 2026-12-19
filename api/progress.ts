// The app syncs its daily totals here (they otherwise live only on the phone), and saves the
// daily-email settings. GET returns the settings and email status for Library > Settings.
//   POST /api/progress  { days?: SyncedDay[], goalMs?: number, weekGoalMs?: number, settings?: Partial<ReportSettings> }
import { denied, json } from './_shared.js'
import { mailer } from './_mail.js'
import { DEFAULT_SETTINGS, EMAIL, XP_PACE_CHOICES, type ReportSettings, type Snapshot, type SyncedDay } from './_report.js'
import { DUO_USER } from './_duo.js'
import { getJson, setJson, storeConfigured, storeEnvNames } from './_store.js'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0)
const DAY_MS = 86_400_000

function cleanDays(v: unknown): SyncedDay[] | null {
  if (!Array.isArray(v)) return null
  return v
    .slice(-400)
    .filter((d): d is Record<string, unknown> => !!d && typeof d === 'object' && DATE.test(String((d as { date?: unknown }).date)))
    .map((d) => ({
      date: String(d.date),
      activeMs: num(d.activeMs, DAY_MS),
      answers: num(d.answers, 100_000),
      listenMs: num(d.listenMs, DAY_MS) || undefined,
      goalMs: num(d.goalMs, DAY_MS) || undefined,
      lesson: d.lesson === true || undefined,
    }))
}

function validTz(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

async function status(settings: ReportSettings) {
  const snap = await getJson<Snapshot>('snapshot')
  const lastSent = await getJson<{ at: string; date: string; subject: string }>('lastSent')
  return { ok: true, settings, mail: mailer() !== null, syncedAt: snap?.syncedAt ?? null, lastSent }
}

export async function GET(request: Request): Promise<Response> {
  const no = denied(request)
  if (no) return no
  if (!storeConfigured()) return json({ error: 'store-not-configured', found: storeEnvNames(), env: process.env.VERCEL_ENV ?? null }, 503)
  const settings = { ...DEFAULT_SETTINGS, ...(await getJson<ReportSettings>('settings')) }
  return json(await status(settings))
}

export async function POST(request: Request): Promise<Response> {
  const no = denied(request)
  if (no) return no
  if (!storeConfigured()) return json({ error: 'store-not-configured', found: storeEnvNames(), env: process.env.VERCEL_ENV ?? null }, 503)
  let b: { days?: unknown; goalMs?: unknown; weekGoalMs?: unknown; settings?: Record<string, unknown> }
  try {
    b = await request.json()
  } catch {
    return json({ error: 'bad-request' }, 400)
  }

  const days = cleanDays(b.days)
  if (days) {
    const snap: Snapshot = {
      days,
      goalMs: num(b.goalMs, DAY_MS) || 15 * 60_000,
      weekGoalMs: num(b.weekGoalMs, 7 * DAY_MS) || undefined,
      syncedAt: new Date().toISOString(),
    }
    await setJson('snapshot', snap)
  }

  let settings: ReportSettings = { ...DEFAULT_SETTINGS, ...(await getJson<ReportSettings>('settings')) }
  if (b.settings && typeof b.settings === 'object') {
    const s = b.settings
    const next: ReportSettings = { ...settings }
    if (typeof s.enabled === 'boolean') next.enabled = s.enabled
    if (typeof s.to === 'string') next.to = s.to.trim().slice(0, 200)
    if (typeof s.me === 'string') next.me = s.me.trim().slice(0, 200)
    if (typeof s.toName === 'string') next.toName = s.toName.trim().slice(0, 40)
    if (typeof s.learner === 'string') next.learner = s.learner.trim().slice(0, 40)
    if (s.slot === 'morning' || s.slot === 'evening') next.slot = s.slot
    if (typeof s.tz === 'string' && validTz(s.tz)) next.tz = s.tz
    if (typeof s.xpPerMin === 'number' && XP_PACE_CHOICES.includes(s.xpPerMin)) next.xpPerMin = s.xpPerMin
    if (typeof s.duoUser === 'string') {
      const u = s.duoUser.trim().replace(/^@/, '')
      if (u && !DUO_USER.test(u)) return json({ error: 'bad-duo-user' }, 400)
      next.duoUser = u
    }
    if ((next.to && !EMAIL.test(next.to)) || (next.me && !EMAIL.test(next.me))) return json({ error: 'bad-email' }, 400)
    // Without an access code anyone who finds the app could point these emails at any address.
    if ((next.to !== settings.to || next.me !== settings.me) && !process.env.APP_ACCESS_CODE) return json({ error: 'access-code-required' }, 403)
    settings = next
    await setJson('settings', settings)
  }

  return json(await status(settings))
}
