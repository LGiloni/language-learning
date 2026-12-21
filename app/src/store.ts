import type { DayStats, Progress, Settings } from './types'

const KEY = 'dutch.progress.v1'

export const defaultSettings: Settings = {
  newPerDay: 10,
  maxReviews: 200,
  newIgnoreReviewLimit: false,
  learningSteps: '1m 10m',
  newOrder: 'pack',
  reverse: true,
  reverseShareLimit: false,
  relearningSteps: '10m',
  leechThreshold: 8,
  leechAction: 'tag',
  newReviewOrder: 'mix',
  reviewSort: 'risk',
  burySiblings: true,
  desiredRetention: 0.9,
  maxInterval: 36500,
  autoReduceNew: true,
  quickMinutes: 5,
  dayStartHour: 4,
  autoplay: true,
  slowVoice: false,
}

export const STEPS_RE = /^\s*\d+(\.\d+)?[mhd](\s+\d+(\.\d+)?[mhd])*\s*$/

function fresh(): Progress {
  return { version: 1, cards: {}, days: {}, log: [], settings: { ...defaultSettings } }
}

export function load(): Progress {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return fresh()
    const p = JSON.parse(raw) as Progress
    p.settings = { ...defaultSettings, ...p.settings }
    return p
  } catch {
    return fresh()
  }
}

export function save(p: Progress): void {
  localStorage.setItem(KEY, JSON.stringify(p))
}

/** Replace progress with a backup; returns false if the file does not look like one. */
export function restore(json: string): Progress | null {
  try {
    const p = JSON.parse(json) as Progress
    if (p.version !== 1 || typeof p.cards !== 'object' || !Array.isArray(p.log)) return null
    p.settings = { ...defaultSettings, ...p.settings }
    save(p)
    return p
  } catch {
    return null
  }
}

export function reset(): Progress {
  const p = fresh()
  save(p)
  return p
}

export function day(p: Progress, key: string): DayStats {
  return (p.days[key] ??= { newSeen: 0, reverseSeen: 0, reviews: 0, extraNew: 0 })
}
