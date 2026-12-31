// Which card comes next. Defaults:
// - learning cards that are due come first (the short steps, e.g. 1 and 10 minutes)
// - then reviews, the ones you are most likely to forget first, up to the daily review cap
// - then the new words, up to the daily new-word limit
// - English to Dutch ('extra') only on days you add it (button on Home, DayStats.extra): it comes last, its reviews
//   first, then its new cards. Skipping it is fine: it never lowers the new words
// - after missed days (a big backlog) fewer new words, so the pile shrinks
// Most of this can be changed in Settings.
import { dayKey, endOfDay, startOfDay } from './clock'
import { recall, State } from './srs'
import { day } from './store'
import type { Entry, Progress, Settings, StoredCard } from './types'

export type Mode = 'normal' | 'quick' | 'extra'
const LEARN_AHEAD_MS = 20 * 60e3
const NEW_EVERY = 4 // 'mix': one new card after every 4 answers, while reviews are waiting

export interface Today {
  learningNow: StoredCard[]
  learningLater: StoredCard[]
  reviews: StoredCard[]
  newWords: Entry[]
  reverseNew: StoredCard[]
  extraReviews?: StoredCard[] // English to Dutch, on a day it was added
  backlog: number
  newLimit: number
  reduced: boolean
}

const due = (c: StoredCard) => new Date(c.fsrs.dueAt).getTime()

/** English to Dutch reviews answered today (the day's own counter has both sides together). */
export function extraReviews(p: Progress, now: Date): number {
  const sod = startOfDay(now).getTime()
  let n = 0
  for (let i = p.log.length - 1; i >= 0 && p.log[i].t >= sod; i--) if (p.log[i].before === State.Review && p.log[i].key.endsWith('|en-nl')) n++
  return n
}

/** Small stable hash, for a random order that stays the same between reloads. */
export function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** A word of a book set (Harry Potter): only given as a new word when you study a book. */
export const inSet = (e: Entry) => !/^[ABC]\d$/.test(e.level)
export const TOPICS: Record<string, string> = {
  food: 'Food', body: 'Body and health', home: 'Home', work: 'Work', transport: 'Travel', nature: 'Nature', school: 'School', shopping: 'Shopping',
}
/** The words of a choice in 'New words from' (Settings.newFrom), in study order. */
export function wordsFrom(st: Pick<Settings, 'newFrom' | 'newBook'>, entries: Entry[]): Entry[] {
  const [kind, id] = [st.newFrom.slice(0, 2), st.newFrom.slice(2)]
  if (kind === 't:') return entries.filter((e) => e.theme === id && !inSet(e))
  if (kind === 'l:') return entries.filter((e) => e.level === id)
  if (kind === 'b:') { const by = new Map(entries.map((e) => [e.id, e])); return (st.newBook?.ids ?? []).map((i) => by.get(i)!).filter(Boolean) }
  return []
}
/** Words not started yet, in the order they come: the choice first, then the most useful ones (so when the choice
 * runs out, study goes on by itself). chosen: how many of the choice are left. */
export function newPool(p: Progress, entries: Entry[]): { pool: Entry[]; chosen: number } {
  // a word is new until its Dutch to English card was answered once (a paused word is left out)
  const started = new Set(Object.values(p.cards).filter((c) => c.dir === 'nl-en' && (c.fsrs.state !== State.New || c.suspended)).map((c) => c.entryId))
  const order = (l: Entry[]) => {
    const f = l.filter((e) => !started.has(e.id))
    return p.settings.newOrder === 'random' ? f.sort((a, b) => hash(a.id) - hash(b.id)) : f
  }
  const chosen = order(wordsFrom(p.settings, entries))
  const queued = (p.queued ?? []).filter((id) => !started.has(id)).map((id) => entries.find((e) => e.id === id)!).filter(Boolean)
  return { pool: [...new Set([...queued, ...chosen, ...order(entries.filter((e) => !inSet(e)))])], chosen: chosen.length }
}

