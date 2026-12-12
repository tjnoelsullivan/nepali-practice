import { useEffect, useState } from 'react'
import { setPrefs } from '../core/prefs'
import { syncProgress } from '../core/sync'
import { api, ApiError } from '../voice/api'

type Settings = { enabled: boolean; to: string; toName: string; learner: string; slot: 'morning' | 'evening'; duoUser: string }
type Status = {
  settings: Settings
  mail: boolean
  syncedAt: string | null
  lastSent: { at: string; date: string; subject: string } | null
}

function explain(e: unknown): string {
  if (!navigator.onLine) return 'You are offline.'
  if (e instanceof ApiError) {
    if (e.code === 'access-code') return 'Enter your access code below first.'
    if (e.code === 'store-not-configured') {
      const found = Array.isArray(e.detail.found) ? (e.detail.found as string[]) : []
      const env = String(e.detail.env ?? 'this')
      return found.length
        ? `Email storage isn’t set up yet (Upstash Redis). The server sees ${found.join(', ')}, but no REST URL and token.`
        : `Email storage isn’t set up yet (Upstash Redis). This ${env} deployment has no storage settings: connect the store to ${env}, then redeploy.`
    }
    if (e.code === 'mail-not-configured') return 'Sending isn’t set up in Vercel yet (Gmail or Resend).'
    if (e.code === 'access-code-required') return 'Set APP_ACCESS_CODE in Vercel before choosing who gets the email.'
    if (e.code === 'bad-duo-user') return 'That Duolingo username doesn’t look right.'
    if (e.code === 'bad-email') return 'That email address doesn’t look right.'
    if (e.code === 'no-recipient') return 'Save an email address first.'
    if (e.code === 'slow-down') return 'Just sent one. Wait a few seconds.'
    if (e.status === 404) return 'Needs the deployed app.'
    return `Server error (${e.code}).`
  }
  return 'Could not reach the server.'
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })

export function DailyEmail() {
  const [s, setS] = useState<Settings | null>(null)
  const [info, setInfo] = useState<Omit<Status, 'settings'> | null>(null)
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = (st: Status) => {
    setS(st.settings)
    setInfo({ mail: st.mail, syncedAt: st.syncedAt, lastSent: st.lastSent })
    setPrefs({ dailyEmail: st.settings.enabled && !!st.settings.to })
  }

  useEffect(() => {
    api('/api/progress')
      .then((r) => r.json())
      .then(apply)
      .catch((e) => {
        setS({ enabled: false, to: '', toName: 'Chunu', learner: 'TJ', slot: 'evening', duoUser: '' })
        setMsg(explain(e))
      })
  }, [])

  if (!s) return null
  const edit = (patch: Partial<Settings>) => {
    setS({ ...s, ...patch })
    setDirty(true)
    setMsg('')
  }

  const save = async (): Promise<boolean> => {
    setBusy(true)
    setMsg('')
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      const r = await api('/api/progress', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings: { ...s, tz } }),
      })
      apply(await r.json())
      setDirty(false)
      // Send today's totals right away so the first email has them.
      await syncProgress({ urgent: true, force: true })
      const st = await (await api('/api/progress')).json()
      apply(st)
      setMsg('Saved.')
      return true
    } catch (e) {
      setMsg(explain(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    if (dirty && !(await save())) return
    setBusy(true)
    try {
      await syncProgress({ urgent: true, force: true })
      await api('/api/report?test=1', { method: 'POST' })
      setMsg(`Test email sent to ${s.to}.`)
    } catch (e) {
      setMsg(explain(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card settings">
      <h2>Daily email</h2>
      <p className="muted small">Emails {s.toName || 'Chunu'} how your practice went each day, including the days you skip.</p>

      <label className="setting">
        <span>
          Send daily email
          <small className="muted">{s.slot === 'morning' ? 'Mornings, about yesterday' : 'Evenings, about today'}</small>
        </span>
        <input type="checkbox" className="toggle" checked={s.enabled} onChange={(e) => edit({ enabled: e.target.checked })} />
      </label>

      <div className="setting code">
        <span>
          Send to
          <small className="muted">Email address</small>
        </span>
        <div className="answer">
          <input
            type="email"
            inputMode="email"
            autoCapitalize="off"
            autoCorrect="off"
            value={s.to}
            onChange={(e) => edit({ to: e.target.value })}
            placeholder="name@example.com"
          />
        </div>
      </div>

      <div className="setting">
        <span>
          Their name
          <small className="muted">For the greeting</small>
        </span>
        <div className="answer narrow">
          <input value={s.toName} onChange={(e) => edit({ toName: e.target.value })} placeholder="Chunu" />
        </div>
      </div>

      <div className="setting">
        <span>
          When
          <small className="muted">{s.slot === 'morning' ? 'Around 7 to 8 am' : 'Around 9 to 10 pm'}</small>
        </span>
        <div className="segmented small-seg">
          <button className={s.slot === 'morning' ? 'on' : ''} onClick={() => edit({ slot: 'morning' })}>
            Morning
          </button>
          <button className={s.slot === 'evening' ? 'on' : ''} onClick={() => edit({ slot: 'evening' })}>
            Evening
          </button>
        </div>
      </div>

      <div className="setting">
        <span>
          Their Duolingo
          <small className="muted">Username, to show their streak on Home and in the email</small>
        </span>
        <div className="answer narrow">
          <input
            autoCapitalize="off"
            autoCorrect="off"
            value={s.duoUser ?? ''}
            onChange={(e) => edit({ duoUser: e.target.value })}
            placeholder="optional"
          />
        </div>
      </div>

      <div className="btn-row">
        <button className="cta small-cta" disabled={busy || !dirty} onClick={() => void save()}>
          {dirty ? 'Save' : 'Saved'}
        </button>
        <button className="ghost" disabled={busy || !s.to} onClick={() => void test()}>
          Send a test email
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
      {info && (
        <p className="muted small">
          {!info.mail && 'Sending isn’t set up in Vercel yet. '}
          {info.syncedAt ? `Last synced ${when(info.syncedAt)}. ` : ''}
          {info.lastSent ? `Last email ${when(info.lastSent.at)}.` : ''}
        </p>
      )}
    </section>
  )
}
