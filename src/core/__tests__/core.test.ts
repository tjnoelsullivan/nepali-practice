import { describe, expect, it } from 'vitest'
import { createEmptyCard } from 'ts-fsrs'
import { gradeEnglish, gradeNepali, tokenMatches } from '../grade'
import { rateAttempt, Rating, review } from '../schedule'
import { buildSession } from '../session'
import type { Sentence } from '../types'

const eaten: Sentence = {
  id: 's1',
  en: 'Have you eaten?',
  enAlts: ['Did you eat?', 'Have you had your meal?'],
  chunks: [
    { np: 'Khana', en: 'food', items: ['w:khana'] },
    { np: 'khanu bhayo', en: 'did you eat (respectful)', items: ['w:khanu', 'g:nu-bhayo'] },
    { np: '?', en: '', items: [] },
  ],
  tags: ['mother-in-law', 'mealtime'],
  source: 'seed',
  verified: true,
}

describe('gradeNepali', () => {
  it('accepts the exact answer, any case and punctuation', () => {
    expect(gradeNepali(eaten, 'khana khanu bhayo').correct).toBe(true)
    expect(gradeNepali(eaten, 'Khana khanu bhayo?!').correct).toBe(true)
  })
  it('tolerates loose romanization', () => {
    expect(tokenMatches('khanu', 'khaanu')).toBe(true)
    expect(tokenMatches('chha', 'cha')).toBe(true)
    expect(tokenMatches('tapaai', 'tapai')).toBe(true)
    expect(gradeNepali(eaten, 'khaana khaanu bhayo').correct).toBe(true)
  })
  it('marks the missing chunk', () => {
    const g = gradeNepali(eaten, 'khana bhayo')
    expect(g.correct).toBe(false)
    expect(g.chunks.map((c) => c.ok)).toEqual([true, false, true])
  })
  it('rejects unrelated short words', () => {
    expect(tokenMatches('ma', 'ta')).toBe(false)
  })
})

describe('gradeEnglish', () => {
  it('accepts alternates and ignores filler words', () => {
    expect(gradeEnglish(eaten, 'have you eaten').correct).toBe(true)
    expect(gradeEnglish(eaten, 'Did you eat').correct).toBe(true)
  })
  it('rejects a different meaning', () => {
    expect(gradeEnglish(eaten, 'are you hungry').correct).toBe(false)
  })
})

describe('rateAttempt', () => {
  it('rates hinted chunks Again and the rest Good', () => {
    const r = rateAttempt({ sentence: eaten, direction: 'en-np', hinted: new Set([0]), correct: true })
    expect(r.get('w:khana')).toBe(Rating.Again)
    expect(r.get('w:khanu')).toBe(Rating.Good)
  })
  it('rates missed chunks Again in en-np', () => {
    const r = rateAttempt({
      sentence: eaten,
      direction: 'en-np',
      hinted: new Set(),
      chunkOk: [true, false, true],
      correct: false,
    })
    expect(r.get('w:khana')).toBe(Rating.Good)
    expect(r.get('g:nu-bhayo')).toBe(Rating.Again)
  })
  it('rates everything Hard on a wrong np-en answer', () => {
    const r = rateAttempt({ sentence: eaten, direction: 'np-en', hinted: new Set(), correct: false })
    expect(r.get('w:khana')).toBe(Rating.Hard)
  })
  it('an Again review comes back sooner than a Good one', () => {
    const now = new Date('2026-12-01T10:00:00Z')
    const again = review(undefined, Rating.Again, now)
    const good = review(undefined, Rating.Good, now)
    expect(new Date(again.due).getTime()).toBeLessThanOrEqual(new Date(good.due).getTime())
  })
})

