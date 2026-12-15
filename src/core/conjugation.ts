// Verb conjugation drills: matching, fill-in-the-blank, and recall in both directions.
// Every form comes from a verified sentence you've already practiced, so nothing here is
// generated or guessed. Each form gets its own spaced-repetition card ("f:<form>").
import type { Card, Grade } from 'ts-fsrs'
import { isDue, isKnown, Rating } from './schedule'
import { loosen, normalize } from './grade'
import type { Item, Sentence } from './types'
import type { SessionItem } from './session'

export type VerbForm = {
  /** Card id, e.g. "f:khaanchhau". */
  key: string
  /** The conjugated form, lowercase, as it appears in the sentence. */
  np: string
  /** Its English gloss from the sentence, e.g. "eat (timi)". */
  en: string
  /** Devanagari for the voice (never displayed). */
  dev?: string
  verbId: string
  /** Dictionary form and meaning, e.g. "khaanu" / "to eat". */
  verbNp: string
  verbEn: string
  /** Where it was seen. */
  sentenceId: string
  chunkIndex: number
}

export type Drill =
  | { kind: 'match'; pairs: VerbForm[] }
  | { kind: 'cloze'; form: VerbForm; sentence: Sentence; options: VerbForm[] }
  | { kind: 'recall-np'; form: VerbForm }
  | { kind: 'recall-en'; form: VerbForm; options: VerbForm[] }

/** "to be" (chhu / chha / chhan) is a conjugation too, though its item isn't a -nu verb. */
const EXTRA_VERBS = new Set(['w:chha'])

export function isVerbItem(i: Item | undefined): boolean {
  if (!i || i.kind !== 'word') return false
  if (EXTRA_VERBS.has(i.id)) return true
  return /^to /i.test(i.en.trim()) || /nu$/.test(i.np.split('/')[0].trim())
}

/**
 * Conjugated verb forms from sentences that are verified (tutor slides) and that you've seen
 * in practice at least once. Pass only sentences in practice, so paused lessons and skipped
 * sentences stay out. One entry per distinct form; the first sentence it appears in is kept.
 */
export function verbForms(
  sentences: Sentence[],
  items: Map<string, Item>,
  seen?: (sentenceId: string) => boolean,
): VerbForm[] {
  const out = new Map<string, VerbForm>()
  for (const s of sentences) {
    if (!s.verified) continue
    if (seen && !seen(s.id)) continue
    s.chunks.forEach((c, chunkIndex) => {
      if (!c.en) return
      const verb = c.items.map((id) => items.get(id)).find(isVerbItem)
      if (!verb) return
      const np = normalize(c.np)
      if (!np) return
      // "kuraa" in "kuraa garin" belongs to the verb "kuraa garnu" but isn't itself a conjugation.
      const verbWords = normalize(verb.np.split('/')[0]).split(' ')
      if (verbWords.length > 1 && verbWords.slice(0, -1).includes(np)) return
      const key = 'f:' + np
      if (out.has(key)) return
      out.set(key, {
        key,
        np,
        en: c.en.trim(),
        dev: c.dev,
        verbId: verb.id,
        verbNp: verb.np.split('/')[0].trim(),
        verbEn: verb.en.trim(),
        sentenceId: s.id,
        chunkIndex,
      })
    })
  }
  return [...out.values()]
}

const sameEn = (a: VerbForm, b: VerbForm) => normalize(a.en) === normalize(b.en)

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Add forms to `picked` (up to n), skipping any whose Nepali or English clashes with one already there. */
function fill(picked: VerbForm[], from: VerbForm[], n: number) {
  for (const f of from) {
    if (picked.length >= n) break
    if (picked.some((p) => p.key === f.key || sameEn(p, f))) continue
    picked.push(f)
  }
  return picked
}

export type DrillOptions = {
  count?: number
  /** Most never-drilled forms brought in per session. */
  maxNew?: number
  random?: () => number
}

/**
 * Pick conjugation drills for one session.
 * Forms that are due come first (most overdue first), then a few new ones; forms not due yet
 * only fill in as extra pairs or answer choices. Drills rotate through:
 * matching grid -> fill in the blank -> type the Nepali (or pick the English for new forms).
 */
