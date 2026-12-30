// Unit test for progress merging (two devices). Run: node tests/merge.mts
import { mergeProgress } from '../src/merge.ts'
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
ok(m.speech!.length === 2, 'speech union')
ok(m.settings.x === 'b', 'newer settings win')
ok(m.queued!.length === 2 && m.flags!.w1 === 'odd', 'queued and flags union')
ok(JSON.stringify(mergeProgress(b, a).cards) === JSON.stringify(m.cards), 'same cards either direction')
const bk = mergeProgress(base({ books: { x: ['done', 9], y: ['todo', 1] } }), base({ books: { x: ['reading', 5], y: ['reading', 3], z: ['todo', 2] } })).books!
ok(bk.x[0] === 'done' && bk.y[0] === 'reading' && bk.z[0] === 'todo', 'books: the newer status wins')
const r = mergeProgress(base({ resetAt: 500 }), b)
ok(Object.keys(r.cards).length === 0, 'newer reset wins outright')
ok(mergeProgress(a, null) === a, 'no cloud copy: local as is')
console.log(fails ? `${fails} FAILED` : 'merge: all ok'); process.exit(fails ? 1 : 0)
