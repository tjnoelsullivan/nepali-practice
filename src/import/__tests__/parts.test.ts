import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../voice/api'
import { requestLesson, type IngestResult, type IngestSentence } from '../lesson'
import { mergeResults, planParts, runParts, type Part } from '../parts'

const deck = (slides: number, chars: number) => Array.from({ length: slides }, () => ['x'.repeat(chars)])
const sentence = (np: string, itemId = '', grammar: string[] = []): IngestSentence => ({
  en: np,
  enAlts: [],
  tags: [],
  fromSlides: true,
  grammar,
  chunks: [{ np, en: np, dev: 'क', itemId }],
})
const result = (over: Partial<IngestResult> = {}): IngestResult => ({
  title: 'T',
  sentences: [],
  newItems: [],
  newGrammar: [],
  questions: [],
  ...over,
})
const covers = (parts: Part[]) => parts.flatMap((p) => Array.from({ length: p.to - p.from }, (_, i) => p.from + i))

describe('planning parts', () => {
  it('keeps a short lesson in one request', () => {
    expect(planParts(deck(20, 100))).toEqual([{ from: 0, to: 20, family: true }])
  })
  it('splits a long lesson into even parts that cover every slide once', () => {
    const parts = planParts(deck(50, 150))
    expect(parts.length).toBe(3)
    expect(covers(parts)).toEqual(Array.from({ length: 50 }, (_, i) => i))
    expect(parts.filter((p) => p.family).length).toBe(1)
  })
  it('covers every slide when one slide is huge', () => {
    const slides = [['a'], ['x'.repeat(9000)], ['b'], ['c']]
    expect(covers(planParts(slides))).toEqual([0, 1, 2, 3])
  })
})

describe('running parts', () => {
  it('halves a part that is still too long and returns results in slide order', async () => {
    const progress: string[] = []
    const out = await runParts(
      planParts(deck(40, 150)),
      async (p) => {
        if (p.to - p.from > 10) throw new ApiError(422, 'too-long')
        return result({ title: `${p.from}-${p.to}${p.family ? ' family' : ''}` })
      },
      (d, t) => progress.push(`${d}/${t}`),
    )
    expect(out.map((r) => r.title)).toEqual(['0-10 family', '10-20', '20-30', '30-40'])
    expect(progress.at(-1)).toBe('4/4')
  })
  it('works on up to three parts at once, including halves', async () => {
    let now = 0
    let most = 0
    await runParts([{ from: 0, to: 16, family: true }], async (p) => {
      most = Math.max(most, ++now)
      await new Promise((r) => setTimeout(r, 5))
      now--
      if (p.to - p.from > 2) throw new ApiError(422, 'too-long')
      return result()
    })
    expect(most).toBe(3)
  })
  it('halves after a server timeout too', async () => {
    const out = await runParts([{ from: 0, to: 2, family: true }], async (p) => {
      if (p.to - p.from > 1) throw new ApiError(504, 'http-504')
      return result()
    })
    expect(out.length).toBe(2)
  })
  it('gives up on a single slide that is too long, and on other errors', async () => {
    const fail = (e: Error) => runParts([{ from: 0, to: 1, family: true }], () => Promise.reject(e))
    await expect(fail(new ApiError(422, 'too-long'))).rejects.toThrow('too-long')
    await expect(fail(new ApiError(504, 'http-504'))).rejects.toThrow('too-long')
    const ask = vi.fn(() => Promise.reject(new ApiError(502, 'claude')))
    await expect(runParts([{ from: 0, to: 8, family: true }], ask)).rejects.toThrow('claude')
    expect(ask).toHaveBeenCalledTimes(1)
  })
})

describe('merging parts', () => {
  it('drops repeats and points sentences at the word that was kept', () => {
    const m = mergeResults([
      result({
        title: 'Weather',
        sentences: [sentence('Jaado chha', 'w:jaado')],
        newItems: [{ id: 'w:jaado', np: 'jaado', en: 'cold' }],
        newGrammar: [{ id: 'g:a', pattern: 'X chha', meaning: 'is' }],
        questions: ['Why?'],
      }),
      result({
        title: 'Other',
        sentences: [sentence('jaado chha.', 'w:jaado'), sentence('Dherai jaado', 'w:jaado-cold', ['g:b'])],
        newItems: [{ id: 'w:jaado-cold', np: 'Jaado', en: 'cold' }],
        newGrammar: [{ id: 'g:b', pattern: 'x chha', meaning: 'is' }],
        questions: ['why?', 'When?'],
      }),
    ])
    expect(m.title).toBe('Weather')
    expect(m.sentences.map((s) => s.en)).toEqual(['Jaado chha', 'Dherai jaado'])
    expect(m.sentences[1].chunks[0].itemId).toBe('w:jaado')
    expect(m.sentences[1].grammar).toEqual(['g:a'])
    expect(m.newItems.length).toBe(1)
    expect(m.questions).toEqual(['Why?', 'When?'])
  })
  it('keeps two words that are spelled alike but mean different things', () => {
    const m = mergeResults([
      result({ newItems: [{ id: 'w:kaal', np: 'kaal', en: 'time' }] }),
      result({ newItems: [{ id: 'w:kaal-2', np: 'kaal', en: 'death' }] }),
    ])
    expect(m.newItems.length).toBe(2)
  })
})

describe('requesting a lesson', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('sends every slide with each part and joins the answers', async () => {
    const bodies: { slides: string[][]; part: Part }[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body))
      bodies.push(b)
      return new Response(JSON.stringify(result({ sentences: [sentence(`vaakya ${'abc'[bodies.length - 1]}`)] })))
    })
    const slides = deck(40, 150)
    const res = await requestLesson(new File([], 'long.pptx'), slides, { items: [] })
    expect(bodies.length).toBe(2)
    expect(bodies.every((b) => b.slides.length === 40)).toBe(true)
    expect(res.sentences.length).toBe(2)
  })
})
