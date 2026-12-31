import { packProgress, unpackProgress } from './logpack'
import type { DayStats, Progress, Settings, StoredCard } from './types'

const KEY = 'dutch.progress.v1'

export const defaultSettings: Settings = {
  newPerDay: 10,
  maxReviews: 200,
  newIgnoreReviewLimit: false,
  learningSteps: '1m 10m',
  newOrder: 'pack',
  newFrom: '',
  reverse: true,
  relearningSteps: '10m',
  leechThreshold: 8,
  leechAction: 'tag',
  newReviewOrder: 'after',
  reviewSort: 'risk',
  burySiblings: true,
  desiredRetention: 0.95, // beginner: gaps grow gently (2, 6, 16 days); refit FSRS on own data later
  maxInterval: 36500,
  autoReduceNew: true,
  quickMinutes: 5,
  dayStartHour: 4,
  autoplay: true,
  slowVoice: false,
  practiceMic: false, // pronunciation has its own tab; the mic on study cards is optional
  aloudChunk: 'sentence',
  aloudAuto: true,
}

export const STEPS_RE = /^\s*\d+(\.\d+)?[mhd](\s+\d+(\.\d+)?[mhd])*\s*$/

const SETTINGS_VERSION = 4

function fresh(): Progress {
  return { version: 1, cards: {}, days: {}, log: [], settings: { ...defaultSettings }, settingsVersion: SETTINGS_VERSION, flags: {} }
}

/** Words merged into one entry (old id -> new id). Their progress moves to the new id. */
const MERGED: Record<string, string> = {
  'het-article': 'het', 'het-pronoun': 'het', 'zijn-to-be': 'zijn', 'zijn-his': 'zijn',
  'weer-again': 'weer', 'weer-weather': 'weer', 'eten-food': 'eten', 'eten-to-eat': 'eten',
  'dag-greeting': 'dag', 'dag-day': 'dag',
}

/** Entries taken out of the pack (2026-12-29: phrases that only repeat two pack words). Their cards go, on every
 * device: migrate also runs on the synced copy, so another device can't bring them back. */
const REMOVED = new Set(['de-rekening-alstublieft', 'geen-probleem', 'geen-idee', 'goed-idee', 'op-tijd'])
function dropRemoved(p: Progress): void {
  for (const [k, c] of Object.entries(p.cards)) if (REMOVED.has(c.entryId)) delete p.cards[k]
  for (const id of Object.keys(p.flags ?? {})) if (REMOVED.has(id)) delete p.flags![id]
  if (p.queued) p.queued = p.queued.filter((id) => !REMOVED.has(id))
}

function mergeIds(p: Progress): void {
  const reps = (c: StoredCard) => Number(c.fsrs.reps ?? 0)
  for (const [k, c] of Object.entries(p.cards)) {
    const to = MERGED[c.entryId]
    if (!to) continue
    delete p.cards[k]
    const key = `${to}|${c.dir}`
    const old = p.cards[key]
    if (!old || reps(c) > reps(old)) p.cards[key] = { ...c, key, entryId: to } // keep the more practised one
  }
  for (const l of p.log) {
    const [id, dir] = l.key.split('|')
    if (MERGED[id]) l.key = `${MERGED[id]}|${dir}`
  }
  for (const [id, msg] of Object.entries(p.flags ?? {})) {
    if (MERGED[id]) { p.flags![MERGED[id]] ??= msg; delete p.flags![id] }
  }
}

/** One-time updates of saved settings when a default changes, and moved word ids. */
export function migrate(p: Progress): Progress {
  p.settings = { ...defaultSettings, ...p.settings }
  p.flags ??= {}
  mergeIds(p)
  dropRemoved(p)
  if ((p.settingsVersion ?? 1) < 2) p.settings.desiredRetention = 0.95
  if ((p.settingsVersion ?? 1) < 3) p.settings.practiceMic = false // the Speak tab came; study cards without a mic by default
  if ((p.settingsVersion ?? 1) < 4 && p.settings.newReviewOrder === 'mix') p.settings.newReviewOrder = 'after' // reviews first, then new words
  p.settingsVersion = SETTINGS_VERSION
  return p
}

export function load(): Progress {
  const raw = localStorage.getItem(KEY)
  if (!raw) return fresh()
  let p: Progress
  try {
    p = migrate(unpackProgress(JSON.parse(raw)))
  } catch { // unreadable: start empty, but keep what was there, so it can still be saved
    try { localStorage.setItem(`${KEY}.damaged`, raw) } catch { /* no room for a copy */ }
    return fresh()
  }
  save(p) // keep migrated ids even before the next answer
  return p
}

let saved: () => void = () => {}
/** Called after every save (the cloud sync waits a little, then syncs). */
export function onSave(cb: () => void): void { saved = cb }

let full: () => void = () => {}
/** Called when the device has no room to save (the app goes on, and sync still works). */
export function onSaveFail(cb: () => void): void { full = cb }

export function save(p: Progress, quiet = false): void {
  try { localStorage.setItem(KEY, JSON.stringify(packProgress(p))) } catch { full() }
  if (!quiet) saved()
}

/** Replace progress with a backup; returns null if the file does not look like one. everywhere: it also replaces
 * the synced copy (else a 'Delete all progress' from after the backup would wipe it again at the next sync). */
export function restore(json: string, everywhere = false): Progress | null {
  try {
    const p = unpackProgress(JSON.parse(json))
    if (p.version !== 1 || typeof p.cards !== 'object' || !Array.isArray(p.log)) return null
    if (everywhere) p.resetAt = Date.now()
    save(migrate(p))
    return p
  } catch {
    return null
  }
}

export function reset(): Progress {
  const p = fresh()
  p.resetAt = Date.now()
  save(p)
  return p
}

export function day(p: Progress, key: string): DayStats {
  return (p.days[key] ??= { newSeen: 0, reverseSeen: 0, reviews: 0, extraNew: 0 })
}
