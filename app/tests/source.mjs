// "New words from": default, topic, level, book, what happens when a choice runs out.
// Usage: node tests/source.mjs <shot-dir>
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const pack = JSON.parse(readFileSync(new globalThis.URL('../src/data/a1.json', import.meta.url), 'utf8'))
const byId = new Map(pack.map((e) => [e.id, e])), HP = 'Harry Potter'
const browser = await chromium.launch({ channel: 'msedge' })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))
const src = async () => (await page.textContent('[data-test=src]')).trim()
const pick = async (from) => {
  await page.click('[data-act=pick]')
  await page.click(`[data-from="${from}"]`)
  await page.waitForFunction(() => !document.querySelector('.pick'))
}
const clean = (s) => s.replace(/\s+/g, ' ').trim()
/** Open a study session and return the pack entry of the first new word. */
const first = async () => {
  await page.click('[data-act=study]')
  const w = clean(await page.textContent('.word'))
  await page.evaluate(() => { location.hash = '#/words' }); await page.waitForSelector('[data-wlist]')
  await page.evaluate(() => { location.hash = '#/' }); await page.waitForSelector('.bars')
  return pack.find((e) => clean(`${e.article} ${e.word}`) === w || e.word === w)
}
/** Mark words as started (known for a long time), as if studied before. */
const start = (ids) => page.evaluate((ids) => {
  const p = JSON.parse(localStorage.getItem('dutch.progress.v1')), far = new Date(Date.now() + 90 * 86400e3).toISOString(), ago = new Date(Date.now() - 86400e3).toISOString()
  for (const id of ids) p.cards[`${id}|nl-en`] = { key: `${id}|nl-en`, entryId: id, dir: 'nl-en', fsrs: { state: 2, dueAt: far, lastReviewAt: ago, stability: 90, difficulty: 5, reps: 3, lapses: 0, scheduled_days: 90, elapsed_days: 0, learning_steps: 0 } }
  localStorage.setItem('dutch.progress.v1', JSON.stringify(p))
}, ids).then(() => page.reload()).then(() => page.waitForSelector('.bars'))

await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload()
await page.waitForSelector('.bars')
check(await src() === 'Most useful', 'default: Most useful')
check((await first()).id === 'ik', 'default starts with "ik"')

// the sheet
await page.click('[data-act=pick]')
const chips = await page.locator('.pick .chip').allTextContents()
check(chips[0].startsWith('Most useful') && ['Food', 'Travel', 'A1', 'B2'].every((n) => chips.some((c) => c.startsWith(n))), `choices: ${chips.map(clean).join(', ')}`)
check(!chips.some((c) => c.includes(HP)), 'no Harry Potter among the levels')
const food = pack.filter((e) => e.theme === 'food' && e.level !== HP)
check(clean(await page.textContent('[data-from="t:food"]')) === `Food ${food.length}`, `Food shows ${food.length} words left`)
await page.click('[data-act=pick-close].close')
check(await src() === 'Most useful' && !(await prog())?.settings.newFrom, 'close: nothing changed')

// topic, level
await pick('t:food')
check(await src() === 'Food' && (await first()).id === food[0].id, `Food: first new word is "${food[0].word}"`)
await page.reload(); await page.waitForSelector('.bars')
check(await src() === 'Food', 'the choice stays after a reload')
await pick('l:B1')
check((await first()).level === 'B1', 'level B1: first new word is B1')

// a topic that runs out goes on with the most useful words
await pick('t:food')
await start(food.slice(3).map((e) => e.id))
await page.click('[data-act=study]')
const seen = []
for (let i = 0; i < 40 && seen.length < 10 && await page.isVisible('.flash'); i++) {
  if (await page.isVisible('.tag.new')) seen.push(clean(await page.textContent('.word')))
  await page.click('[data-act=reveal]'); await page.click('.grade.g3')
}
const got = seen.map((w) => pack.find((e) => clean(`${e.article} ${e.word}`) === w || e.word === w))
check(got.slice(0, 3).every((e) => e?.theme === 'food') && got.length === 10 && got[3]?.id === 'ik', `3 food words left, then the most useful ones (${seen.join(', ')})`)
await page.evaluate(() => { location.hash = '#/words' }); await page.waitForSelector('[data-wlist]')
await page.evaluate(() => { location.hash = '#/' }); await page.waitForSelector('.bars')
check(await src() === 'Most useful', 'used up: back to Most useful by itself')

// book: a small book with one Harry Potter word, used most
await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForSelector('.bars')
await page.goto(`${URL}#/read`)
const txt = 'Hoofdstuk 1\n\n' + 'De tovenaar slaapt. '.repeat(12) + '\n\nHoofdstuk 2\n\n' + 'De kat drinkt melk. '.repeat(4) + 'Het regent in de stad.'
await page.setInputFiles('[data-book-file]', { name: 'Toverboek - Deel 1.txt', mimeType: 'text/plain', buffer: Buffer.from(txt) })
await page.waitForURL(/#\/book\/b/)
const id = page.url().match(/#\/book\/([^/]+)/)[1]
await page.waitForSelector('.tlist .trow')
await page.evaluate(() => { location.hash = '#/' }); await page.waitForSelector('.bars')
await page.click('[data-act=pick]')
await page.waitForFunction((id) => /\d/.test(document.querySelector(`[data-from="b:${id}"] small`)?.textContent ?? ''), id)
const bchip = clean(await page.textContent(`[data-from="b:${id}"] span`))
check(bchip === 'Toverboek', `book listed by its short name: ${bchip}`)
await page.screenshot({ path: `${out}/source-sheet.png` })
await page.click(`[data-from="b:${id}"]`)
await page.waitForFunction(() => !document.querySelector('.pick'))
const nb = (await prog()).settings.newBook
const ids = nb.ids.map((i) => byId.get(i))
check(await src() === 'Toverboek' && ids.some((e) => e.id === 'tovenaar' && e.level === HP), `book words: ${ids.map((e) => e.word).join(', ')}`)
check((await first()).id === nb.ids[0], `the most common one comes first: ${ids[0].word}`)
await page.screenshot({ path: `${out}/source-home.png` })

// most useful never gives a Harry Potter word, even when only those are left
await pick('')
await start(pack.filter((e) => e.level !== HP).map((e) => e.id))
check(Number(await page.getAttribute('[data-test=total]', 'data-n')) === 0, 'all regular words done: no Harry Potter words in Most useful')
await pick(`b:${id}`)
check(Number(await page.getAttribute('[data-test=total]', 'data-n')) === 1, 'with the book chosen the Harry Potter word comes')
check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