export function buildDrills(
  forms: VerbForm[],
  sentences: Map<string, Sentence>,
  cards: Map<string, Card>,
  now: Date,
  opts: DrillOptions = {},
): Drill[] {
  const count = opts.count ?? 3
  const maxNew = opts.maxNew ?? 6
  const rand = opts.random ?? Math.random
  if (forms.length < 4 || count <= 0) return []

  const jitter = new Map(forms.map((f) => [f.key, rand()]))
  const due = forms
    .filter((f) => isDue(cards.get(f.key), now))
    .sort((a, b) => +new Date(cards.get(a.key)!.due) - +new Date(cards.get(b.key)!.due))
  const fresh = shuffle(forms.filter((f) => !isKnown(cards.get(f.key))), rand).slice(0, maxNew)
  const rest = forms
    .filter((f) => isKnown(cards.get(f.key)) && !isDue(cards.get(f.key), now))
    .sort((a, b) => jitter.get(a.key)! - jitter.get(b.key)!)
  const targets = [...due, ...fresh]
  const used = new Set<string>()
  const nextTarget = (ok: (f: VerbForm) => boolean = () => true) => {
    const f = targets.find((t) => !used.has(t.key) && ok(t))
    if (f) used.add(f.key)
    return f
  }
  const byVerb = new Map<string, VerbForm[]>()
  for (const f of forms) byVerb.set(f.verbId, [...(byVerb.get(f.verbId) ?? []), f])
  const siblings = (f: VerbForm) =>
    shuffle((byVerb.get(f.verbId) ?? []).filter((x) => x.key !== f.key && !sameEn(x, f)), rand)
  const others = (f: VerbForm) => shuffle(forms.filter((x) => x.verbId !== f.verbId), rand)

  const match = (): Drill | null => {
    const first = nextTarget()
    if (!first) return null
    // Same verb first, so the grid is about telling the endings apart.
    const pairs = fill([first], siblings(first), 4)
    fill(pairs, targets.filter((t) => !used.has(t.key)), 4)
    fill(pairs, [...rest, ...others(first)], 4)
    if (pairs.length < 4) return null
    for (const p of pairs) used.add(p.key)
    return { kind: 'match', pairs: shuffle(pairs, rand) }
  }

  const cloze = (): Drill | null => {
    const form = nextTarget((f) => siblings(f).length >= 2 && sentences.has(f.sentenceId))
    if (!form) return null
    const options = shuffle(fill([form], siblings(form), 4), rand)
    return { kind: 'cloze', form, sentence: sentences.get(form.sentenceId)!, options }
  }

  const recall = (): Drill | null => {
    // Typing from memory is the hardest step, so it's for forms you've drilled before.
    const known = nextTarget((f) => isKnown(cards.get(f.key)))
    if (known) return { kind: 'recall-np', form: known }
    const form = nextTarget()
    if (!form) return null
    const options = shuffle(fill(fill([form], siblings(form), 4), others(form), 4), rand)
    return { kind: 'recall-en', form, options }
  }

  const out: Drill[] = []
  const order = [match, cloze, recall]
  let misses = 0
  for (let i = 0; out.length < count && misses < order.length; i++) {
    const d = order[i % order.length]()
    if (d) {
      out.push(d)
      misses = 0
    } else misses++
  }
  return out
}

/**
 * Typed answer for "type the Nepali". Loose about long vowels and chh/ch, but strict about
 * the ending, so "khaanchhu" for "khaanchhau" is wrong.
 */
export function formMatches(form: VerbForm, typed: string): boolean {
  const squash = (s: string) => loosen(normalize(s)).replace(/ /g, '')
  return !!typed.trim() && squash(form.np) === squash(typed)
}

/** Good for each form answered right first time, Again for any you missed. */
export function rateForms(right: VerbForm[], missed: VerbForm[]): Map<string, Grade> {
  const out = new Map<string, Grade>()
  for (const f of right) out.set(f.key, Rating.Good)
  for (const f of missed) out.set(f.key, Rating.Again)
  return out
}

/** A session step: a sentence to translate, or a verb conjugation drill mixed in between. */
export type Step = { kind: 'sentence'; item: SessionItem } | { kind: 'drill'; drill: Drill }

/** Put a verb drill after every few sentences, so they're part of the normal rotation. */
export function mixIn(sentences: SessionItem[], drills: Drill[]): Step[] {
  const out: Step[] = []
  const every = drills.length ? Math.max(2, Math.floor(sentences.length / (drills.length + 1))) : Infinity
  let d = 0
  sentences.forEach((item, i) => {
    out.push({ kind: 'sentence', item })
    if ((i + 1) % every === 0 && d < drills.length && i < sentences.length - 1) out.push({ kind: 'drill', drill: drills[d++] })
  })
  while (d < drills.length) out.push({ kind: 'drill', drill: drills[d++] })
  return out
}

