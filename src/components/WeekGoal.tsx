import { weekKeys } from '../core/activity'
import type { Duo } from './DuoCard'

// The shared weekly goal on Home: the same number of hours for TJ and Chunu, Monday to Sunday.
// TJ's time is practice plus listening; Chunu's is estimated from Duolingo XP on the server.

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const hours = (min: number) => String(Math.round(min / 6) / 10)

function Row({ name, min, goalMin, note }: { name: string; min: number; goalMin: number; note?: string }) {
  const pct = Math.min(100, Math.round((min / goalMin) * 100))
  const done = min >= goalMin
  return (
    <div className={'wg-row' + (done ? ' done' : '')}>
      <div className="wg-head">
        <span className="wg-name">{name}</span>
        <span className="wg-amount">
          {hours(min)} <small>/ {hours(goalMin)} h</small>
          {done ? ' ✓' : ''}
        </span>
      </div>
      <div className="wg-track" role="img" aria-label={`${name}: ${hours(min)} of ${hours(goalMin)} hours`}>
        <div className="wg-fill" style={{ width: `${pct}%` }} />
      </div>
      {note && <div className="muted small wg-note">{note}</div>}
    </div>
  )
}

export function WeekGoal({ myMs, goalHours, duo, now }: { myMs: number; goalHours: number; duo: Duo | null; now: Date }) {
  const goalMin = goalHours * 60
  const myMin = Math.round(myMs / 60_000)
  const keys = weekKeys(now)
  // Days left including today.
  const left = 7 - ((now.getDay() + 6) % 7)
  // A cached answer from an earlier week doesn't count toward this one.
  const w = duo?.week && duo.week.from >= keys[0] ? duo.week : null
  const herNote = w
    ? [w.real ? 'Duolingo lesson time' : w.exact ? 'estimated from Duolingo XP' : 'at least, estimated from XP', w.from !== keys[0] ? `since ${DAY_NAMES[keys.indexOf(w.from)] ?? w.from}` : '']
        .filter(Boolean)
        .join(' ')
    : ''
  const myLeft = goalMin - myMin
  return (
    <section className="card week-goal">
      <div className="wg-title">
        <h2>Weekly goal</h2>
        <span className="muted small">
          {goalHours} h each · {left} day{left === 1 ? '' : 's'} left
        </span>
      </div>
      <Row name="TJ" min={myMin} goalMin={goalMin} />
      {duo && w && <Row name={duo.name} min={w.minutes} goalMin={goalMin} note={herNote} />}
      <p className="muted small">
        {myLeft <= 0
          ? 'You’ve hit your weekly goal. 🎉'
          : `About ${Math.ceil(myLeft / left)} min a day gets you there by Sunday.`}
      </p>
    </section>
  )
}
