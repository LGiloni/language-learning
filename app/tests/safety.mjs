// Saved progress is never lost: old form read, damaged data kept aside, a full device; undo; a page left while it opens.
// Usage: node tests/safety.mjs <shot-dir>
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { unpackProgress } from '../src/logpack.ts'
const URL = process.env.APP_URL || 'http://localhost:4173/', KEY = 'dutch.progress.v1'
const pack = JSON.parse(readFileSync(new globalThis.URL('../src/data/a1.json', import.meta.url), 'utf8'))
const browser = await chromium.launch({ channel: 'msedge' })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const prog = async () => unpackProgress(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY)))
const start = async (raw) => { await page.goto(URL); await page.evaluate(([k, d]) => { localStorage.clear(); localStorage.setItem(k, d) }, [KEY, raw]); await page.reload(); await page.waitForSelector('.bars') }

// three months of use, in the old form (a plain log)
const DAY = 86400e3, T = Date.now(), iso = (d) => new Date(T + d * DAY).toISOString()
const cards = {}, log = []
for (const [i, e] of pack.slice(0, 600).entries()) for (const dir of ['nl-en', 'en-nl'])
  cards[`${e.id}|${dir}`] = { key: `${e.id}|${dir}`, entryId: e.id, dir, fsrs: { cardId: `c${i}`, state: 2, stability: 20, stabilityFast: 200, difficulty: 5, scheduleStatus: 'review', scheduledDays: 20, learningStep: 0, reps: 5, lapses: 0, lastReviewAt: iso(-20 + (i % 10)), dueAt: iso(i < 30 ? -1 : 10) } }
for (let i = 0; i < 18000; i++) log.push({ t: T - 90 * DAY + i * 420000, key: `${pack[i % 600].id}|nl-en`, grade: 1 + (i % 4), before: 2, ms: 3000 + (i % 700) })
const old = { version: 1, cards, days: {}, log, settings: { autoplay: false }, settingsVersion: 3, flags: {} }
await start(JSON.stringify(old))
let p = await prog()
check(JSON.stringify(p.log) === JSON.stringify(log) && Object.keys(p.cards).length === 1200, 'old form read: every answer and card there')
const size = await page.evaluate((k) => localStorage.getItem(k).length, KEY)
check(size < 0.62 * JSON.stringify(old).length, `saved in ${size} characters instead of ${JSON.stringify(old).length}`)

// an answer and undo
await page.click('[data-act=study]'); await page.click('[data-act=reveal]')
const was = JSON.stringify((await prog()).cards)
await page.click('.grade.g1')
check((await prog()).log.length === 18001, 'an answer adds one to the log')
await page.click('[data-act=undo]')
p = await prog()
check(p.log.length === 18000 && JSON.stringify(p.cards) === was, 'undo puts the card and the log back')
await page.click('.grade.g3')
check((await prog()).log.at(-1).grade === 3 && (await prog()).log.length === 18001, 'answering again after undo')

// the device is full: the app goes on and says so, what was saved stays
await page.evaluate(() => { let n = 0; for (const size of [100000, 5000, 100, 5]) { const s = 'x'.repeat(size); try { for (;;) localStorage.setItem(`fill${n++}`, s) } catch { /* full */ } } })
for (let i = 0; i < 4; i++) { await page.click('[data-act=reveal]'); await page.click('.grade.g3') }
check(await page.isVisible('.flash') && /no room left/.test(await page.locator('.toast').allTextContents().then((x) => x.join())), 'device full: a message, and studying goes on')
check(Object.keys((await prog()).cards).length === 1200, 'device full: the saved progress is still there')
await page.reload(); await page.waitForSelector('.bars')
check(!(await page.textContent('[data-test=stats]')).startsWith('0learning0'), 'device full and restarted: progress still there')

// damaged data is kept aside
await page.goto(URL); await page.evaluate((k) => { localStorage.clear(); localStorage.setItem(k, '{"version":1,"cards":{') }, KEY); await page.reload(); await page.waitForSelector('.bars')
check(await page.evaluate((k) => localStorage.getItem(`${k}.damaged`), KEY) === '{"version":1,"cards":{', 'unreadable progress: the app starts, and the old data is kept aside')

// leave a book while it opens
await page.evaluate(() => { localStorage.clear(); location.hash = '#/read' })
const txt = Array.from({ length: 60 }, (_, c) => `Hoofdstuk ${c + 1}\n\n${'De kat loopt naar huis en drinkt melk. '.repeat(120)}`).join('\n\n')
await page.setInputFiles('[data-book-file]', { name: 'Lang.txt', mimeType: 'text/plain', buffer: Buffer.from(txt) })
await page.waitForURL(/#\/book\/b/); await page.waitForSelector('.tlist .trow')
const h = await page.evaluate(() => location.hash)
for (const to of [h, `${h}/3`, `${h}/words`]) {
  await page.goto(`${URL}#/`); await page.reload(); await page.waitForSelector('.bars')
  await page.evaluate(async (x) => { location.hash = x; await new Promise((r) => setTimeout(r, 15)); location.hash = '#/' }, to)
  await page.waitForTimeout(1200)
  check(await page.locator('.bars').count() === 1, `left while it opened: Home stays (${to.replace(h, 'book')})`)
}
check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