export function newLimitFor(p: Progress, backlog: number, extra: number): { limit: number; reduced: boolean } {
  const base = p.settings.newPerDay
  let limit = base
  if (p.settings.autoReduceNew) {
    if (backlog > 100) limit = 0
    else if (backlog > 50) limit = Math.floor(base / 2)
  }
  return { limit: limit + extra, reduced: limit < base }
}

/** The cards of one part of the day: Dutch to English and new words, or (mode 'extra') English to Dutch. */
export function computeToday(p: Progress, entries: Entry[], now: Date, mode: Mode = 'normal'): Today {
  const extra = mode === 'extra'
  const st = p.settings
  const t = now.getTime()
  const eod = endOfDay(now).getTime()
  const dk = dayKey(now)
  const d = day(p, dk)

  // bury siblings: a word answered today in one direction waits until tomorrow in the other
  const sod = startOfDay(now).getTime()
  const answeredToday = new Set<string>()
  if (st.burySiblings) for (let i = p.log.length - 1; i >= 0 && p.log[i].t >= sod; i--) answeredToday.add(p.log[i].key)
  const buried = (c: StoredCard) =>
    st.burySiblings && answeredToday.has(`${c.entryId}|${c.dir === 'nl-en' ? 'en-nl' : 'nl-en'}`)

  let learningNow: StoredCard[] = [], learningLater: StoredCard[] = [], reviewDue: StoredCard[] = [], reversePool: StoredCard[] = []
  for (const c of Object.values(p.cards)) {
    if (c.suspended) continue
    if (c.dir === 'en-nl' && !st.reverse) continue
    const s = c.fsrs.state
    if (s === State.New) {
      if (c.dir === 'en-nl' && (c.availableFrom ?? 0) <= t && !buried(c)) reversePool.push(c)
    } else if (s === State.Learning || s === State.Relearning) {
      if (due(c) <= t) learningNow.push(c)
      else if (due(c) < eod) learningLater.push(c)
    } else if (due(c) < eod && !buried(c)) reviewDue.push(c)
  }
  // Dutch to English first: when both sides of a word are due today, the English to Dutch card waits
  // until a later day (it would be buried once the Dutch one is answered anyway), so the sides alternate
  if (st.burySiblings) {
    const dutchToday = new Set([...learningNow, ...learningLater, ...reviewDue].filter((c) => c.dir === 'nl-en').map((c) => c.entryId))
    const waits = (c: StoredCard) => c.dir === 'en-nl' && dutchToday.has(c.entryId)
    for (const list of [reviewDue, reversePool]) for (let i = list.length - 1; i >= 0; i--) if (waits(list[i])) list.splice(i, 1)
  }
  const mine = (c: StoredCard) => (c.dir === 'en-nl') === extra
  learningNow = learningNow.filter(mine); learningLater = learningLater.filter(mine); reviewDue = reviewDue.filter(mine)
  learningNow.sort((a, b) => due(a) - due(b))
  learningLater.sort((a, b) => due(a) - due(b))
  if (st.reviewSort === 'risk') {
    const risk = new Map(reviewDue.map((c) => [c.key, recall(c.fsrs, now)]))
    reviewDue.sort((a, b) => risk.get(a.key)! - risk.get(b.key)!)
  } else if (st.reviewSort === 'due') reviewDue.sort((a, b) => due(a) - due(b))
  else reviewDue.sort((a, b) => hash(a.key + dk) - hash(b.key + dk))
  const extraDone = st.maxReviews > 0 ? extraReviews(p, now) : 0
  const reviewRoom = st.maxReviews > 0 ? Math.max(0, st.maxReviews - (extra ? extraDone : d.reviews - extraDone)) : Infinity
  const reviews = reviewDue.slice(0, reviewRoom)

  const { limit, reduced } = newLimitFor(p, reviewDue.length, extra ? 0 : d.extraNew)
  let newWords: Entry[] = [], reverseNew: StoredCard[] = []
  if (mode !== 'quick') {
    let newRoom = Math.max(0, limit - (extra ? d.reverseSeen : d.newSeen))
    // like Anki: unless switched off, new cards also stop when the review limit is reached
    if (!st.newIgnoreReviewLimit && st.maxReviews > 0) newRoom = Math.min(newRoom, Math.max(0, reviewRoom - reviews.length))
    if (extra) {
      const order = new Map(entries.map((e) => [e.id, e.order]))
      reversePool.sort((a, b) => order.get(a.entryId)! - order.get(b.entryId)!)
      reverseNew = reversePool.slice(0, newRoom)
    } else newWords = newPool(p, entries).pool.slice(0, newRoom)
  }
  return { learningNow, learningLater, reviews, newWords, reverseNew, backlog: reviewDue.length, newLimit: limit, reduced }
}

