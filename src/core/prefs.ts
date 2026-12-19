import { useSyncExternalStore } from 'react'

export type Prefs = {
  goalMinutes: number
  /** Weekdays with a tutor lesson, 0 = Sunday. */
  lessonDays: number[]
  /** Little sounds on right/wrong answers and celebrations. */
  sounds: boolean
  /** Daily progress email is on, so the app syncs its daily totals to the server. */
  dailyEmail: boolean
  /** Shared weekly goal in hours, Monday to Sunday (the same for TJ and Chunu). */
  weekGoalHours: number
}
const DEFAULTS: Prefs = { goalMinutes: 15, lessonDays: [2, 5], sounds: true, dailyEmail: false, weekGoalHours: 5 }
export const GOAL_CHOICES = [5, 10, 15, 20, 30, 45, 60]
export const WEEK_GOAL_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8, 10]

const KEY = 'saathi.prefs'
let current: Prefs = load()
const listeners = new Set<() => void>()

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function getPrefs(): Prefs {
  return current
}

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l())
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}
