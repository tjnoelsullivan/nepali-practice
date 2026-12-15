import { useEffect, useMemo, useRef, useState } from 'react'
import { db, recordFormDrill } from '../db'
import { formMatches, rateForms, type Drill, type VerbForm } from '../core/conjugation'
import { sentenceNepali } from '../core/types'
import { playSound } from '../fx'
import { useVoiceSettings } from '../voice/settings'
import { speak, stopSpeaking } from '../voice/tts'

export type DrillResult = { correct: boolean }

const TITLES: Record<Drill['kind'], string> = {
  match: 'Match the verb forms',
  cloze: 'Fill in the verb',
  'recall-np': 'Say the verb form',
  'recall-en': 'What does this form mean?',
}

/** One conjugation drill. Saves the result, then calls onDone when you tap Continue. */
export function ConjugationDrill({ drill, onDone }: { drill: Drill; onDone: (r: DrillResult) => void }) {
  const voice = useVoiceSettings()
  const [result, setResult] = useState<null | { right: VerbForm[]; missed: VerbForm[] }>(null)
  const [saving, setSaving] = useState(false)
  const continueRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (result) continueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [result])

  const say = (f: VerbForm) => {
    if (voice.autoplay && f.dev) speak(f.dev).catch(() => {})
  }
  useEffect(() => () => stopSpeaking(), [])

  const finish = (right: VerbForm[], missed: VerbForm[]) => {
    setResult({ right, missed })
    playSound(missed.length ? 'wrong' : 'correct')
  }

  const next = async () => {
    if (!result || saving) return
    setSaving(true)
    stopSpeaking()
    await recordFormDrill(db, rateForms(result.right, result.missed))
    onDone({ correct: result.missed.length === 0 })
  }

  return (
    <>
      <section className={'card prompt-card verb-drill' + (result ? (result.missed.length ? ' bad' : ' good') : '')}>
        <div className="chip-row">
          <span className="chip verb-chip">Verb drill</span>
          <span className="chip">{TITLES[drill.kind]}</span>
        </div>
        {drill.kind === 'match' && <Match pairs={drill.pairs} onDone={finish} say={say} />}
        {drill.kind === 'cloze' && <Cloze drill={drill} onDone={finish} say={say} />}
        {drill.kind === 'recall-en' && <PickEnglish drill={drill} onDone={finish} say={say} />}
        {drill.kind === 'recall-np' && <TypeNepali form={drill.form} onDone={finish} say={say} />}
        {result && (
          <div className="btn-row" ref={continueRef}>
            <button className="cta small-cta" onClick={() => void next()} disabled={saving}>
              Continue <Arrow />
            </button>
          </div>
        )}
      </section>
    </>
  )
}

type Done = (right: VerbForm[], missed: VerbForm[]) => void
type Say = (f: VerbForm) => void

function VerbHint({ form }: { form: VerbForm }) {
  return (
    <p className="verb-hint">
      <strong>{form.verbNp}</strong> <span>{form.verbEn}</span>
    </p>
  )
}

/** Tap a Nepali form, then its English meaning. A wrong pair flashes red and both forms come back sooner. */
function Match({ pairs, onDone, say }: { pairs: VerbForm[]; onDone: Done; say: Say }) {
  const left = useMemo(() => [...pairs].sort((a, b) => a.np.localeCompare(b.np)), [pairs])
  const right = useMemo(() => [...pairs].sort((a, b) => a.en.localeCompare(b.en)), [pairs])
  const [np, setNp] = useState<string | null>(null)
  const [en, setEn] = useState<string | null>(null)
  const [matched, setMatched] = useState<Set<string>>(new Set())
  const [missed, setMissed] = useState<Set<string>>(new Set())
  const [flash, setFlash] = useState<[string, string] | null>(null)

  useEffect(() => {
    if (!np || !en) return
    if (np === en) {
      const m = new Set(matched).add(np)
      setMatched(m)
      say(pairs.find((p) => p.key === np)!)
      if (m.size === pairs.length) {
        onDone(
          pairs.filter((p) => !missed.has(p.key)),
          pairs.filter((p) => missed.has(p.key)),
        )
      } else playSound('correct')
    } else {
      setMissed(new Set(missed).add(np).add(en))
      setFlash([np, en])
      playSound('wrong')
      setTimeout(() => setFlash(null), 600)
    }
    setNp(null)
    setEn(null)
  }, [np, en])

  const cls = (key: string, picked: string | null) =>
    'match-tile' +
    (matched.has(key) ? ' done' : '') +
    (picked === key ? ' picked' : '') +
    (flash?.includes(key) ? ' oops' : '')

  return (
    <>
      <p className="muted small">Tap a Nepali form, then its meaning.</p>
      <div className="match-grid">
        <div className="match-col">
          {left.map((f) => (
            <button key={f.key} className={cls(f.key, np) + ' np'} disabled={matched.has(f.key)} onClick={() => setNp(f.key)}>
              {f.np}
            </button>
          ))}
        </div>
        <div className="match-col">
          {right.map((f) => (
            <button key={f.key} className={cls(f.key, en)} disabled={matched.has(f.key)} onClick={() => setEn(f.key)}>
              {f.en}
            </button>
          ))}
        </div>
      </div>
      {matched.size === pairs.length && (
        <p className="small center">{missed.size ? `All matched. ${missed.size} will come back sooner.` : 'All matched, no mistakes!'}</p>
      )}
    </>
  )
}

