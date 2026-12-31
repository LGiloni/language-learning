// The review log in a small form, for saving: about 13 characters an answer instead of 70. A browser keeps
// about 5 million characters for a site, and the log grows with every answer, so written out in full it would
// be full within a year. In memory, and in a backup file, the log stays a plain list.
import type { LogItem, Progress } from './types'

/** k: every card key once; e: one 'time since the one before,key number,grade and state,ms' per answer, base 36. */
export interface PackedLog { k: string[]; e: string }
type Saved = Omit<Progress, 'log'> & { log?: LogItem[]; logz?: PackedLog }

const b36 = (n: number) => Math.round(n || 0).toString(36)
const int = (s: string) => parseInt(s, 36)
// the last list written: an answer only adds its own piece
let last: { log: LogItem[]; n: number; t: number; idx: Map<string, number>; e: string } | null = null

export function packLog(log: LogItem[]): PackedLog {
  if (!last || last.log !== log || last.n > log.length) last = { log, n: 0, t: 0, idx: new Map(), e: '' }
  const c = last, add: string[] = []
  for (; c.n < log.length; c.n++) {
    const l = log[c.n]
    let i = c.idx.get(l.key)
    if (i === undefined) c.idx.set(l.key, (i = c.idx.size))
    add.push(`${b36(l.t - c.t)},${b36(i)},${b36((l.grade || 0) * 8 + (l.before || 0))},${b36(l.ms)};`)
    c.t = Math.round(l.t)
  }
  c.e += add.join('')
  return { k: [...c.idx.keys()], e: c.e }
}

export function unpackLog(z: PackedLog): LogItem[] {
  let t = 0
  return z.e.split(';').filter(Boolean).map((x) => {
    const [dt, i, gb, ms] = x.split(',')
    t += int(dt)
    const g = int(gb)
    return { t, key: z.k[int(i)], grade: g >> 3, before: g & 7, ms: int(ms) }
  })
}

/** Progress as it is saved (on the device and in the cloud), and back. Plain copies from before are read too. */
export function packProgress(p: Progress): Saved {
  const { log, ...rest } = p
  return { ...rest, logz: packLog(log) }
}
export function unpackProgress(s: Saved): Progress {
  const { logz, ...rest } = s
  return { ...rest, log: rest.log ?? (logz ? unpackLog(logz) : []) }
}
