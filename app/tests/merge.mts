// Unit test for progress merging (two devices). Run: node tests/merge.mts
import { mergeProgress } from '../src/merge.ts'
import { packLog, packProgress, unpackLog, unpackProgress } from '../src/logpack.ts'
let fails = 0
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.log('FAIL', m) } else console.log('ok  ', m) }
const card = (iso: string | null, reps: number) => ({ fsrs: { lastReviewAt: iso, reps } }) as any
const base = (o: any = {}) => ({ version: 1, cards: {}, days: {}, log: [], settings: { x: 1 }, ...o }) as any

const a = base({
  cards: { w1: card('2026-12-20T10:00:00Z', 3), w2: card('2026-12-19T10:00:00Z', 1) },
  log: [{ t: 1, key: 'w1' }, { t: 3, key: 'w2' }],
  days: { d: { newSeen: 5, reverseSeen: 0, reviews: 2, extraNew: 0 } },
  speech: [['huis', true, 100]], queued: ['q1'], settings: { x: 'a' }, settingsAt: 50, flags: { w1: 'odd' },
})
const b = base({
  cards: { w1: card('2026-12-19T10:00:00Z', 2), w2: card('2026-12-21T10:00:00Z', 2), w3: card(null, 0) },
  log: [{ t: 1, key: 'w1' }, { t: 2, key: 'w3' }],
  days: { d: { newSeen: 3, reverseSeen: 1, reviews: 7, extraNew: 1 } },
  speech: [['huis', true, 100], ['ui', false, 200]], queued: ['q2'], settings: { x: 'b' }, settingsAt: 90,
})
const m = mergeProgress(a, b)
ok(m.cards.w1.fsrs.reps === 3, 'later review wins (local)')
ok(m.cards.w2.fsrs.reps === 2, 'later review wins (remote)')
ok(!!m.cards.w3, 'card only on one side kept')
ok(m.log.length === 3 && m.log.map((l: any) => l.t).join() === '1,2,3', 'log union, no duplicates, sorted')
ok(JSON.stringify(m.days.d) === JSON.stringify({ newSeen: 5, reverseSeen: 1, reviews: 7, extraNew: 1, secs: 0 }), 'day counters max')
const dx = (e?: number) => base({ days: { d: { newSeen: 0, reverseSeen: 0, reviews: 0, extraNew: 0, ...(e ? { extra: e } : {}) } } })
ok(mergeProgress(dx(), dx(5)).days.d.extra === 5 && mergeProgress(dx(-9), dx(5)).days.d.extra === -9 && mergeProgress(dx(5), dx(-9)).days.d.extra === -9, 'English to Dutch added or taken out: the later one counts')
ok(m.speech!.length === 2, 'speech union')
ok(m.settings.x === 'b', 'newer settings win')
ok(m.queued!.length === 2 && m.flags!.w1 === 'odd', 'queued and flags union')
ok(JSON.stringify(mergeProgress(b, a).cards) === JSON.stringify(m.cards), 'same cards either direction')
const bk = mergeProgress(base({ books: { x: ['done', 9], y: ['todo', 1] } }), base({ books: { x: ['reading', 5], y: ['reading', 3], z: ['todo', 2] } })).books!
ok(bk.x[0] === 'done' && bk.y[0] === 'reading' && bk.z[0] === 'todo', 'books: the newer status wins')
// reports and pauses: the later change wins, on both sides
const fl = (x: any, y: any) => [mergeProgress(x, y), mergeProgress(y, x)]
ok(fl(base({ flags: {}, flagsAt: { a: 9 } }), base({ flags: { a: 'x' }, flagsAt: { a: 5 } })).every((q) => !q.flags!.a), 'a cleared report stays cleared')
ok(fl(base({ flags: {}, flagsAt: { a: 9 } }), base({ flags: { a: 'x' } })).every((q) => !q.flags!.a), 'also a report from before times were kept')
ok(fl(base({ flags: {}, flagsAt: { a: 5 } }), base({ flags: { a: 'again' }, flagsAt: { a: 9 } })).every((q) => q.flags!.a === 'again'), 'reported again later: kept')
const cd = (suspended: boolean, pausedAt?: number, iso = '2026-12-20T10:00:00Z') => ({ ...card(iso, 3), suspended, pausedAt })
ok(fl(base({ cards: { a: cd(false) } }), base({ cards: { a: cd(true, 9) } })).every((q) => q.cards.a.suspended), 'paused on one device: paused on both')
ok(fl(base({ cards: { a: cd(true, 5, '2026-12-22T10:00:00Z') } }), base({ cards: { a: cd(false, 9) } })).every((q) => !q.cards.a.suspended && q.cards.a.fsrs.lastReviewAt!.startsWith('2026-12-22')), 'resumed later: resumed, and the newer review kept')
// the log in its small form
const L = Array.from({ length: 5000 }, (_, i) => ({ t: 1797863767238 + i * 7321 - (i % 50 === 0 ? 90000 : 0), key: `woord-${i % 700}|${i % 3 ? 'nl-en' : 'en-nl'}`, grade: 1 + (i % 4), before: i % 4, ms: i % 90 ? i * 13 : -5 }))
ok(JSON.stringify(unpackLog(packLog(L))) === JSON.stringify(L), 'log: small form and back, the same')
L.push({ t: L[4999].t + 5, key: 'nieuw|nl-en', grade: 3, before: 0, ms: 900 }); const L2 = L.slice(0, 4000)
ok(JSON.stringify(unpackLog(packLog(L))) === JSON.stringify(L) && JSON.stringify(unpackLog(packLog(L2))) === JSON.stringify(L2), 'log: one answer added, and shortened by undo')
const small = JSON.stringify(packLog(L)).length / JSON.stringify(L).length
ok(small < 0.35, `log takes ${Math.round(100 * small)}% of the room`)
ok(unpackProgress(JSON.parse(JSON.stringify(packProgress(base({ log: L }))))).log.length === 5001 && unpackProgress(base({ log: L })).log.length === 5001, 'progress: new and old form both read')
const r = mergeProgress(base({ resetAt: 500 }), b)
ok(Object.keys(r.cards).length === 0, 'newer reset wins outright')
ok(mergeProgress(a, null) === a, 'no cloud copy: local as is')
console.log(fails ? `${fails} FAILED` : 'merge: all ok'); process.exit(fails ? 1 : 0)
