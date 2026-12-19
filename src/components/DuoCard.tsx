import { useEffect, useState } from 'react'
import { api } from '../voice/api'

// Chunu's Duolingo streak on Home, a little mutual accountability. Hidden until a Duolingo
// username is saved in Library > Daily email. Shows the last good answer when offline or when
// Duolingo's unofficial feed is down.

export type Duo = {
  name: string
  today: string
  state: 'done' | 'pending' | 'lost'
  streak: number
  stats: { course: string; totalXp: number; fetchedAt: string }
  /** Her XP and estimated minutes this week. `from` is the first day counted; not exact = a minimum. */
  week?: { xp: number; minutes: number; real?: boolean; exact: boolean; from: string } | null
}

const KEY = 'saathi.duo'

function cached(): Duo | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Duo | null
  } catch {
    return null
  }
}

const localDay = () => new Date().toLocaleDateString('en-CA')

/** Her Duolingo stats (cached for offline), shared by the Duolingo card and the weekly goal on Home. */
export function useDuo(): { duo: Duo | null; stale: boolean } {
  const [duo, setDuo] = useState<Duo | null>(cached)
  const [stale, setStale] = useState(false)

  useEffect(() => {
    api('/api/duolingo')
      .then((r) => r.json())
      .then((d: Duo | { off: true }) => {
        if ('off' in d) {
          localStorage.removeItem(KEY)
          setDuo(null)
          return
        }
        localStorage.setItem(KEY, JSON.stringify(d))
        setDuo(d)
        setStale(false)
      })
      .catch(() => setStale(true))
  }, [])

  return { duo, stale }
}

export function DuoCard({ duo, stale }: { duo: Duo | null; stale: boolean }) {
  if (!duo) return null
  // A cached "done today" from yesterday shouldn't read as today.
  const old = duo.today !== localDay()
  const state = old && duo.state === 'done' ? 'pending' : duo.state
  const lang = duo.stats.course

  return (
    <section className={'card duo' + (state === 'done' ? ' lit' : '')}>
      <div className="duo-icon" aria-hidden="true">
        <svg viewBox="0 0 24 32">
          <path d="M12 1c1 6 9 9 9 18a9 9 0 0 1-18 0c0-5 3-7 4-11 1 3 2 4 3 4 0-4 1-8 2-11z" />
        </svg>
      </div>
      <div className="duo-body">
        <div className="duo-title">
          {duo.name}’s {lang}
        </div>
        <div className="muted small">
          {state === 'lost'
            ? 'No Duolingo streak right now'
            : `${duo.streak}-day Duolingo streak · ${state === 'done' ? 'done today ✓' : 'not yet today'}`}
          {stale || old ? ' · last checked ' + new Date(duo.stats.fetchedAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''}
        </div>
      </div>
      <div className="duo-xp">
        <div className="big">{duo.stats.totalXp.toLocaleString()}</div>
        <div className="label">XP</div>
      </div>
    </section>
  )
}