describe('buildSession', () => {
  const mk = (id: string, items: string[], tags: string[] = []): Sentence => ({
    id,
    en: id,
    chunks: items.map((i) => ({ np: i, en: i, items: [i] })),
    tags,
    source: 'seed',
    verified: false,
  })
  const now = new Date('2026-12-01T10:00:00Z')
  const rand = () => 0.5

  it('prefers sentences covering due items', () => {
    const due = { ...createEmptyCard(now), state: 2, due: new Date('2026-11-30T00:00:00Z') }
    const cards = new Map([['a', due]])
    const s = buildSession([mk('x', ['b']), mk('y', ['a'])], cards, now, { size: 1, random: rand })
    expect(s[0].sentenceId).toBe('y')
  })
  it("doesn't let sentences you keep missing take over a session", () => {
    const due = { ...createEmptyCard(now), state: 2, due: new Date('2026-11-30T00:00:00Z') }
    const longItems = ['a', 'b', 'c', 'd', 'e', 'f']
    const cards = new Map(longItems.map((i) => [i, due]))
    for (const i of ['p', 'q', 'r', 's']) cards.set(i, due)
    const sents = [
      mk('long1', longItems),
      mk('long2', longItems),
      mk('long3', longItems),
      mk('short1', ['p']),
      mk('short2', ['q']),
      mk('short3', ['r']),
    ]
    const stats = new Map(['long1', 'long2', 'long3'].map((id) => [id, { seen: 6, correct: 1 }]))
    const s = buildSession(sents, cards, now, { size: 3, random: rand, stats })
    expect(s.map((x) => x.sentenceId).sort()).toEqual(['short1', 'short2', 'short3'])
    const all = buildSession(sents, cards, now, { size: 10, random: rand, stats })
    expect(all.filter((x) => x.sentenceId.startsWith('long'))).toHaveLength(2)
  })
  it('holds back sentences with too many new items when easier ones exist', () => {
    const s = buildSession([mk('hard', ['a', 'b', 'c']), mk('easy', ['d'])], new Map(), now, {
      random: rand,
      maxNewPerSentence: 2,
    })
    expect(s.map((x) => x.sentenceId)).toEqual(['easy'])
  })
  it('never comes up empty: falls back to the easiest sentence', () => {
    const s = buildSession([mk('hard', ['a', 'b', 'c'])], new Map(), now, { random: rand, maxNewPerSentence: 2 })
    expect(s.map((x) => x.sentenceId)).toEqual(['hard'])
  })
  it('caps new items per session and introduces them as recognition', () => {
    const sents = Array.from({ length: 10 }, (_, i) => mk('s' + i, ['n' + i, 'm' + i]))
    const s = buildSession(sents, new Map(), now, { maxNewItems: 4, random: rand })
    expect(s.length).toBe(2)
    expect(s.every((x) => x.direction === 'np-en')).toBe(true)
  })
  it('weights family sentences up', () => {
    const s = buildSession([mk('a', ['x']), mk('b', ['y'], ['wife'])], new Map(), now, { size: 1, random: rand })
    expect(s[0].sentenceId).toBe('b')
  })
  it('brings up very useful sentences more and not very useful ones less', () => {
    const learned = { ...createEmptyCard(now), state: 2, due: new Date('2026-12-20T00:00:00Z') }
    const cards = new Map([['a', learned], ['c', learned]])
    const usefulness = new Map<string, 'high' | 'low'>([['fav', 'high'], ['meh', 'low']])
    // A starred sentence with nothing due beats a plain one with nothing due...
    expect(buildSession([mk('plain', ['a']), mk('fav', ['c'])], cards, now, { size: 1, random: rand, usefulness })[0].sentenceId).toBe('fav')
    // ...and a "not very useful" one loses to a plain one.
    expect(buildSession([mk('meh', ['c']), mk('plain', ['a'])], cards, now, { size: 1, random: rand, usefulness })[0].sentenceId).toBe('plain')
  })
  it('saves room for very useful sentences and caps not very useful ones', () => {
    const due = { ...createEmptyCard(now), state: 2, due: new Date('2026-11-30T00:00:00Z') }
    const learned = { ...createEmptyCard(now), state: 2, due: new Date('2026-12-20T00:00:00Z') }
    const cards = new Map<string, typeof due>()
    const sents: Sentence[] = []
    for (let i = 0; i < 6; i++) {
      cards.set('d' + i, due)
      cards.set('e' + i, due)
      sents.push(mk('busy' + i, ['d' + i, 'e' + i]))
    }
    for (let i = 0; i < 4; i++) {
      cards.set('f' + i, learned)
      sents.push(mk('fav' + i, ['f' + i]))
      cards.set('m' + i, learned)
      sents.push(mk('meh' + i, ['m' + i]))
    }
    const usefulness = new Map<string, 'high' | 'low'>()
    for (let i = 0; i < 4; i++) {
      usefulness.set('fav' + i, 'high')
      usefulness.set('meh' + i, 'low')
    }
    // Busy sentences (two due words) outscore starred ones, but 2 starred still make a 4-sentence session.
    const s = buildSession(sents, cards, now, { size: 4, random: rand, usefulness, minUseful: 2 })
    expect(s.filter((x) => x.sentenceId.startsWith('fav'))).toHaveLength(2)
    const all = buildSession(sents, cards, now, { size: 20, random: rand, usefulness })
    expect(all.filter((x) => x.sentenceId.startsWith('meh'))).toHaveLength(2)
    expect(all.filter((x) => x.sentenceId.startsWith('fav'))).toHaveLength(4)
  })
})

describe('recordings in sessions', async () => {
  const { buildSession } = await import('../session')
  it('a recorded sentence is always practiced as listening (Nepali -> English)', () => {
    const s = { id: 'wife:1', en: 'x', chunks: [{ np: 'a', en: 'a', items: [] }], tags: ['wife'], source: 'wife' as const, verified: true, audioId: 'rec:1' }
    for (let i = 0; i < 20; i++) expect(buildSession([s], new Map(), new Date(), { random: Math.random })[0].direction).toBe('np-en')
  })
})
