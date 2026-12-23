import { useState } from 'react'
import { isKnown } from '../core/schedule'
import { LessonImport } from '../components/LessonImport'
import { Recordings } from '../components/Recordings'
import { Backup, TutorCheck } from '../components/Safety'
import { DailyEmail } from '../components/DailyEmail'
import { VoiceSettings } from '../components/VoiceSettings'
import { db, setSentenceSkipped, setSentenceUsefulness, type Usefulness } from '../db'
import { sentenceDevanagari, sentenceNepali } from '../core/types'
import { speak, unlockAudio } from '../voice/tts'
import type { Deck } from '../hooks/useDeck'

export function Library({ deck }: { deck: Deck }) {
  const [tab, setTab] = useState<'sentences' | 'words' | 'skipped'>('sentences')
  const items = [...deck.items.values()].sort((a, b) => a.np.localeCompare(b.np))
  const unverified = deck.allSentences.filter((s) => !s.verified).length
  const skipped = deck.allSentences.filter((s) => deck.skipped.has(s.id))
  const mark = async (id: string, v: Usefulness | null) => {
    await setSentenceUsefulness(db, id, v)
    await deck.refresh()
  }
  // Tap cycles: no mark -> very useful -> not very useful -> no mark.
  const nextMark = (v: Usefulness | undefined): Usefulness | null => (!v ? 'high' : v === 'high' ? 'low' : null)
  const useful = deck.allSentences.filter((s) => deck.usefulness.get(s.id) === 'high').length
  const bringBack = async (id: string) => {
    await setSentenceSkipped(db, id, false)
    await deck.refresh()
  }

  return (
    <>
      <header className="hero compact">
        <p className="eyebrow">Library</p>
        <h1>Your material</h1>
      </header>

      <div className="segmented" role="tablist">
        <button role="tab" aria-selected={tab === 'sentences'} className={tab === 'sentences' ? 'on' : ''} onClick={() => setTab('sentences')}>
          Sentences · {deck.allSentences.length}
        </button>
        <button role="tab" aria-selected={tab === 'words'} className={tab === 'words' ? 'on' : ''} onClick={() => setTab('words')}>
          Words & grammar · {items.length}
        </button>
        {(skipped.length > 0 || tab === 'skipped') && (
          <button role="tab" aria-selected={tab === 'skipped'} className={tab === 'skipped' ? 'on' : ''} onClick={() => setTab('skipped')}>
            Skipped · {skipped.length}
          </button>
        )}
      </div>

      {tab === 'sentences' && (
        <p className="muted small">
          Tap ☆ to mark a sentence you'll use a lot (it comes up more), tap again for "not very useful" (it comes up
          less).{useful > 0 && ` ${useful} marked very useful.`}
        </p>
      )}

      {(unverified > 0 || deck.flagCount > 0) && (
        <p className="muted small">
          {unverified} unverified · {deck.flagCount} flagged for your tutor
        </p>
      )}

      {tab === 'skipped' ? (
        <section className="card list">
          {skipped.length === 0 && <p className="muted">Nothing skipped.</p>}
          {skipped.map((s) => (
            <div key={s.id} className="row">
              <div>
                <div className="row-np">{sentenceNepali(s)}</div>
                <div className="muted small">{s.en}</div>
              </div>
              <button className="ghost tiny" onClick={() => void bringBack(s.id)}>
                Bring back
              </button>
            </div>
          ))}
          <p className="muted small">Skipped sentences don't come up in practice. Bring one back any time.</p>
        </section>
      ) : tab === 'sentences' ? (
        <section className="card list">
          {deck.allSentences.map((s) => (
            <div
              key={s.id}
              className={'row tappable' + (deck.skipped.has(s.id) || deck.paused.has(s.id) ? ' set-aside' : '')}
              onClick={() => {
                unlockAudio()
                speak(sentenceDevanagari(s)).catch(() => {})
              }}
            >
              <div>
                <div className="row-np">{sentenceNepali(s)}</div>
                <div className="muted small">{s.en}</div>
              </div>
              <div className="row-end">
                {deck.skipped.has(s.id) ? (
                  <span className="chip">Skipped</span>
                ) : deck.paused.has(s.id) ? (
                  <span className="chip">Paused</span>
                ) : (
                  !s.verified && <span className="chip warn">Unverified</span>
                )}
                <UseMark
                  value={deck.usefulness.get(s.id)}
                  onTap={() => void mark(s.id, nextMark(deck.usefulness.get(s.id)))}
                />
              </div>
            </div>
          ))}
        </section>
      ) : (
        <section className="card list">
          {items.map((i) => (
            <div key={i.id} className="row">
              <div>
                <div className="row-np">{i.np}</div>
                <div className="muted small">{i.en}</div>
              </div>
              <span className="chip">{i.kind === 'grammar' ? 'grammar' : isKnown(deck.cards.get(i.id)) ? 'learning' : 'new'}</span>
            </div>
          ))}
        </section>
      )}

      <LessonImport deck={deck} />

      <Recordings deck={deck} />

      <TutorCheck deck={deck} />

      <Backup />

      <VoiceSettings />

      <DailyEmail />

      <p className="muted small center">Version 1.5.1 · Tap a sentence to hear it</p>
    </>
  )
}

function UseMark({ value, onTap }: { value: Usefulness | undefined; onTap: () => void }) {
  const label = value === 'high' ? 'Very useful' : value === 'low' ? 'Not very useful' : 'Mark as useful'
  return (
    <button
      className={'use-mark' + (value ? ' ' + value : '')}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        onTap()
      }}
    >
      {value === 'high' ? '★' : value === 'low' ? '↓' : '☆'}
    </button>
  )
}
