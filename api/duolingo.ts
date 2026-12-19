// Chunu's Duolingo streak for the Home card.
//   GET /api/duolingo   { off: true } when no username is saved, else { name, stats, today, state, streak, week }.
//   week: { xp, minutes, real, exact, from } her week so far: from Duolingo's daily history when it answers
//   (real = Duolingo's own lesson time), else from Saathi's baselines (minimum, since `from`). Null if neither.
//   ?fresh=1 skips the 15-minute cache.
import { denied, json } from './_shared.js'
import { duoState, duoWeekBest, getDuo } from './_duo.js'
import { dateIn, DEFAULT_SETTINGS, xpRawMinutes, type ReportSettings } from './_report.js'
import { getJson, storeConfigured } from './_store.js'

export async function GET(request: Request): Promise<Response> {
  const no = denied(request)
  if (no) return no
  if (!storeConfigured()) return json({ error: 'store-not-configured' }, 503)
  const settings = { ...DEFAULT_SETTINGS, ...(await getJson<ReportSettings>('settings')) }
  if (!settings.duoUser) return json({ off: true })
  const fresh = new URL(request.url).searchParams.get('fresh') === '1'
  try {
    const stats = await getDuo(settings.duoUser, fresh, settings.tz)
    const today = dateIn(settings.tz, new Date())
    const w = await duoWeekBest(stats, today, settings.tz, fresh, settings.duoManual)
    const week = w && { ...w, real: w.minutes !== undefined, minutes: w.minutes ?? Math.round(xpRawMinutes(w.xp, settings.xpPerMin)) }
    return json({ name: settings.toName || 'Chunu', stats, today, ...duoState(stats, today), week })
  } catch (e) {
    const code = e instanceof Error ? e.message : 'duo-failed'
    console.warn('duolingo unavailable', code)
    return json({ error: code.startsWith('duo-') ? code : 'duo-unreachable', name: settings.toName || 'Chunu' }, 502)
  }
}
