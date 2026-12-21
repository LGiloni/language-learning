// One place for "now", so tests can move time forward (localStorage 'dutch.debugOffsetMs').
let DAY_START_HOUR = 4 // a study day runs from 04:00 to 04:00 by default, like Anki
export function setDayStart(h: number): void {
  DAY_START_HOUR = h
}

export function now(): Date {
  const off = Number(localStorage.getItem('dutch.debugOffsetMs') || 0)
  return new Date(Date.now() + off)
}

function dayBoundary(d: Date, add: number): Date {
  const s = new Date(d.getTime() - DAY_START_HOUR * 3600e3)
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + add, DAY_START_HOUR)
}

/** Local date key of the study day that contains d, e.g. '2026-12-21'. */
export function dayKey(d: Date): string {
  const s = new Date(d.getTime() - DAY_START_HOUR * 3600e3)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${s.getFullYear()}-${p(s.getMonth() + 1)}-${p(s.getDate())}`
}

/** Start of the study day that contains d. */
export const startOfDay = (d: Date): Date => dayBoundary(d, 0)

/** Start of the next study day after d. */
export const endOfDay = (d: Date): Date => dayBoundary(d, 1)

export function formatInterval(ms: number): string {
  const m = ms / 60e3
  if (m < 1) return '<1 min'
  if (m < 60) return `${Math.round(m)} min`
  const h = m / 60
  if (h < 24) return `${Math.round(h)} h`
  const d = h / 24
  if (d < 31) return `${Math.round(d)} d`
  if (d < 365) return `${Math.round(d / 30.4)} mo`
  return `${(d / 365).toFixed(1).replace('.0', '')} y`
}
