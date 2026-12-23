// A long lesson has more sentences than Claude can return in one reply (or in the 5 minutes a
// Vercel function may run), so it is prepared in parts: each request sees every slide but only
// turns its own range into sentences. The parts are then merged into one lesson.
import { normalize } from '../core/grade'
import { ApiError } from '../voice/api'
import type { IngestResult } from './lesson'

/** Slides `from`..`to` (0-based, `to` not included). One part also writes the family sentences. */
export type Part = { from: number; to: number; family: boolean }

/** Slide text per part. About 45 sentences, roughly half of what fits in one reply. */
export const PART_CHARS = 3000
const PARALLEL = 3

export function planParts(slides: string[][], partChars = PART_CHARS): Part[] {
  const sizes = slides.map((lines) => lines.join('\n').length)
  const total = sizes.reduce((a, b) => a + b, 0)
  const target = total / Math.max(1, Math.ceil(total / partChars))
  const parts: Part[] = []
  let from = 0
  let sum = 0
  sizes.forEach((size, i) => {
    sum += size
    const last = i === sizes.length - 1
    // Compare with the running total so that rounding never leaves a tiny part at the end.
    if (last || sum >= target * (parts.length + 1) - 1e-6) {
      parts.push({ from, to: i + 1, family: from === 0 })
      from = i + 1
    }
  })
  return parts
}

const tooBig = (e: unknown) => e instanceof ApiError && (e.code === 'too-long' || e.status === 504)

/**
 * Runs `ask` for every part, a few at a time. A part that is still too big is halved and tried again.
 * Results come back in slide order. The first real failure stops the rest.
 */
export async function runParts(
  parts: Part[],
  ask: (part: Part) => Promise<IngestResult>,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<IngestResult[]> {
  const queue = [...parts]
  const done: { from: number; res: IngestResult }[] = []
  let running = 0

  await new Promise<void>((resolve, reject) => {
    let failed = false
    const fail = (e: unknown) => {
      failed = true
      reject(e)
    }
    const run = async (part: Part) => {
      try {
        done.push({ from: part.from, res: await ask(part) })
      } catch (e) {
        if (!tooBig(e)) return fail(e)
        if (part.to - part.from < 2) return fail(new ApiError(422, 'too-long'))
        const mid = Math.ceil((part.from + part.to) / 2)
        queue.unshift({ ...part, to: mid }, { from: mid, to: part.to, family: false })
      }
      running--
      next()
    }
    const next = () => {
      if (failed) return
      while (running < PARALLEL && queue.length) {
        running++
        void run(queue.shift()!)
      }
      onProgress(done.length, done.length + running + queue.length)
      if (!running) resolve()
    }
    next()
  })
  return done.sort((a, b) => a.from - b.from).map((d) => d.res)
}

const unique = <T>(list: T[], key: (x: T) => string) => {
  const seen = new Set<string>()
  return list.filter((x) => {
    const k = key(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * One list without repeats, plus a map from dropped ids to the kept one: parts are prepared
 * separately, so two of them can name the same new word differently.
 */
function mergeById<T extends { id: string }>(list: T[], text: (x: T) => string) {
  const ids = new Map<string, string>()
  const byText = new Map<string, string>()
  const kept: T[] = []
  for (const x of list) {
    if (ids.has(x.id)) continue
    const key = normalize(text(x))
    const same = key ? byText.get(key) : undefined
    ids.set(x.id, same ?? x.id)
    if (same) continue
    if (key) byText.set(key, x.id)
    kept.push(x)
  }
  return { kept, idOf: (id: string) => ids.get(id) ?? id }
}

export function mergeResults(results: IngestResult[]): IngestResult {
  if (results.length === 1) return results[0]
  // Same spelling with a different meaning is a different word, so the meaning is part of the key.
  const words = mergeById(results.flatMap((r) => r.newItems ?? []), (w) => `${w.np} ${w.en}`)
  const grammar = mergeById(results.flatMap((r) => r.newGrammar ?? []), (g) => g.pattern)
  const sentences = results
    .flatMap((r) => r.sentences ?? [])
    .map((s) => ({
      ...s,
      chunks: s.chunks.map((c) => ({ ...c, itemId: words.idOf(c.itemId) })),
      grammar: [...new Set((s.grammar ?? []).map(grammar.idOf))],
    }))
  return {
    title: results.find((r) => r.title)?.title ?? '',
    sentences: unique(sentences, (s) => normalize(s.chunks.map((c) => c.np).join(' '))),
    newItems: words.kept,
    newGrammar: grammar.kept,
    questions: unique(results.flatMap((r) => r.questions ?? []), (q) => q.trim().toLowerCase()),
  }
}
