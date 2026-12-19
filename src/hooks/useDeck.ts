import { useCallback, useEffect, useState } from 'react'
import type { Card } from 'ts-fsrs'
import { db, loadCards, loadSetAside, loadUsefulness, type SentenceStat, type Usefulness } from '../db'
import type { Item, Sentence } from '../core/types'

export type Deck = {
  ready: boolean
  items: Map<string, Item>
  /** Sentences in practice (everything except skipped sentences and paused lessons). */
  sentences: Sentence[]
  /** Every sentence, including ones set aside. For the Library and lookups by id. */
  allSentences: Sentence[]
  /** Sentence ids skipped one by one. */
  skipped: Set<string>
  /** Sentence ids in a paused lesson. */
  paused: Set<string>
  /** Sentences marked very useful ('high') or not very useful ('low'). */
  usefulness: Map<string, Usefulness>
  cards: Map<string, Card>
  stats: Map<string, SentenceStat>
  reviewsToday: number
  flagCount: number
  refresh: () => Promise<void>
}

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

export function useDeck(): Deck {
  const [state, setState] = useState<Omit<Deck, 'refresh'>>({
    ready: false,
    items: new Map(),
    sentences: [],
    allSentences: [],
    skipped: new Set(),
    paused: new Set(),
    usefulness: new Map(),
    cards: new Map(),
    stats: new Map(),
    reviewsToday: 0,
    flagCount: 0,
  })

  const refresh = useCallback(async () => {
    const [items, allSentences, cards, stats, reviewsToday, flagCount, setAside, usefulness] = await Promise.all([
      db.items.toArray(),
      db.sentences.toArray(),
      loadCards(db),
      db.sentenceStats.toArray(),
      db.reviews.where('at').aboveOrEqual(startOfToday()).count(),
      db.flags.count(),
      loadSetAside(db),
      loadUsefulness(db),
    ])
    const { skipped, paused } = setAside
    setState({
      ready: true,
      items: new Map(items.map((i) => [i.id, i])),
      sentences: allSentences.filter((s) => !skipped.has(s.id) && !paused.has(s.id)),
      allSentences,
      skipped,
      paused,
      usefulness,
      cards,
      stats: new Map(stats.map((s) => [s.sentenceId, s])),
      reviewsToday,
      flagCount,
    })
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return { ...state, refresh }
}
