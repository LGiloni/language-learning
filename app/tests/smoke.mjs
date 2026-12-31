// End-to-end check on a phone-sized screen. Needs `npm run build` and `npx vite preview --port 4173` running.
// Usage: node tests/smoke.mjs <screenshot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const DAY = 86400e3
const browser = await chromium.launch({ channel: 'msedge' })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const total = async () => Number(await page.textContent('[data-test=total]'))
const setOffset = async (ms) => { await page.evaluate((v) => localStorage.setItem('dutch.debugOffsetMs', String(v)), ms); await page.reload() }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))

await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.reload()
check(await total() === 10, 'fresh start: 10 new words to study')
await page.screenshot({ path: `${out}/1-home.png` })
check(await page.locator('[data-test=split] span').count() >= 1 && (await page.textContent('[data-test=split]')).includes('new'), `today split at the top: ${(await page.textContent('[data-test=split]')).replace(/\s+/g, ' ')}`)
check((await page.textContent('[data-fc-detail]')).startsWith('Tomorrow') && await page.locator('.bars .bar').count() === 7, 'week chart: today and 6 days, tomorrow in one line')
await page.click('.bar[data-i="3"]')
check(/NL→EN · \d+ EN→NL/.test(await page.textContent('[data-fc-detail]')), `tap a bar: ${await page.textContent('[data-fc-detail]')}`)

await page.click('[data-act=study]')
check((await page.textContent('.word')).trim() === 'ik', 'first card is "ik"')
await page.screenshot({ path: `${out}/2-front.png` })
await page.click('.flash')
check(await page.isVisible('.grade.g3'), 'tap shows the answer and grade buttons')
await page.screenshot({ path: `${out}/3-back.png` })

// undo
await page.click('.grade.g3')
const second = (await page.textContent('.word')).trim()
await page.click('[data-act=undo]')
check((await page.textContent('.word')).trim() === 'ik', `undo brings back "ik" (was on "${second}")`)

// study everything with Good: 10 new words, each twice (learning step), then done
let answers = 0
const easyNew = [], easyAgain = []
while (await page.isVisible('.flash') && answers < 60) {
  if (!(await page.isVisible('.grade.g3'))) await page.click('[data-act=reveal]')
  if (answers === 7) await page.screenshot({ path: `${out}/4-noun.png` })
  const isNew = await page.isVisible('.tag.new'), easyOff = await page.isDisabled('.grade.g4')
  if (isNew) easyNew.push(!easyOff); else easyAgain.push(easyOff)
  await page.click('.grade.g3'); answers++
}
check(answers === 20, `10 new words answered twice each (got ${answers} answers)`)
check(easyNew.length === 10 && easyNew.every(Boolean) && easyAgain.length === 10 && easyAgain.every(Boolean), `Easy open on a first view, greyed when the word comes back the same day (${easyNew.filter(Boolean).length}/${easyNew.length}, ${easyAgain.filter(Boolean).length}/${easyAgain.length})`)
check(await page.isVisible('.done'), 'done screen after the session')
await page.screenshot({ path: `${out}/5-done.png` })
let p = await prog()
const rev = Object.values(p.cards).filter((c) => c.dir === 'en-nl')
check(rev.length === 10 && rev.every((c) => c.availableFrom > Date.now()), '10 English to Dutch cards created, starting tomorrow')

await page.click('[data-act=home]')
check(await total() === 0, 'home: nothing left today')
await page.click('[data-act=more]')
check(await total() === 10, '+10 new words adds 10 for today')

// tomorrow: the 10 Dutch to English reviews come first, their English to Dutch cards wait a day; 10 new words
await setOffset(1 * DAY)
let split = await page.textContent('[data-test=split]')
const num = (label) => Number(split.match(new RegExp(`(\\d+) ${label}(?! EN)`))?.[1] ?? 0)
check(num('NL→EN') === 10 && num('new') === 10 && num('new EN→NL') === 0, `tomorrow: 10 Dutch to English reviews + 10 new words, English to Dutch waits (${split.trim()})`)
await page.click('[data-act=study]')
let n1 = 0
while (await page.isVisible('.flash') && n1 < 80) {
  if (!(await page.isVisible('.grade.g3'))) await page.click('[data-act=reveal]')
  check(!(await page.isVisible('.word.en')) || n1 < 0, 'no English to Dutch card on the day its Dutch card is due')
  await page.click('.grade.g3'); n1++
}
await page.click('[data-act=home]')
// the day after: the first 10 words' English to Dutch cards come, between new words
await setOffset(2 * DAY)
split = await page.textContent('[data-test=split]')
check(num('new EN→NL') >= 10 && num('new') === 10, `day 3: English to Dutch cards as new (${split.trim()})`)
await page.click('[data-act=study]')
let sawReverse = false
for (let i = 0; i < 4; i++) {
  if (await page.isVisible('.word.en')) { sawReverse = true; await page.screenshot({ path: `${out}/6-reverse.png` }); break }
  await page.click('[data-act=reveal]'); await page.click('.grade.g3')
}
check(sawReverse, 'English to Dutch card appears between new words')

// two weeks later: reviews due, quick mode shows only reviews
await setOffset(14 * DAY)
await page.screenshot({ path: `${out}/7-home-reviews.png` })
await page.click('[data-act=quick]')
await page.click('[data-act=reveal]')
check(!(await page.isVisible('.tag.new')), 'quick mode: first card is a review, not a new word')
await page.click('[data-act=home]')

// backlog: 70 overdue reviews -> new words halved
p = await prog()
for (let i = 0; i < 70; i++) {
  const k = `fake${i}|nl-en`
  p.cards[k] = { key: k, entryId: `fake${i}`, dir: 'nl-en', fsrs: { stability: 5, stabilityFast: 5, difficulty: 5, state: 2, scheduleStatus: 'review', dueAt: new Date(Date.now() - DAY).toISOString(), lastReviewAt: new Date(Date.now() - 6 * DAY).toISOString(), cardId: `fake${i}`, reps: 3, lapses: 0, scheduledDays: 5, learningStep: 0 } }
}
await page.evaluate((v) => { localStorage.setItem('dutch.progress.v1', JSON.stringify(v)); localStorage.setItem('dutch.debugOffsetMs', '0') }, p)
await page.reload()
const backlogNew = Number((await page.textContent('[data-test=split]')).match(/(\d+) new(?! EN)/)?.[1] ?? 0)
check(backlogNew < 10, `big backlog: fewer new words today (${backlogNew})`)
await page.screenshot({ path: `${out}/8-backlog.png` })

// settings persist
await page.click('.tabs >> text=Settings')
await page.waitForSelector('details.sect')
await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => (d.open = true))) // in one step, see settings.mjs
await page.$eval('[data-slide=newPerDay]', (el) => {
  el.value = String(JSON.parse(el.dataset.values).indexOf(5))
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
})
check((await page.textContent('.slider:has([data-slide=newPerDay]) output')) === '5', 'slider label shows 5')
await page.waitForTimeout(200)
await page.click('.toggle:has([data-toggle=autoplay])')
await page.reload()
p = await prog()
check(p.settings.newPerDay === 5 && p.settings.autoplay === false, 'settings saved after reload')
await page.screenshot({ path: `${out}/9-settings.png` })

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
