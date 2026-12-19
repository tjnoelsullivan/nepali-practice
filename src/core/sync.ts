// Daily progress email: progress lives on the phone, so while the email is on, the app sends its
// daily totals to the server (on launch, every few minutes while open, and when it goes to the
// background). The server emails Chunu from the last totals it received.
import { db } from '../db'
import { api } from '../voice/api'
import { addDays, dayKey } from './activity'
import { getPrefs } from './prefs'
import { flushPending } from './tracker'

let lastSync = 0

/** Send the last 180 days of totals. `urgent` skips the once-a-minute limit (app closing, settings saved). */
export async function syncProgress(opts: { urgent?: boolean; force?: boolean } = {}): Promise<void> {
  if (!opts.force && !getPrefs().dailyEmail) return
  if (!navigator.onLine) return
  if (!opts.urgent && Date.now() - lastSync < 60_000) return
  lastSync = Date.now()
  await flushPending()
  const since = dayKey(addDays(new Date(), -180))
  const days = await db.days.where('date').aboveOrEqual(since).toArray()
  await api('/api/progress', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ days, goalMs: getPrefs().goalMinutes * 60_000, weekGoalMs: getPrefs().weekGoalHours * 3_600_000 }),
    keepalive: !!opts.urgent,
  })
}

let started = false
export function startProgressSync() {
  if (started) return
  started = true
  const quiet = (p: Promise<void>) => p.catch(() => {})
  void quiet(syncProgress())
  setInterval(() => {
    if (document.visibilityState === 'visible') void quiet(syncProgress())
  }, 5 * 60_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void quiet(syncProgress({ urgent: true }))
    else void quiet(syncProgress())
  })
}
