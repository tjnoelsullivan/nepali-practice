import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { createEmptyCard, type Card } from 'ts-fsrs'
import deck from '../../content/deck.json'
import { buildDrills, formMatches, mixIn, verbForms, type VerbForm } from '../conjugation'
import { review, Rating } from '../schedule'
import { loadFormCards, recordFormDrill, SaathiDB } from '../../db'
import type { Item, Sentence } from '../types'

const items = new Map((deck.items as Item[]).map((i) => [i.id, i]))
const sentences = deck.sentences as Sentence[]
const byId = new Map(sentences.map((s) => [s.id, s]))
const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

describe('verb forms', () => {
  const forms = verbForms(sentences, items)
  const keys = new Set(forms.map((f) => f.np))

  it('pulls conjugated forms from verified sentences only', () => {
    expect(keys.has('khaanchhau')).toBe(true)
    expect(keys.has('kinchhu')).toBe(true)
    expect(keys.has('chhu')).toBe(true)
    const verifiedIds = new Set(sentences.filter((s) => s.verified).map((s) => s.id))
    expect(forms.every((f) => verifiedIds.has(f.sentenceId))).toBe(true)
    // Only in the unverified family sentences:
    expect(keys.has('khaayau')).toBe(false)
  })

  it('skips nouns that belong to compound verbs', () => {
    expect(keys.has('kuraa')).toBe(false)
    expect(keys.has('safaa')).toBe(false)
    expect(keys.has('garin')).toBe(true)
  })

  it('keeps only forms from sentences you have seen', () => {
    const seen = verbForms(sentences, items, (id) => id === 'tutor:i-just-ate')
    expect(seen.map((f) => f.np)).toEqual(['khaae'])
  })

  it('drops sentences that are left out (paused lessons)', () => {
    const without = verbForms(sentences.filter((s) => !s.chunks.some((c) => c.np === 'khaanchhau')), items)
    expect(without.some((f) => f.np === 'khaanchhau')).toBe(false)
  })
})

describe('drills', () => {
  const forms = verbForms(sentences, items)
  const now = new Date('2026-12-15T12:00:00Z')

  it('rotates match, fill-in and recall, with no clashing pairs', () => {
    const drills = buildDrills(forms, byId, new Map(), now, { random: seeded(3) })
    expect(drills.map((d) => d.kind)).toEqual(['match', 'cloze', 'recall-en'])
    const m = drills[0]
    if (m.kind !== 'match') throw new Error()
    expect(m.pairs).toHaveLength(4)
    expect(new Set(m.pairs.map((p) => p.en.toLowerCase())).size).toBe(4)
    const c = drills[1]
    if (c.kind !== 'cloze') throw new Error()
    expect(c.options.length).toBeGreaterThanOrEqual(3)
    expect(c.options.every((o) => o.verbId === c.form.verbId)).toBe(true)
    expect(c.options.filter((o) => o.key === c.form.key)).toHaveLength(1)
  })

  it('types the Nepali only for forms drilled before, and skips forms not due', () => {
    const cards = new Map<string, Card>()
    const past = new Date(now.getTime() - 30 * 86400_000)
    for (const f of forms) cards.set(f.key, review(createEmptyCard(past), Rating.Good, past))
    // Not due: nothing to drill.
    const far = new Map([...cards].map(([k, c]) => [k, { ...c, due: new Date(now.getTime() + 86400_000) }]))
    expect(buildDrills(forms, byId, far, now)).toEqual([])
    const drills = buildDrills(forms, byId, cards, now, { random: seeded(5) })
    expect(drills.map((d) => d.kind)).toContain('recall-np')
  })

  it('needs at least 4 forms', () => {
    expect(buildDrills(forms.slice(0, 3), byId, new Map(), now)).toEqual([])
  })

  it('is strict about endings but loose about spelling', () => {
    const f = { np: 'khaanchhau' } as VerbForm
    expect(formMatches(f, 'khanchau')).toBe(true)
    expect(formMatches(f, 'Khaanchhau ')).toBe(true)
    expect(formMatches(f, 'khaanchhu')).toBe(false)
    expect(formMatches({ np: 'khaadai chhu' } as VerbForm, 'khaadaichhu')).toBe(true)
  })

  it('mixes drills between sentences', () => {
    const q = Array.from({ length: 10 }, (_, i) => ({ sentenceId: 's' + i, direction: 'np-en' as const }))
    const drills = buildDrills(forms, byId, new Map(), now, { random: seeded(3) })
    const steps = mixIn(q, drills)
    expect(steps).toHaveLength(13)
    expect(steps[0].kind).toBe('sentence')
    expect(steps.at(-1)!.kind).toBe('sentence')
    expect(steps.filter((s) => s.kind === 'drill')).toHaveLength(3)
  })
})

describe('form cards', () => {
  it('saves a card per form and counts the answer', async () => {
    const d = new SaathiDB('conj1')
    await recordFormDrill(d, new Map([['f:kinchhu', Rating.Good]]), new Date('2026-12-15T12:00:00Z'))
    const cards = await loadFormCards(d)
    expect(cards.get('f:kinchhu')!.reps).toBe(1)
    expect(cards.get('f:kinchhu')!.due).toBeInstanceOf(Date)
    expect((await d.days.get('2026-12-15'))?.answers).toBe(1)
  })
})
