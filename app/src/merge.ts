// Merge progress from two devices (this phone and the cloud copy) so that every review counts once.
// Cards: the one reviewed last wins. Review log: union. Day counters: the larger. Settings: the last changed.
// After 'Delete all progress' (resetAt), the side with the newer reset wins outright.
import type { DayStats, Progress, StoredCard } from './types'

const t = (c: StoredCard) => (c.fsrs.lastReviewAt ? new Date(c.fsrs.lastReviewAt).getTime() : 0)
const reps = (c: StoredCard) => Number(c.fsrs.reps ?? 0)

export function mergeProgress(local: Progress, remote: Progress | null): Progress {
  if (!remote) return local
  const ra = local.resetAt ?? 0, rb = remote.resetAt ?? 0
  if (ra !== rb) return ra > rb ? local : remote

  const cards: Record<string, StoredCard> = { ...remote.cards }
  for (const [k, c] of Object.entries(local.cards)) {
    const o = cards[k]
    const pick = !o || t(c) > t(o) || (t(c) === t(o) && reps(c) >= reps(o)) ? c : o
    const other = pick === c ? o : c // paused or resumed later on the other device: that counts
    cards[k] = other && (other.pausedAt ?? 0) > (pick.pausedAt ?? 0) ? { ...pick, suspended: other.suspended, pausedAt: other.pausedAt } : pick
  }
  const seen = new Set<string>()
  const log = [...local.log, ...remote.log].filter((l) => { const k = `${l.t}|${l.key}`; if (seen.has(k)) return false; seen.add(k); return true }).sort((a, b) => a.t - b.t)

  const days: Record<string, DayStats> = { ...remote.days }
  for (const [k, d] of Object.entries(local.days)) {
    const o = days[k]
    days[k] = o ? { newSeen: Math.max(d.newSeen, o.newSeen), reverseSeen: Math.max(d.reverseSeen, o.reverseSeen), reviews: Math.max(d.reviews, o.reviews), extraNew: Math.max(d.extraNew, o.extraNew), secs: Math.max(d.secs ?? 0, o.secs ?? 0), ...(d.extra || o.extra ? { extra: Math.abs(d.extra ?? 0) >= Math.abs(o.extra ?? 0) ? d.extra : o.extra } : {}) } : d
  }

  const sk = (e: [string, boolean, number?], i: number) => (e[2] ? `${e[2]}|${e[0]}` : `old${i}|${e[0]}`)
  const sp = new Map<string, [string, boolean, number?]>()
  for (const list of [remote.speech ?? [], local.speech ?? []]) list.forEach((e, i) => sp.set(sk(e, i), e))
  const speech = [...sp.values()].sort((a, b) => (a[2] ?? 0) - (b[2] ?? 0)).slice(-5000)
  const ss = new Map<string, [string, number, number]>()
  for (const e of [...(remote.soundScores ?? []), ...(local.soundScores ?? [])]) ss.set(`${e[2]}|${e[0]}|${e[1]}`, e)

  const books = { ...remote.books }
  for (const [id, b] of Object.entries(local.books ?? {})) if (!books[id] || b[1] >= books[id][1]) books[id] = b

  // reports: made or cleared, the later one wins; the same time (from before this was kept): kept
  const flags: Record<string, string> = {}, flagsAt: Record<string, number> = { ...remote.flagsAt }
  for (const [id, at] of Object.entries(local.flagsAt ?? {})) flagsAt[id] = Math.max(at, flagsAt[id] ?? 0)
  for (const id of new Set([...Object.keys(remote.flags ?? {}), ...Object.keys(local.flags ?? {})])) {
    const la = local.flagsAt?.[id] ?? 0, ra = remote.flagsAt?.[id] ?? 0, a = local.flags?.[id], b = remote.flags?.[id]
    const m = la > ra ? a : ra > la ? b : a ?? b
    if (m) flags[id] = m
  }

  const newerSettings = (local.settingsAt ?? 0) >= (remote.settingsAt ?? 0) ? local : remote
  return {
    ...remote, ...local,
    cards, log, days,
    settings: newerSettings.settings, settingsAt: newerSettings.settingsAt,
    settingsVersion: Math.max(local.settingsVersion ?? 1, remote.settingsVersion ?? 1),
    flags, flagsAt,
    queued: [...new Set([...(local.queued ?? []), ...(remote.queued ?? [])])],
    speech, books,
    soundScores: [...ss.values()].sort((a, b) => a[2] - b[2]).slice(-5000),
    spoken: { ...remote.spoken, ...local.spoken },
    spokenMarks: { ...remote.spokenMarks, ...local.spokenMarks },
  }
}