export const extraOn = (p: Progress, now: Date) => (day(p, dayKey(now)).extra ?? 0) > 0

/** What a session gives: today's part, plus English to Dutch on the days it was added. */
export function todayList(p: Progress, entries: Entry[], now: Date, mode: Mode = 'normal'): Today {
  const a = computeToday(p, entries, now, mode)
  if (mode !== 'normal' || !extraOn(p, now)) return a
  const x = computeToday(p, entries, now, 'extra')
  const both = (l: StoredCard[], m: StoredCard[]) => [...l, ...m].sort((c, d) => due(c) - due(d))
  return { ...a, learningNow: both(a.learningNow, x.learningNow), learningLater: both(a.learningLater, x.learningLater), extraReviews: x.reviews, reverseNew: x.reverseNew }
}
/** Learning cards that come back so soon that Study gives them right away. */
export const soonCards = (t: Today, now: Date) => t.learningLater.filter((c) => due(c) - now.getTime() <= LEARN_AHEAD_MS)

export type Next =
  | { kind: 'card'; card: StoredCard }
  | { kind: 'new'; entry: Entry }
  | null

/** answered = cards answered so far in this session, to spread new cards between reviews. */
export function pickNext(p: Progress, today: Today, answered: number, now: Date): Next {
  if (today.learningNow.length) return { kind: 'card', card: today.learningNow[0] }
  const order = p.settings.newReviewOrder
  const hasNew = today.newWords.length > 0
  const hasRev = today.reviews.length > 0
  let takeNew = false
  if (hasNew) {
    if (order === 'before' || !hasRev) takeNew = true
    else if (order === 'mix') takeNew = answered % NEW_EVERY === NEW_EVERY - 1
  }
  if (!takeNew && hasRev) return { kind: 'card', card: today.reviews[0] }
  if (hasNew) return { kind: 'new', entry: today.newWords[0] }
  const extra = today.extraReviews?.[0] ?? today.reverseNew[0] // its new cards only once its reviews are done
  if (extra) return { kind: 'card', card: extra }
  const soon = today.learningLater[0]
  if (soon && due(soon) - now.getTime() <= LEARN_AHEAD_MS) return { kind: 'card', card: soon }
  return null
}

/** Reviews due on each of the next n days (from tomorrow), for the forecast. */
/** Reviews already planned for the next n days: count, and split by side (fwd Dutch->English, rev English->Dutch). */
export function forecast(p: Progress, now: Date, n = 7): { key: string; date: Date; count: number; fwd: number; rev: number }[] {
  const out: { key: string; date: Date; count: number; fwd: number; rev: number }[] = []
  let start = endOfDay(now)
  for (let i = 0; i < n; i++) {
    const date = new Date(start.getTime() + 2 * 3600e3) // safely inside the day
    out.push({ key: dayKey(date), date, count: 0, fwd: 0, rev: 0 })
    start = endOfDay(date)
  }
  const idx = new Map(out.map((o, i) => [o.key, i]))
  for (const c of Object.values(p.cards)) {
    if (c.fsrs.state === State.New || c.suspended) continue
    if (c.dir === 'en-nl' && !p.settings.reverse) continue
    const i = idx.get(dayKey(new Date(c.fsrs.dueAt)))
    if (i !== undefined) { out[i].count++; c.dir === 'en-nl' ? out[i].rev++ : out[i].fwd++ }
  }
  return out
}
