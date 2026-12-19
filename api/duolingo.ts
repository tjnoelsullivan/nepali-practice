// Chunu's Duolingo streak for the Home card.
//   GET /api/duolingo   { off: true } when no username is saved, else { name, stats, today, state, streak, week }.
//   week: { xp, minutes, exact, from } her XP since Monday (or the first day of the week Saathi saw), or null.
//   ?fresh=1 skips the 15-minute cache.
import { denied, json } from './_shared.js'
import { duoState, duoWeek, getDuo } from './_duo.js'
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
    const w = await duoWeek(stats.username, today, stats.totalXp).catch(() => null)
    const week = w && { ...w, minutes: Math.round(xpRawMinutes(w.xp, settings.xpPerMin)) }
    return json({ name: settings.toName || 'Chunu', stats, today, ...duoState(stats, today), week })
  } catch (e) {
    const code = e instanceof Error ? e.message : 'duo-failed'
    console.warn('duolingo unavailable', code)
    return json({ error: code.startsWith('duo-') ? code : 'duo-unreachable', name: settings.toName || 'Chunu' }, 502)
  }
}
