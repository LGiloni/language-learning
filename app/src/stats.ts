// Numbers for the Progress page, all from the review log.
import { dayKey } from './clock'
import type { LogItem } from './types'

const noon = (key: string) => new Date(`${key}T12:00:00`)
/** Every study day from a to b (both included). */
export function dayRange(a: string, b: string): string[] {
  const out: string[] = []
  for (const d = noon(a); out.length < 5000; d.setDate(d.getDate() + 1)) {
    const p = (n: number) => String(n).padStart(2, '0'), k = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    if (k > b) break
    out.push(k)
  }
  return out
}

/** Words started, added up per day, from the first day to today. */
export function wordsPerDay(log: LogItem[], inPack: (id: string) => boolean, today: string): { day: string; n: number }[] {
  const first = new Map<string, number>()
  for (const l of log) {
    const [id, dir] = l.key.split('|')
    if (dir === 'nl-en' && inPack(id) && l.t < (first.get(id) ?? Infinity)) first.set(id, l.t)
  }
  const per = new Map<string, number>()
  for (const t of first.values()) { const k = dayKey(new Date(t)); per.set(k, (per.get(k) ?? 0) + 1) }
  if (!per.size) return []
  let n = 0
  return dayRange([...per.keys()].sort()[0], today).map((day) => ({ day, n: (n += per.get(day) ?? 0) }))
}

/** Share of reviews remembered (anything but Again), for words past their first steps; dir: one side only. */
export function remembered(log: LogItem[], since: number, dir = ''): { pct: number; n: number } {
  let n = 0, ok = 0
  for (const l of log) if (l.t >= since && l.before === 2 && l.key.endsWith(dir)) { n++; if (l.grade > 1) ok++ }
  return { pct: n ? Math.round((100 * ok) / n) : 0, n }
}

/** Words with the most Again answers, both sides together. */
export function hardest(log: LogItem[], since: number, inPack: (id: string) => boolean, max = 5): [string, number][] {
  const miss = new Map<string, number>()
  for (const l of log) if (l.t >= since && l.grade === 1) { const id = l.key.split('|')[0]; if (inPack(id)) miss.set(id, (miss.get(id) ?? 0) + 1) }
  return [...miss].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, max)
}

/** A round step so an axis up to max has 2 to 4 lines above 0. */
export function axisStep(max: number): number {
  for (let p = 1; ; p *= 10) for (const m of [1, 2, 5]) if (max / (m * p) <= 4) return m * p
}