/** The sentence with its verb blanked out; pick the right form of the same verb. */
function Cloze({ drill, onDone, say }: { drill: Extract<Drill, { kind: 'cloze' }>; onDone: Done; say: Say }) {
  const { form, sentence, options } = drill
  const [picked, setPicked] = useState<VerbForm | null>(null)
  const pick = (o: VerbForm) => {
    if (picked) return
    setPicked(o)
    say(form)
    onDone(o.key === form.key ? [form] : [], o.key === form.key ? [] : [form, o])
  }
  return (
    <>
      <p className="prompt cloze-en">{sentence.en}</p>
      <p className="cloze-line">
        {sentence.chunks.map((c, i) => {
          const space = i < sentence.chunks.length - 1 && sentence.chunks[i + 1].en ? ' ' : ''
          if (i !== drill.form.chunkIndex) return <span key={i}>{c.np + space}</span>
          return (
            <span key={i}>
              <span className={'blank' + (picked ? ' filled' : '')}>{picked ? c.np : ' '.repeat(8)}</span>
              {space}
            </span>
          )
        })}
      </p>
      <VerbHint form={form} />
      <div className="choice-list">
        {options.map((o) => (
          <button
            key={o.key}
            className={'choice' + (picked ? (o.key === form.key ? ' right' : o.key === picked.key ? ' wrong' : ' dim') : '')}
            onClick={() => pick(o)}
          >
            <strong>{o.np}</strong>
            {picked && <span>{o.en}</span>}
          </button>
        ))}
      </div>
    </>
  )
}

/** Recognition for forms you haven't drilled yet: see (and hear) the form, pick its meaning. */
function PickEnglish({ drill, onDone, say }: { drill: Extract<Drill, { kind: 'recall-en' }>; onDone: Done; say: Say }) {
  const { form, options } = drill
  const [picked, setPicked] = useState<VerbForm | null>(null)
  useEffect(() => say(form), [])
  const pick = (o: VerbForm) => {
    if (picked) return
    setPicked(o)
    onDone(o.key === form.key ? [form] : [], o.key === form.key ? [] : [form, o])
  }
  return (
    <>
      <p className="prompt verb-form">{form.np}</p>
      <VerbHint form={form} />
      <div className="choice-list">
        {options.map((o) => (
          <button
            key={o.key}
            className={'choice' + (picked ? (o.key === form.key ? ' right' : o.key === picked.key ? ' wrong' : ' dim') : '')}
            onClick={() => pick(o)}
          >
            <strong>{o.en}</strong>
            {picked && <span>{o.np}</span>}
          </button>
        ))}
      </div>
      {picked && <Example form={form} />}
    </>
  )
}

/** Hardest step: from the meaning and the dictionary form, type the conjugated form. */
function TypeNepali({ form, onDone, say }: { form: VerbForm; onDone: Done; say: Say }) {
  const [answer, setAnswer] = useState('')
  const [checked, setChecked] = useState<null | boolean>(null)
  const check = (gaveUp = false) => {
    const ok = !gaveUp && formMatches(form, answer)
    setChecked(ok)
    say(form)
    onDone(ok ? [form] : [], ok ? [] : [form])
  }
  return (
    <>
      <p className="prompt">{form.en}</p>
      <VerbHint form={form} />
      {checked === null ? (
        <>
          <form
            className="answer"
            onSubmit={(e) => {
              e.preventDefault()
              if (answer.trim()) check()
            }}
          >
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Type the verb form"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
            />
            <button type="submit" disabled={!answer.trim()}>
              Check
            </button>
          </form>
          <button className="ghost center-btn" onClick={() => check(true)}>
            I don't know
          </button>
        </>
      ) : (
        <div className={'feedback-inline ' + (checked ? 'good' : 'bad')}>
          <p className="eyebrow">{checked ? 'Correct' : 'Here it is'}</p>
          <p className="nepali">{form.np}</p>
          {!checked && answer && <p className="muted small">You wrote: {answer}</p>}
          <Example form={form} />
        </div>
      )}
    </>
  )
}

/** The verified sentence the form came from. */
function Example({ form }: { form: VerbForm }) {
  const [text, setText] = useState<{ np: string; en: string } | null>(null)
  useEffect(() => {
    void db.sentences.get(form.sentenceId).then((s) => s && setText({ np: sentenceNepali(s), en: s.en }))
  }, [form.sentenceId])
  if (!text) return null
  return (
    <p className="muted small example">
      From your lessons: <em>{text.np}</em> ({text.en})
    </p>
  )
}

function Arrow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}
